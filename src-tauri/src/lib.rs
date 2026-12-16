mod apps;
mod speech;
mod update;
#[cfg(all(test, windows))]
mod smoke;
mod engines;
mod brain;
mod cloud;
mod mcp;
mod native;

use engines::Engines;
use native::ScreenInfo;
use serde::Deserialize;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent,
};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> impl std::future::Future<Output = Result<T, String>> {
    async move { tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string()) }
}

#[tauri::command]
async fn screen_info() -> Result<ScreenInfo, String> { blocking(native::screen_info).await? }

#[tauri::command]
async fn ocr_screen() -> Result<Vec<native::Control>, String> { blocking(native::ocr_screen).await? }

#[tauri::command]
async fn list_windows() -> Result<Vec<native::WindowInfo>, String> { blocking(native::list_windows).await }

#[tauri::command]
async fn focus_window(query: String) -> Result<String, String> { blocking(move || native::focus_window(&query)).await? }

#[tauri::command]
async fn open_app(app: String) -> Result<(), String> { blocking(move || native::open_app(&app)).await? }
#[tauri::command]
async fn open_in(browser: String, url: String) -> Result<(), String> { blocking(move || native::open_in(&browser, &url)).await? }
#[tauri::command]
fn app_build() -> u32 { update::this_build() }
/// End-to-end check in CI: the task to run, from MEEAI_SELFTEST.
#[tauri::command]
fn selftest() -> Option<String> { std::env::var("MEEAI_SELFTEST").ok() }
#[tauri::command]
fn selftest_done(app: tauri::AppHandle, report: String) {
    if let Ok(p) = std::env::var("MEEAI_SELFTEST_OUT") { let _ = std::fs::write(p, report); }
    app.exit(0);
}
#[tauri::command]
async fn update_check() -> Result<Option<update::Update>, String> { blocking(update::check).await? }
/// Downloads and checks the installer, starts it, and closes MeeAi so the installer can replace it.
#[tauri::command]
async fn update_install(app: AppHandle, url: String, sha_url: String) -> Result<(), String> {
    let path = blocking(move || update::download(&url, &sha_url)).await??;
    // The installer asks for admin rights; CreateProcess fails with error 740 there, ShellExecute shows the Windows prompt.
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let r = unsafe { ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(path.as_str()), None, None, SW_SHOWNORMAL) };
        if r.0 as isize <= 32 {
            return Err(format!("Windows did not start the installer (code {}). If you said No to the admin prompt, press Update again.", r.0 as isize));
        }
    }
    #[cfg(not(windows))]
    std::process::Command::new(&path).spawn().map_err(|e| format!("Could not start the installer: {e}"))?;
    app.exit(0);
    Ok(())
}
#[tauri::command]
fn ui_quiet_ms() -> Option<u64> { native::ui_quiet_ms() }
#[tauri::command]
async fn list_apps(refresh: bool) -> Result<Vec<apps::AppEntry>, String> { blocking(move || apps::list(refresh)).await }
#[tauri::command]
async fn launch_app(target: String) -> Result<(), String> { blocking(move || apps::launch(&target)).await? }

#[tauri::command]
async fn click(x: i32, y: i32, button: String, double: bool) -> Result<(), String> {
    blocking(move || native::click(x, y, button == "right", double)).await?
}

#[tauri::command]
async fn drag(x1: i32, y1: i32, x2: i32, y2: i32) -> Result<(), String> { blocking(move || native::drag(x1, y1, x2, y2)).await? }

#[tauri::command]
async fn type_text(text: String) -> Result<(), String> { blocking(move || native::type_text(&text)).await? }

#[tauri::command]
async fn press(combo: String) -> Result<(), String> { blocking(move || native::press(&combo)).await? }

#[tauri::command]
async fn scroll(dy: i32) -> Result<(), String> { blocking(move || native::scroll(dy)).await? }

#[tauri::command]
async fn set_background(on: bool) -> Result<(), String> { blocking(move || native::set_background(on)).await? }
#[tauri::command]
async fn capture_screen() -> Result<native::Shot, String> { blocking(native::capture).await? }

#[tauri::command]
async fn cloud_set_key(provider: String, key: String) -> Result<(), String> { blocking(move || cloud::set_key(&provider, &key)).await? }
#[tauri::command]
async fn cloud_chat(provider: String, body: String) -> Result<String, String> { blocking(move || cloud::chat(&provider, &body)).await? }
#[tauri::command]
fn mcp_set(app: AppHandle, token: Option<String>) -> Result<(), String> { mcp::set(app, token) }
#[tauri::command]
fn mcp_reply(id: u64, ok: bool, text: String) { mcp::reply(id, ok, text) }

#[tauri::command]
fn mark_own_input() { native::mark_own_input() }

#[tauri::command]
fn user_took_over() -> bool { native::user_took_over() }

fn overlay(app: &AppHandle) -> Option<WebviewWindow> { app.get_webview_window("overlay") }

/// Covers every monitor, so notes, numbers and the aura work on all screens.
fn fit_overlay(w: &WebviewWindow) {
    let Ok(ms) = w.available_monitors() else { return };
    if ms.is_empty() { return }
    let l = ms.iter().map(|m| m.position().x).min().unwrap_or(0);
    let t = ms.iter().map(|m| m.position().y).min().unwrap_or(0);
    let r = ms.iter().map(|m| m.position().x + m.size().width as i32).max().unwrap_or(0);
    let b = ms.iter().map(|m| m.position().y + m.size().height as i32).max().unwrap_or(0);
    let _ = w.set_position(PhysicalPosition::new(l, t));
    let _ = w.set_size(PhysicalSize::new((r - l) as u32, (b - t) as u32));
}

static AURA: AtomicBool = AtomicBool::new(false);
static HELD: AtomicBool = AtomicBool::new(false);
/// The listen key; the person can change it in Settings.
static LISTEN_KEY: std::sync::Mutex<Option<Shortcut>> = std::sync::Mutex::new(None);

/// Sets a new listen key ("Ctrl+Shift+K"). The old one stays if the new one is taken by another app.
#[tauri::command]
fn set_listen_key(app: AppHandle, combo: String) -> Result<(), String> {
    let new: Shortcut = combo.replace(' ', "").parse().map_err(|_| format!("\"{combo}\" is not a key combination I can use."))?;
    if new.mods.is_empty() { return Err("Use at least one of Ctrl, Alt, Shift or Win with the key, so typing never triggers it.".into()) }
    let old = *LISTEN_KEY.lock().unwrap();
    if old == Some(new) { return Ok(()) }
    app.global_shortcut().register(new).map_err(|_| format!("{combo} is already used by another app. Pick another."))?;
    if let Some(o) = old { let _ = app.global_shortcut().unregister(o); }
    *LISTEN_KEY.lock().unwrap() = Some(new);
    Ok(())
}

/// The glowing screen edge that shows MeeAi is listening or working. Purely visual, ignores the mouse.
#[tauri::command]
fn aura(app: AppHandle, on: bool, mode: String, edge: Option<bool>) {
    AURA.store(on, Ordering::SeqCst);
    if let Some(w) = overlay(&app) {
        if on {
            fit_overlay(&w);
            let _ = w.set_ignore_cursor_events(true);
            show_quiet(&w);
        }
        let _ = w.emit("aura", serde_json::json!({ "on": on, "mode": mode, "edge": edge.unwrap_or(true) }));
    }
}

#[derive(Deserialize, serde::Serialize, Clone)]
struct Note { x: i32, y: i32, label: String }

#[tauri::command]
fn annotate(app: AppHandle, x: i32, y: i32, label: String) {
    if let Some(w) = overlay(&app) {
        fit_overlay(&w);
        let _ = w.set_ignore_cursor_events(true);
        show_quiet(&w);
        let _ = w.emit("annotate", Note { x, y, label });
    }
}

/// Numbered badges on many controls at once, so a person can say "click 7".
#[tauri::command]
fn annotate_marks(app: AppHandle, marks: Vec<Note>) {
    if let Some(w) = overlay(&app) {
        fit_overlay(&w);
        let _ = w.set_ignore_cursor_events(true);
        show_quiet(&w);
        let _ = w.emit("marks", marks);
    }
}

#[tauri::command]
fn clear_annotations(app: AppHandle) {
    if let Some(w) = overlay(&app) {
        let _ = w.emit("clear", ());
        if !AURA.load(Ordering::SeqCst) { let _ = w.hide(); }
    }
}

#[tauri::command]
fn show_bar(app: AppHandle) { summon(&app) }

#[tauri::command]
fn show_main(app: AppHandle) { show_main_window(&app) }

#[tauri::command]
fn hide_bar(app: AppHandle) { if let Some(w) = app.get_webview_window("bar") { let _ = w.hide(); } }

/// The emergency stop. Reaches every window, even if one of them is busy.
#[tauri::command]
fn stop_all(app: AppHandle) {
    let _ = app.emit("meeai://stop", ());
    AURA.store(false, Ordering::SeqCst);
    if let Some(w) = overlay(&app) { let _ = w.emit("aura", serde_json::json!({ "on": false, "mode": "" })); }
    clear_annotations(app);
}

#[tauri::command]
fn engine_start(state: tauri::State<Engines>, name: String, exe: String, args: Vec<String>, port: u16) -> Result<(), String> {
    engines::start(&state, &name, &exe, args, port)
}

#[tauri::command]
fn brain_prepare(app: AppHandle) { brain::prepare(app) }
/// The installer runs `meeai --setup` so the models download during install, in a visible window.
#[tauri::command]
fn setup_mode() -> bool { std::env::args().any(|a| a == "--setup") && !SETUP_OVER.load(Ordering::SeqCst) }
/// Set once the setup screen is done: the same process carries on as the normal app (a second process would
/// only hand over to this one and quit, leaving nothing open after an update).
static SETUP_OVER: AtomicBool = AtomicBool::new(false);
#[tauri::command]
fn setup_start(app: AppHandle) { brain::setup(app) }
#[tauri::command]
fn setup_done(app: AppHandle) {
    SETUP_OVER.store(true, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window("main") { let _ = w.eval("location.reload()"); }
}
#[tauri::command]
fn brain_status() -> brain::Brain { brain::status() }
#[tauri::command]
fn brain_stop(app: AppHandle) { brain::stop(&app) }
#[tauri::command]
fn engine_stop(state: tauri::State<Engines>, name: String) { engines::stop(&state, &name) }

#[tauri::command]
fn engine_status(state: tauri::State<Engines>) -> Vec<engines::EngineStatus> { engines::status(&state) }

#[tauri::command]
fn data_dir(app: AppHandle) -> Result<String, String> {
    let p = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
fn write_text(app: AppHandle, name: String, text: String) -> Result<String, String> {
    if name.contains(['/', '\\']) || name.starts_with('.') { return Err("Bad file name.".into()); }
    let dir = data_dir(app)?;
    let p = std::path::Path::new(&dir).join(name);
    std::fs::write(&p, text).map_err(|e| e.to_string())?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_text(app: AppHandle, name: String) -> Result<String, String> {
    if name.contains(['/', '\\']) || name.starts_with('.') { return Err("Bad file name.".into()); }
    let dir = data_dir(app)?;
    std::fs::read_to_string(std::path::Path::new(&dir).join(name)).map_err(|e| e.to_string())
}

/// Shows the overlay without taking keyboard focus. A plain show() activates the window, which took
/// keys away from the app being typed into (CI lost "hello f" of "hello from MeeAi" this way).
fn show_quiet(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() {
        use windows::Win32::UI::WindowsAndMessaging::*;
        let h = windows::Win32::Foundation::HWND(h.0 as _);
        unsafe {
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex | (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) as isize);
            let _ = ShowWindow(h, SW_SHOWNOACTIVATE);
        }
        return;
    }
    let _ = w.show();
}

fn show_main_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn summon(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("bar") {
        let _ = w.center();
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.emit("bar-focus", ());
    }
}

/// Writes what went wrong to %LOCALAPPDATA%\MeeAi\problems.log, so a start that fails leaves a reason behind.
fn log_problem(msg: &str) {
    let dir = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir).join("MeeAi");
    let _ = std::fs::create_dir_all(&dir);
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("problems.log")) { let _ = writeln!(f, "[{secs}] {msg}"); }
}

pub fn run() {
    std::panic::set_hook(Box::new(|p| log_problem(&format!("MeeAi stopped: {p}"))));
    let summon_key = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
    let stop_key = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyX);
    let listen_key = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyM);

    tauri::Builder::default()
        .manage(Engines::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main_window(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--background"])))
        .plugin(
            // Shortcuts are registered in setup, one by one: a key another app already uses must not stop MeeAi from opening.
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    // Listen key: press once to start listening, again to stop. Only the top pill shows; typing is in the main window.
                    if Some(*sc) == *LISTEN_KEY.lock().unwrap() {
                        if ev.state() == ShortcutState::Pressed {
                            if HELD.swap(true, Ordering::SeqCst) { return; } // key repeat
                            let _ = app.emit("meeai://listen-toggle", ());
                        } else {
                            HELD.store(false, Ordering::SeqCst);
                        }
                        return;
                    }
                    if ev.state() != ShortcutState::Pressed { return; }
                    if *sc == stop_key { stop_all(app.clone()) }
                    else if *sc == listen_key { let _ = app.emit("meeai://listen-toggle", ()); }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            screen_info, ocr_screen, list_windows, focus_window, annotate_marks, open_app, open_in, ui_quiet_ms, list_apps, launch_app, click, drag, type_text, press, scroll, mark_own_input, user_took_over, set_background, capture_screen, cloud_set_key, cloud_chat, mcp_set, mcp_reply,
            annotate, aura, clear_annotations, show_bar, hide_bar, show_main, stop_all,
            app_build, selftest, selftest_done, update_check, update_install, speech::speech_start, speech::speech_stop, brain_prepare, brain_status, brain_stop, setup_mode, setup_start, setup_done, set_listen_key, engine_start, engine_stop, engine_status, data_dir, write_text, read_text
        ])
        .setup(move |app| {
            let h = app.handle();
            // The companion follows the pointer while it waits, so the overlay needs to know where it is.
            #[cfg(windows)]
            {
                let h = h.clone();
                std::thread::spawn(move || {
                    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
                    let mut last = (0, 0);
                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(60));
                        if !AURA.load(Ordering::SeqCst) { continue }
                        let mut p = windows::Win32::Foundation::POINT::default();
                        if unsafe { GetCursorPos(&mut p) }.is_ok() && (p.x, p.y) != last {
                            last = (p.x, p.y);
                            let _ = h.emit_to("overlay", "cursor", serde_json::json!({ "x": p.x, "y": p.y }));
                        }
                    }
                });
            }
            // MeeAi's own windows stay out of screen captures, so it never reads or waits on itself.
            for label in ["overlay", "bar"] {
                if let Some(w) = app.get_webview_window(label) { let _ = w.set_content_protected(true); }
            }
            native::watch_screen(&AURA);
            // Esc twice within a second stops everything (idea from Freefall). Watched, never swallowed.
            #[cfg(windows)]
            {
                let h = h.clone();
                std::thread::spawn(move || {
                    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
                    let (mut down, mut last) = (false, None::<std::time::Instant>);
                    loop {
                        std::thread::sleep(std::time::Duration::from_millis(30));
                        let now = unsafe { GetAsyncKeyState(VK_ESCAPE.0 as i32) } < 0;
                        if now && !down {
                            if last.is_some_and(|t| t.elapsed() < std::time::Duration::from_secs(1)) { stop_all(h.clone()); last = None }
                            else { last = Some(std::time::Instant::now()) }
                        }
                        down = now;
                    }
                });
            }
            let taken: Vec<&str> = [(summon_key, "Ctrl+Alt+Space"), (stop_key, "Ctrl+Alt+X"), (listen_key, "Ctrl+Alt+M")]
                .into_iter().filter(|(k, _)| h.global_shortcut().register(*k).is_err()).map(|(_, n)| n).collect();
            if !taken.contains(&"Ctrl+Alt+Space") { *LISTEN_KEY.lock().unwrap() = Some(summon_key); }
            if !taken.is_empty() { log_problem(&format!("These keys are used by another app, so MeeAi cannot use them: {}", taken.join(", "))); }
            let open = MenuItem::with_id(h, "open", "Open MeeAi", true, None::<&str>)?;
            let talk = MenuItem::with_id(h, "talk", "Ask something (tap Ctrl+Alt+Space, hold to talk)", true, None::<&str>)?;
            let listen = MenuItem::with_id(h, "listen", "Listen on or off (Ctrl+Alt+M)", true, None::<&str>)?;
            let stop = MenuItem::with_id(h, "stop", "Stop everything (Ctrl+Alt+X)", true, None::<&str>)?;
            let quit = MenuItem::with_id(h, "quit", "Quit MeeAi", true, None::<&str>)?;
            let menu = Menu::with_items(h, &[&open, &talk, &listen, &stop, &PredefinedMenuItem::separator(h)?, &quit])?;
            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().cloned().ok_or("no icon")?)
                .tooltip("MeeAi is running")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show_main_window(app),
                    "talk" => summon(app),
                    "listen" => { let _ = app.emit("meeai://listen-toggle", ()); }
                    "stop" => stop_all(app.clone()),
                    "quit" => {
                        engines::stop_all(&app.state::<Engines>());
                        app.exit(0)
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;

            // MeeAi is a local app asking for its own microphone: allow it inside the window, so voice never waits
            // on a permission prompt hidden behind other windows. Windows' own privacy switch still applies.
            #[cfg(windows)]
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.with_webview(|wv| unsafe {
                    use webview2_com::Microsoft::Web::WebView2::Win32::*;
                    use webview2_com::PermissionRequestedEventHandler;
                    let Ok(core) = wv.controller().CoreWebView2() else { return };
                    let handler = PermissionRequestedEventHandler::create(Box::new(|_, args| {
                        if let Some(args) = args {
                            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                            args.PermissionKind(&mut kind)?;
                            if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE { args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?; }
                        }
                        Ok(())
                    }));
                    let mut token = 0i64;
                    if core.add_PermissionRequested(&handler, &mut token).is_err() { log_problem("Could not set up the microphone permission."); }
                });
            }
            // Started at sign-in with --background: stay in the tray, no window.
            if !std::env::args().any(|a| a == "--background") { show_main_window(h); }
            Ok(())
        })
        .on_window_event(|w, e| {
            // Closing the window keeps MeeAi running in the tray. Quit from the tray menu.
            if let WindowEvent::CloseRequested { api, .. } = e {
                if w.label() != "overlay" {
                    api.prevent_close();
                    let _ = w.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .unwrap_or_else(|e| { log_problem(&format!("MeeAi could not start: {e}")); std::process::exit(1) })
        .run(|app, ev| {
            if let tauri::RunEvent::Exit = ev { engines::stop_all(&app.state::<Engines>()); }
        });
}
