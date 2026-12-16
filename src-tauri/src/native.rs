//! Everything that touches the operating system. On Windows this uses UI Automation to read
//! controls and SendInput to act. On other systems the same commands exist but report that
//! computer control is only available on Windows, so the interface can still be developed anywhere.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Control {
    pub name: String,
    pub role: String,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub password: bool,
    /// Stable automation id when the app provides one. Survives moves and relabels.
    #[serde(default)]
    pub id: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub focused: bool,
    /// Current text of an editable field, if it exposes one. Never filled for password fields.
    #[serde(default)]
    pub value: Option<String>,
}

fn yes() -> bool { true }

/// A small picture of the primary screen for the on-device vision model. width/height are real screen pixels.
#[derive(Serialize, Clone, Debug)]
pub struct Shot { pub data: String, pub width: i32, pub height: i32 }

pub fn base64(data: &[u8]) -> String {
    const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

/// A top-down 32-bit BMP: llama.cpp reads it, and no image library is needed.
pub fn bmp(w: i32, h: i32, bgra: &[u8]) -> Vec<u8> {
    let mut f = b"BM".to_vec();
    for v in [54 + bgra.len() as i32, 0, 54, 40, w, -h] { f.extend(v.to_le_bytes()); }
    f.extend([1u8, 0, 32, 0]);
    f.extend([0u8; 24]);
    f.extend(bgra);
    f
}

#[derive(Serialize, Clone, Debug)]
pub struct WindowInfo {
    pub title: String,
    pub process: String,
    pub minimized: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScreenInfo {
    pub window_title: String,
    pub process: String,
    pub controls: Vec<Control>,
}

/// Refuses anything that could chain shell commands. Apps are launched by name only.
/// Browser names people say, as the program Windows knows.
pub fn browser_exe(name: &str) -> Result<&'static str, String> {
    Ok(match name.trim().to_lowercase().as_str() {
        "chrome" | "google chrome" => "chrome.exe",
        "edge" | "microsoft edge" | "msedge" => "msedge.exe",
        "firefox" | "mozilla firefox" | "mozilla" => "firefox.exe",
        "brave" => "brave.exe",
        "opera" => "opera.exe",
        "vivaldi" => "vivaldi.exe",
        other => return Err(format!("\"{other}\" is not a browser I know.")),
    })
}

/// Only plain web links, with nothing that could end the quoted argument.
pub fn safe_url(url: &str) -> Result<&str, String> {
    let u = url.trim();
    let ok = (u.starts_with("https://") || u.starts_with("http://")) && u.len() < 4000 && !u.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"');
    if ok { Ok(u) } else { Err("That is not a web link I can open.".into()) }
}

pub fn safe_app_name(app: &str) -> Result<&str, String> {
    let a = app.trim();
    if a.is_empty() || a.len() > 120 {
        return Err("That app name is empty or too long.".into());
    }
    if a.chars().any(|c| matches!(c, '&' | '|' | '<' | '>' | '^' | '%' | '"' | '`' | '\n' | '\r' | ';')) {
        return Err("That app name contains characters I will not pass to the shell.".into());
    }
    // Only a program name goes to the shell ("notepad", "winword.exe"); a phrase like "blank document in it"
    // made Windows show "cannot find" dialogs.
    if !a.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':')) {
        return Err(format!("I could not find an app called \"{a}\"."));
    }
    Ok(a)
}

/// Links MeeAi may open: web pages, mail drafts, Windows settings, file search, clock.
/// Opened by the shell's URL handler, never through cmd, so their characters are not interpreted.
pub fn safe_link(link: &str) -> Option<&str> {
    let l = link.trim();
    let scheme = l.split(':').next()?.to_ascii_lowercase();
    // shell: only for the person's own folders; shell:AppsFolder and others go through the app list.
    const FOLDERS: [&str; 8] = ["shell:Downloads", "shell:Personal", "shell:Desktop", "shell:My Pictures", "shell:My Music", "shell:My Video", "shell:RecycleBinFolder", "shell:Recent"];
    let ok = ["http", "https", "mailto", "ms-settings", "search-ms", "ms-clock", "ms-screenclip", "ms-windows-store"].contains(&scheme.as_str())
        || FOLDERS.iter().any(|f| f.eq_ignore_ascii_case(l));
    (ok && l.len() <= 4000 && !l.contains(['\n', '\r', '\0'])).then_some(l)
}

/// Parses "Ctrl+Shift+S" into (modifier key codes, main key code).
pub fn parse_combo(combo: &str) -> Result<(Vec<u16>, u16), String> {
    let mut mods = Vec::new();
    let mut main: Option<u16> = None;
    for part in combo.split('+').map(|p| p.trim().to_lowercase()).filter(|p| !p.is_empty()) {
        let code = match part.as_str() {
            "ctrl" | "control" => { mods.push(0x11); continue; }
            "alt" => { mods.push(0x12); continue; }
            "shift" => { mods.push(0x10); continue; }
            "win" | "meta" | "super" => { mods.push(0x5B); continue; }
            "enter" | "return" => 0x0D,
            "esc" | "escape" => 0x1B,
            "tab" => 0x09,
            "space" => 0x20,
            "backspace" => 0x08,
            "delete" | "del" => 0x2E,
            "home" => 0x24,
            "end" => 0x23,
            "pageup" => 0x21,
            "pagedown" => 0x22,
            "left" => 0x25,
            "up" => 0x26,
            "right" => 0x27,
            "down" => 0x28,
            "plus" | "=" => 0xBB,
            "minus" | "-" => 0xBD,
            "period" | "." => 0xBE,
            "volumeup" => 0xAF, "volumedown" => 0xAE, "volumemute" => 0xAD,
            "playpause" => 0xB3, "nexttrack" => 0xB0, "prevtrack" => 0xB1,
            "printscreen" | "prtsc" => 0x2C, "insert" => 0x2D,
            p if p.len() == 1 && p.as_bytes()[0].is_ascii_alphanumeric() => p.to_uppercase().as_bytes()[0] as u16,
            p if p.starts_with('f') && p[1..].parse::<u16>().map(|n| (1..=12).contains(&n)).unwrap_or(false) => 0x6F + p[1..].parse::<u16>().unwrap(),
            other => return Err(format!("I do not know the key \"{other}\".")),
        };
        if main.replace(code).is_some() {
            return Err("Only one non-modifier key per shortcut.".into());
        }
    }
    match main {
        Some(m) => Ok((mods, m)),
        // A lone Alt (or Ctrl, Shift, Win) is a real key press: Alt alone shows Office ribbon key tips.
        None if mods.len() == 1 => Ok((vec![], mods[0])),
        None => Err("That shortcut has no key.".into()),
    }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
    use windows::core::{BOOL, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, RECT};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Accessibility::*;
    use windows::core::BSTR;

    thread_local! {
        /// Creating the automation object costs a few ms; each worker thread keeps one.
        static UIA: std::cell::RefCell<Option<IUIAutomation>> = const { std::cell::RefCell::new(None) };
    }
    unsafe fn automation() -> Result<IUIAutomation, String> {
        UIA.with(|c| {
            if let Some(a) = c.borrow().as_ref() { return Ok(a.clone()) }
            let a: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|e| e.to_string())?;
            // An app that does not answer (WhatsApp while it loads) must not hold MeeAi for long: give up after
            // a few seconds and read the screen's text instead.
            if let Ok(a2) = windows::core::Interface::cast::<IUIAutomation2>(&a) { let _ = a2.SetConnectionTimeout(1500); let _ = a2.SetTransactionTimeout(3000); }
            *c.borrow_mut() = Some(a.clone());
            Ok(a)
        })
    }

    // Counts UI changes in the front app, so "has the screen settled?" is a cheap number check
    // instead of re-reading the whole control tree every 70 ms.
    static LAST_UI_EVENT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    fn now_ms() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

    unsafe extern "system" fn on_event(_: HWINEVENTHOOK, event: u32, hwnd: HWND, id_object: i32, _: i32, _: u32, _: u32) {
        // The mouse pointer and the blinking caret move all the time and say nothing about the app.
        if id_object == OBJID_CURSOR.0 || id_object == OBJID_CARET.0 { return }
        if event != EVENT_SYSTEM_FOREGROUND {
            let mut pid = 0u32;
            let mut fg_pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut fg_pid));
            if pid == 0 || pid != fg_pid || pid == std::process::id() { return }
        }
        LAST_UI_EVENT.store(now_ms(), Ordering::Relaxed);
    }

    // Background mode: the window MeeAi works in while the person keeps using their PC. 0 = off.
    static TARGET: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
    /// The text box last "clicked" in background mode, where typing goes.
    static FIELD: std::sync::Mutex<Option<(i32, i32)>> = std::sync::Mutex::new(None);
    const NOT_BG: &str = "I cannot do that without your mouse and keyboard. Turn off background mode for this task.";

    fn target() -> Option<HWND> {
        let t = TARGET.load(Ordering::SeqCst);
        (t != 0).then(|| HWND(t as *mut _))
    }
    fn set_target(h: HWND) { TARGET.store(h.0 as isize, Ordering::SeqCst); *FIELD.lock().unwrap() = None; }

    pub fn set_background(on: bool) -> Result<(), String> {
        TARGET.store(0, Ordering::SeqCst);
        *FIELD.lock().unwrap() = None;
        if on {
            let h = top_windows().into_iter()
                .find(|h| unsafe { !IsIconic(*h).as_bool() } && process_name(*h) != "meeai" && window_title(*h) != "Program Manager")
                .ok_or("There is no open window to work in.")?;
            set_target(h);
        }
        Ok(())
    }

    /// Every on-screen element of the background window.
    unsafe fn elements() -> Result<Vec<IUIAutomationElement>, String> {
        let h = target().ok_or(NOT_BG)?;
        if !IsWindow(Some(h)).as_bool() || IsIconic(h).as_bool() { return Err("The window I was working in was closed or minimised.".into()) }
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let ua = automation()?;
        let root = ua.ElementFromHandle(h).map_err(|e| e.to_string())?;
        let all = root.FindAll(TreeScope_Descendants, &ua.CreateTrueCondition().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        Ok((0..all.Length().unwrap_or(0).min(1500)).filter_map(|i| all.GetElement(i).ok())
            .filter(|e| !e.CurrentIsOffscreen().unwrap_or(BOOL(0)).as_bool()).collect())
    }

    fn area(r: &RECT) -> i64 { (r.right - r.left) as i64 * (r.bottom - r.top) as i64 }
    fn holds(r: &RECT, x: i32, y: i32) -> bool { x >= r.left && x < r.right && y >= r.top && y < r.bottom }
    unsafe fn is_text_box(e: &IUIAutomationElement) -> bool {
        matches!(e.CurrentControlType().map(|c| c.0).unwrap_or(0), 50004 | 50030)
    }

    /// Presses the smallest control at that spot through UI Automation, so the pointer never moves.
    fn invoke_at(x: i32, y: i32) -> Result<(), String> {
        use windows::core::Interface;
        unsafe {
            let mut hits: Vec<(i64, IUIAutomationElement)> = elements()?.into_iter()
                .filter_map(|e| { let r = e.CurrentBoundingRectangle().ok()?; holds(&r, x, y).then(|| (area(&r), e)) }).collect();
            hits.sort_by_key(|h| h.0);
            for (_, e) in hits {
                if is_text_box(&e) { *FIELD.lock().unwrap() = Some((x, y)); return Ok(()) }
                macro_rules! try_pattern {
                    ($id:expr, $ty:ty, $act:ident) => {
                        if let Ok(p) = e.GetCurrentPattern($id).and_then(|u| u.cast::<$ty>()) { return p.$act().map_err(|e| e.to_string()) }
                    };
                }
                try_pattern!(UIA_InvokePatternId, IUIAutomationInvokePattern, Invoke);
                try_pattern!(UIA_TogglePatternId, IUIAutomationTogglePattern, Toggle);
                try_pattern!(UIA_SelectionItemPatternId, IUIAutomationSelectionItemPattern, Select);
                try_pattern!(UIA_ExpandCollapsePatternId, IUIAutomationExpandCollapsePattern, Expand);
            }
        }
        Err(NOT_BG.into())
    }

    /// Adds text to the chosen (or only) text box of the background window.
    fn set_text(text: &str) -> Result<(), String> {
        use windows::core::Interface;
        unsafe {
            let at = *FIELD.lock().unwrap();
            let mut boxes: Vec<IUIAutomationElement> = elements()?.into_iter()
                .filter(|e| is_text_box(e))
                .filter(|e| at.is_none_or(|(x, y)| e.CurrentBoundingRectangle().is_ok_and(|r| holds(&r, x, y))))
                .collect();
            if at.is_none() && boxes.len() != 1 { return Err("Say which box to click first, then what to type.".into()) }
            boxes.sort_by_key(|e| e.CurrentBoundingRectangle().map(|r| area(&r)).unwrap_or(0));
            let e = boxes.first().ok_or("I no longer see that text box.")?;
            if e.CurrentIsPassword().map_err(|e| e.to_string())?.as_bool() { return Err("I never type into password fields.".into()) }
            let v: IUIAutomationValuePattern = e.GetCurrentPattern(UIA_ValuePatternId).and_then(|u| u.cast()).map_err(|_| NOT_BG.to_string())?;
            let old = v.CurrentValue().map_err(|e| e.to_string())?;
            v.SetValue(&BSTR::from(format!("{}{text}", String::from_utf16_lossy(&old)))).map_err(|e| e.to_string())
        }
    }

    /// Starts the watcher thread once. Returns ms since the front app last changed, or None if hooks failed.
    /// Time since the app last changed, going by both its UI events and the pixels of the live feed.
    pub fn ui_quiet_ms() -> Option<u64> {
        let events = events_quiet_ms()?;
        let live = now_ms().saturating_sub(LAST_FRAME.load(Ordering::Relaxed)) < 600;
        Some(blend_quiet(events, live.then(|| now_ms().saturating_sub(LAST_PIXELS.load(Ordering::Relaxed)))))
    }

    static LAST_FRAME: AtomicU64 = AtomicU64::new(0);
    static LAST_PIXELS: AtomicU64 = AtomicU64::new(0);
    /// The small picture the screen was read from, and what was read.
    static READ: std::sync::Mutex<Option<(Vec<u8>, Vec<Control>)>> = std::sync::Mutex::new(None);

    fn small_frame() -> Option<Vec<u8>> {
        unsafe {
            let (w, h) = (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
            if w <= 0 || h <= 0 { return None }
            grab(w, h, 480, 270).ok()
        }
    }

    /// The live feed: watches the screen while MeeAi is active and reads it as soon as it holds still,
    /// so the text is already known when a step needs it. Frames stay in memory and are never saved or sent.
    pub fn watch_screen(active: &'static std::sync::atomic::AtomicBool) {
        std::thread::spawn(move || {
            let mut last: Vec<u8> = Vec::new();
            loop {
                std::thread::sleep(std::time::Duration::from_millis(125));
                if !active.load(Ordering::SeqCst) || target().is_some() {
                    if let Ok(mut r) = READ.lock() { *r = None }
                    continue
                }
                let Some(frame) = small_frame() else { continue };
                LAST_FRAME.store(now_ms(), Ordering::Relaxed);
                if screen_changed(&last, &frame) { LAST_PIXELS.store(now_ms(), Ordering::Relaxed) }
                let still = now_ms().saturating_sub(LAST_PIXELS.load(Ordering::Relaxed)) >= 300;
                let unread = READ.lock().map(|r| r.as_ref().map_or(true, |(f, _)| *f != frame)).unwrap_or(false);
                if still && unread {
                    if let Ok(found) = read_screen() {
                        if let Ok(mut r) = READ.lock() { *r = Some((frame.clone(), found)) }
                    }
                }
                last = frame;
            }
        });
    }

    pub fn ocr_screen() -> Result<Vec<Control>, String> {
        // The screen shows whatever is in front, not the background window.
        if target().is_some() { return Ok(vec![]) }
        // Already read by the live feed, and not one pixel of the small picture has moved since.
        if let Some(now) = small_frame() {
            if let Ok(r) = READ.lock() {
                if let Some((f, found)) = r.as_ref() { if *f == now { return Ok(found.clone()) } }
            }
        }
        read_screen()
    }

    fn events_quiet_ms() -> Option<u64> {
        if target().is_some() { return None }
        static STARTED: std::sync::Once = std::sync::Once::new();
        static OK: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
        STARTED.call_once(|| {
            LAST_UI_EVENT.store(now_ms(), Ordering::Relaxed);
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || unsafe {
                let a = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, None, Some(on_event), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
                let b = SetWinEventHook(EVENT_OBJECT_CREATE, EVENT_OBJECT_VALUECHANGE, None, Some(on_event), 0, 0, WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS);
                let _ = tx.send(!a.is_invalid() && !b.is_invalid());
                let mut msg = MSG::default();
                while GetMessageW(&mut msg, None, 0, 0).as_bool() { let _ = DispatchMessageW(&msg); }
            });
            OK.store(rx.recv().unwrap_or(false), Ordering::SeqCst);
        });
        if OK.load(Ordering::SeqCst) { Some(now_ms().saturating_sub(LAST_UI_EVENT.load(Ordering::Relaxed))) } else { None }
    }
    use windows::Win32::Foundation::LPARAM;
    use windows::Win32::UI::Input::KeyboardAndMouse::*;
    use windows::Win32::UI::WindowsAndMessaging::*;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    static OWN_INPUT: AtomicU32 = AtomicU32::new(0);

    fn last_input() -> u32 {
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        unsafe { let _ = GetLastInputInfo(&mut li); }
        li.dwTime
    }

    pub fn mark_own_input() { OWN_INPUT.store(last_input(), Ordering::SeqCst); }
    pub fn user_took_over() -> bool {
        // In background mode the person is meant to keep working.
        if target().is_some() { return false }
        let own = OWN_INPUT.load(Ordering::SeqCst);
        // Clicks on MeeAi's own windows (Stop, Open settings, an answer) are not taking over the PC.
        let mut fg = 0u32;
        unsafe { GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut fg)); }
        own != 0 && last_input() != own && fg != std::process::id()
    }

    pub fn open_app(app: &str) -> Result<(), String> {
        if let Some(link) = safe_link(app) {
            use windows::core::HSTRING;
            use windows::Win32::UI::Shell::ShellExecuteW;
            let r = unsafe { ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(link), None, None, SW_SHOWNORMAL) };
            return if r.0 as isize > 32 { Ok(()) } else { Err("Windows has no app set up to open that link.".into()) };
        }
        let a = safe_app_name(app)?;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", a])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Could not open {a}: {e}"))
    }

    /// A web link in a named browser ("chrome", "edge"). ShellExecute finds the browser through App Paths and gets
    /// the link as one argument, so nothing passes through a shell.
    pub fn open_in(browser: &str, url: &str) -> Result<(), String> {
        let exe = browser_exe(browser)?;
        let url = safe_url(url)?;
        use windows::core::HSTRING;
        use windows::Win32::UI::Shell::ShellExecuteW;
        let r = unsafe { ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(exe), &HSTRING::from(format!("\"{url}\"")), None, SW_SHOWNORMAL) };
        if r.0 as isize > 32 { Ok(()) } else { open_app(url).map_err(|_| format!("{browser} is not installed, and the link did not open in the default browser either.")) }
    }

    fn send(inputs: &[INPUT]) -> Result<(), String> {
        let n = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
        if n as usize == inputs.len() { Ok(()) } else { Err("Windows blocked the input. A program running as administrator can block it.".into()) }
    }

    fn key_input(vk: u16, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
    }

    fn mouse_input(flags: MOUSE_EVENT_FLAGS, data: i32) -> INPUT {
        INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: 0, dy: 0, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
    }

    /// Keys meant for an app must never land in MeeAi itself (it typed into its own window once): if MeeAi is
    /// in front, it steps aside so the app the person was using comes back.
    fn not_into_meeai() {
        unsafe {
            let fg = GetForegroundWindow();
            let mut pid = 0u32;
            GetWindowThreadProcessId(fg, Some(&mut pid));
            if pid == std::process::id() {
                let _ = ShowWindow(fg, SW_MINIMIZE);
                std::thread::sleep(std::time::Duration::from_millis(350));
            }
        }
    }

    pub fn type_text(text: &str) -> Result<(), String> {
        if target().is_some() { return set_text(text) }
        not_into_meeai();
        // Small batches: fast, but slow apps still get time to keep up and drop nothing.
        let units: Vec<u16> = text.encode_utf16().collect();
        for chunk in units.chunks(24) {
            let batch: Vec<INPUT> = chunk.iter().flat_map(|&u| [key_input(0, u, KEYEVENTF_UNICODE), key_input(0, u, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)]).collect();
            send(&batch)?;
            std::thread::sleep(std::time::Duration::from_millis(4));
        }
        Ok(())
    }

    pub fn press(combo: &str) -> Result<(), String> {
        if target().is_some() { return Err(NOT_BG.into()) }
        not_into_meeai();
        let (mods, key) = parse_combo(combo)?;
        let mut down: Vec<INPUT> = mods.iter().map(|m| key_input(*m, 0, KEYBD_EVENT_FLAGS(0))).collect();
        down.push(key_input(key, 0, KEYBD_EVENT_FLAGS(0)));
        down.push(key_input(key, 0, KEYEVENTF_KEYUP));
        down.extend(mods.iter().rev().map(|m| key_input(*m, 0, KEYEVENTF_KEYUP)));
        send(&down)
    }

    pub fn scroll(dy: i32) -> Result<(), String> {
        if target().is_some() { return Err(NOT_BG.into()) }
        // One wheel notch is 120 units; positive dy means "down", which is a negative wheel delta.
        send(&[mouse_input(MOUSEEVENTF_WHEEL, -dy * 120)])
    }

    /// Glides the pointer so the person can see where it is going and can grab it.
    pub fn click(x: i32, y: i32, right: bool, double: bool) -> Result<(), String> {
        if target().is_some() { return if right || double { Err(NOT_BG.into()) } else { invoke_at(x, y) } }
        let mut p = windows::Win32::Foundation::POINT::default();
        unsafe { let _ = GetCursorPos(&mut p); }
        // A short visible glide (about 50 ms) so the person can follow the pointer.
        for i in 1..=8 {
            let nx = p.x + (x - p.x) * i / 8;
            let ny = p.y + (y - p.y) * i / 8;
            unsafe { let _ = SetCursorPos(nx, ny); }
            std::thread::sleep(std::time::Duration::from_millis(6));
        }
        let (d, u) = if right { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) } else { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) };
        for _ in 0..(if double { 2 } else { 1 }) {
            send(&[mouse_input(d, 0), mouse_input(u, 0)])?;
            std::thread::sleep(std::time::Duration::from_millis(40));
        }
        Ok(())
    }

    /// Press, glide, release: the person sees the drag happen and can grab the mouse to cancel it.
    pub fn drag(x1: i32, y1: i32, x2: i32, y2: i32) -> Result<(), String> {
        if target().is_some() { return Err(NOT_BG.into()) }
        unsafe { let _ = SetCursorPos(x1, y1); }
        std::thread::sleep(std::time::Duration::from_millis(60));
        send(&[mouse_input(MOUSEEVENTF_LEFTDOWN, 0)])?;
        for i in 1..=24 {
            unsafe { let _ = SetCursorPos(x1 + (x2 - x1) * i / 24, y1 + (y2 - y1) * i / 24); }
            std::thread::sleep(std::time::Duration::from_millis(14));
        }
        std::thread::sleep(std::time::Duration::from_millis(80));
        send(&[mouse_input(MOUSEEVENTF_LEFTUP, 0)])
    }

    fn window_title(h: HWND) -> String {
        let mut buf = [0u16; 512];
        let n = unsafe { GetWindowTextW(h, &mut buf) };
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    fn process_name(h: HWND) -> String {
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(h, Some(&mut pid)); }
        let Ok(p) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else { return String::new() };
        let mut buf = [0u16; 520];
        let mut len = buf.len() as u32;
        let ok = unsafe { QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut len) }.is_ok();
        unsafe { let _ = CloseHandle(p); }
        if !ok { return String::new(); }
        let path = String::from_utf16_lossy(&buf[..len as usize]);
        path.rsplit('\\').next().unwrap_or("").trim_end_matches(".exe").to_string()
    }

    fn role_name(id: i32) -> &'static str {
        match id {
            50000 => "button", 50002 => "checkbox", 50003 => "combobox", 50004 => "edit", 50005 => "link",
            50006 => "image", 50007 => "listitem", 50008 => "list", 50009 => "menu", 50010 => "menubar",
            50011 => "menuitem", 50013 => "radio", 50018 => "tab", 50019 => "tabitem", 50020 => "text",
            50012 => "progressbar", 50023 => "tree", 50024 => "treeitem", 50026 => "group", 50028 => "table", 50029 => "dataitem",
            50030 => "document", 50032 => "window", 50034 => "header", 50035 => "headeritem", 50036 => "table",
            _ => "control",
        }
    }

    /// Reads the controls of the window in front. This is the "screen understanding" that needs no
    /// vision model: Windows already knows the name and place of every button and field.
    pub fn screen_info() -> Result<ScreenInfo, String> {
        let fg = target().unwrap_or_else(|| unsafe { GetForegroundWindow() });
        if fg.0.is_null() {
            return Ok(ScreenInfo { window_title: String::new(), process: String::new(), controls: vec![] });
        }
        let title = window_title(fg);
        let process = process_name(fg);
        // A COM failure (an app that closed mid-read, a window run as administrator, a dead UIA proxy such as
        // 0x80010012) must not end the task: drop the cached automation object, try once more, then carry on
        // with no controls so on-screen text reading takes over.
        let controls = read_controls(fg).or_else(|_| { UIA.with(|c| *c.borrow_mut() = None); read_controls(fg) }).unwrap_or_default();
        Ok(ScreenInfo { window_title: title, process, controls })
    }

    fn read_controls(fg: HWND) -> Result<Vec<Control>, String> {
        let mut controls = Vec::new();
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let ua = automation()?;
            let root = ua.ElementFromHandle(fg).map_err(|e| e.to_string())?;
            let cond = ua.CreateTrueCondition().map_err(|e| e.to_string())?;
            // One cross-process call fetches every property of every control. Reading them one by one
            // costs a round trip each and made a full read take seconds in big apps.
            let cr = ua.CreateCacheRequest().map_err(|e| e.to_string())?;
            for p in [UIA_NamePropertyId, UIA_ControlTypePropertyId, UIA_BoundingRectanglePropertyId, UIA_AutomationIdPropertyId,
                      UIA_IsEnabledPropertyId, UIA_HasKeyboardFocusPropertyId, UIA_IsPasswordPropertyId, UIA_IsOffscreenPropertyId, UIA_ValueValuePropertyId] {
                cr.AddProperty(p).map_err(|e| e.to_string())?;
            }
            let all = root.FindAllBuildCache(TreeScope_Descendants, &cond, &cr).map_err(|e| e.to_string())?;
            let n = all.Length().unwrap_or(0).min(1500);
            for i in 0..n {
                let Ok(el) = all.GetElement(i) else { continue };
                if el.CachedIsOffscreen().unwrap_or(BOOL(0)).as_bool() { continue }
                let name = el.CachedName().map(|s| String::from_utf16_lossy(&s)).unwrap_or_default();
                let password = el.CachedIsPassword().unwrap_or(BOOL(0)).as_bool();
                let ct = el.CachedControlType().map(|c| c.0).unwrap_or(0);
                let editable = ct == 50004;
                if name.is_empty() && !password && !editable && ct != 50030 { continue }
                let r: RECT = el.CachedBoundingRectangle().unwrap_or_default();
                let (w, h) = (r.right - r.left, r.bottom - r.top);
                if w <= 0 || h <= 0 { continue }
                let role = role_name(ct).to_string();
                let id = el.CachedAutomationId().map(|s| String::from_utf16_lossy(&s)).unwrap_or_default();
                let enabled = el.CachedIsEnabled().unwrap_or(BOOL(1)).as_bool();
                let focused = el.CachedHasKeyboardFocus().unwrap_or(BOOL(0)).as_bool();
                let value = if password || (role != "edit" && role != "document") { None } else {
                    el.GetCachedPropertyValue(UIA_ValueValuePropertyId).ok()
                        .and_then(|v| BSTR::try_from(&v).ok()).map(|b| String::from_utf16_lossy(&b))
                        .map(|v| v.chars().take(400).collect())
                };
                controls.push(Control { name, role, x: r.left, y: r.top, w, h, password, id, enabled, focused, value });
                if controls.len() >= 600 { break }
            }
        }
        Ok(controls)
    }
    unsafe extern "system" fn collect(h: HWND, l: LPARAM) -> BOOL {
        let out = &mut *(l.0 as *mut Vec<HWND>);
        if IsWindowVisible(h).as_bool() && GetWindowTextLengthW(h) > 0 && GetWindow(h, GW_OWNER).map(|o| o.0.is_null()).unwrap_or(true) {
            out.push(h);
        }
        BOOL(1)
    }

    fn top_windows() -> Vec<HWND> {
        let mut v: Vec<HWND> = Vec::new();
        unsafe { let _ = EnumWindows(Some(collect), LPARAM(&mut v as *mut _ as isize)); }
        v
    }

    /// Visible top-level windows, front to back.
    pub fn list_windows() -> Vec<WindowInfo> {
        top_windows().into_iter()
            .map(|h| WindowInfo { title: window_title(h), process: process_name(h), minimized: unsafe { IsIconic(h).as_bool() } })
            .filter(|w| !w.title.is_empty() && w.process != "meeai" && w.title != "Program Manager")
            .collect()
    }

    /// Brings the first window whose title or program matches to the front.
    pub fn focus_window(query: &str) -> Result<String, String> {
        let q = query.to_lowercase();
        let h = top_windows().into_iter().find(|h| {
            let t = window_title(*h).to_lowercase();
            let p = process_name(*h).to_lowercase();
            p != "meeai" && (p == q || t.contains(&q))
        }).ok_or_else(|| format!("No open window matches \"{query}\"."))?;
        // Background mode: work there without bringing it to the front.
        if target().is_some() { set_target(h); return Ok(window_title(h)) }
        unsafe {
            if IsIconic(h).as_bool() { let _ = ShowWindow(h, SW_RESTORE); }
            // Windows only lets the foreground app hand over focus; a harmless Alt tap satisfies that rule.
            let _ = send(&[key_input(0x12, 0, KEYBD_EVENT_FLAGS(0)), key_input(0x12, 0, KEYEVENTF_KEYUP)]);
            let _ = SetForegroundWindow(h);
            let _ = BringWindowToTop(h);
        }
        Ok(window_title(h))
    }

    /// The primary screen (sw x sh) scaled into w x h pixels, BGRA.
    unsafe fn grab(sw: i32, sh: i32, w: i32, h: i32) -> Result<Vec<u8>, String> {
        use windows::Win32::Graphics::Gdi::*;
        let screen = GetDC(None);
        let mem = CreateCompatibleDC(Some(screen));
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp.into());
        SetStretchBltMode(mem, HALFTONE);
        let copied = StretchBlt(mem, 0, 0, w, h, Some(screen), 0, 0, sw, sh, SRCCOPY).as_bool();
        let mut info = BITMAPINFO::default();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default()
        };
        let mut px = vec![0u8; (w * h * 4) as usize];
        let rows = if copied { GetDIBits(mem, bmp, 0, h as u32, Some(px.as_mut_ptr() as *mut _), &mut info, DIB_RGB_COLORS) } else { 0 };
        SelectObject(mem, old);
        let _ = DeleteObject(bmp.into());
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        if rows == 0 { return Err("Could not capture the screen.".into()); }
        Ok(px)
    }

    pub fn capture() -> Result<Shot, String> {
        if target().is_some() { return Err(NOT_BG.into()) }
        unsafe {
            let (width, height) = (GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN));
            if width <= 0 || height <= 0 { return Err("Could not capture the screen.".into()) }
            let w = width.min(1280);
            let h = (height as i64 * w as i64 / width as i64) as i32;
            Ok(Shot { data: base64(&bmp(w, h, &grab(width, height, w, h)?)), width, height })
        }
    }

    /// Reads text straight from pixels with the OCR that ships with Windows. Used when an app
    /// (a remote desktop, a canvas, a game) exposes nothing through UI Automation.
    fn read_screen() -> Result<Vec<Control>, String> {
        use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
        use windows::Media::Ocr::OcrEngine;
        use windows::Storage::Streams::DataWriter;
        unsafe {
            let w = GetSystemMetrics(SM_CXSCREEN);
            let h = GetSystemMetrics(SM_CYSCREEN);
            if w <= 0 || h <= 0 { return Ok(vec![]); }
            let px = grab(w, h, w, h)?;

            let writer = DataWriter::new().map_err(|e| e.to_string())?;
            writer.WriteBytes(&px).map_err(|e| e.to_string())?;
            let buf = writer.DetachBuffer().map_err(|e| e.to_string())?;
            let bitmap = SoftwareBitmap::CreateCopyFromBuffer(&buf, BitmapPixelFormat::Bgra8, w, h)
                .and_then(|b| SoftwareBitmap::ConvertWithAlpha(&b, BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied))
                .map_err(|e| e.to_string())?;
            let engine = OcrEngine::TryCreateFromUserProfileLanguages()
                .map_err(|_| "No OCR language is installed in Windows.".to_string())?;
            let result = engine.RecognizeAsync(&bitmap).and_then(|op| op.join()).map_err(|e| e.to_string())?;
            let mut out = Vec::new();
            for line in result.Lines().map_err(|e| e.to_string())? {
                let text = line.Text().map(|t| String::from_utf16_lossy(&t)).unwrap_or_default();
                let words = line.Words().map_err(|e| e.to_string())?;
                let (mut l, mut t, mut r, mut b) = (f32::MAX, f32::MAX, 0f32, 0f32);
                for word in words {
                    let rc = word.BoundingRect().map_err(|e| e.to_string())?;
                    l = l.min(rc.X); t = t.min(rc.Y); r = r.max(rc.X + rc.Width); b = b.max(rc.Y + rc.Height);
                }
                if text.trim().is_empty() || r <= l { continue }
                out.push(Control { name: text, role: "ocr".into(), x: l as i32, y: t as i32, w: (r - l) as i32, h: (b - t) as i32, password: false, id: String::new(), enabled: true, focused: false, value: None });
            }
            Ok(out)
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    const NO: &str = "Computer control is only available on Windows.";
    pub fn mark_own_input() {}
    pub fn set_background(_: bool) -> Result<(), String> { Ok(()) }
    pub fn capture() -> Result<Shot, String> { Err(NO.into()) }
    pub fn user_took_over() -> bool { false }
    pub fn open_app(app: &str) -> Result<(), String> { safe_app_name(app)?; Err(NO.into()) }
    pub fn open_in(b: &str, u: &str) -> Result<(), String> { browser_exe(b)?; safe_url(u)?; Err(NO.into()) }
    pub fn type_text(_: &str) -> Result<(), String> { Err(NO.into()) }
    pub fn press(combo: &str) -> Result<(), String> { parse_combo(combo)?; Err(NO.into()) }
    pub fn scroll(_: i32) -> Result<(), String> { Err(NO.into()) }
    pub fn click(_: i32, _: i32, _: bool, _: bool) -> Result<(), String> { Err(NO.into()) }
    pub fn drag(_: i32, _: i32, _: i32, _: i32) -> Result<(), String> { Err(NO.into()) }
    pub fn screen_info() -> Result<ScreenInfo, String> {
        Ok(ScreenInfo { window_title: String::new(), process: String::new(), controls: vec![] })
    }
    pub fn ocr_screen() -> Result<Vec<Control>, String> { Err(NO.into()) }
    pub fn list_windows() -> Vec<WindowInfo> { vec![] }
    pub fn focus_window(_: &str) -> Result<String, String> { Err(NO.into()) }
    pub fn ui_quiet_ms() -> Option<u64> { None }
    pub fn watch_screen(_: &'static std::sync::atomic::AtomicBool) {}
}

pub use imp::*;

/// More than a blinking caret: over 64 of the small picture's pixels differ (BGRA, 4 bytes each).
pub fn screen_changed(a: &[u8], b: &[u8]) -> bool {
    a.len() != b.len() || a.chunks_exact(4).zip(b.chunks_exact(4)).filter(|(x, y)| x != y).nth(64).is_some()
}

/// Pixels may hold a step back for at most 1.5 s past the last UI event, so a playing video never stalls a task.
pub fn blend_quiet(events: u64, pixels: Option<u64>) -> u64 {
    match pixels { Some(p) if events < 1500 => events.min(p), _ => events }
}

#[cfg(test)]
mod live_tests {
    use super::*;
    #[test]
    fn caret_is_not_a_change_and_video_cannot_stall() {
        let a = vec![0u8; 4000];
        let mut b = a.clone();
        b[..40].fill(9);
        assert!(!screen_changed(&a, &b));
        b[..400].fill(9);
        assert!(screen_changed(&a, &b));
        assert_eq!(blend_quiet(400, Some(50)), 50);
        assert_eq!(blend_quiet(1600, Some(0)), 1600);
        assert_eq!(blend_quiet(400, None), 400);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combos() {
        assert_eq!(parse_combo("Ctrl+Shift+S").unwrap(), (vec![0x11, 0x10], b'S' as u16));
        assert_eq!(parse_combo("F5").unwrap(), (vec![], 0x74));
        assert_eq!(parse_combo("Alt+Tab").unwrap().1, 0x09);
        assert_eq!(parse_combo("Alt").unwrap(), (vec![], 0x12));
        assert!(parse_combo("Ctrl+Alt").is_err());
        assert_eq!(parse_combo("VolumeUp").unwrap(), (vec![], 0xAF));
        assert_eq!(parse_combo("Win+.").unwrap(), (vec![0x5B], 0xBE));
        assert!(parse_combo("A+B").is_err());
        assert!(parse_combo("Ctrl+Banana").is_err());
    }

    #[test]
    fn app_names() {
        assert!(safe_app_name("notepad").is_ok());
        assert!(safe_link("mailto:a@b.com?subject=Hi%20there").is_some());
        assert!(safe_link("search-ms:query=budget").is_some());
        assert!(safe_link("file:///C:/Windows/System32/cmd.exe").is_none());
        assert!(safe_link("C:\\Windows\\notepad.exe").is_none());
        assert!(safe_app_name("ms-settings:").is_ok());
        assert!(safe_app_name("notepad & del *").is_err());
        assert!(safe_app_name("").is_err());
        assert!(safe_app_name("blank document in it").is_err());
        assert!(safe_link("shell:My Pictures").is_some());
        assert!(safe_link("shell:AppsFolder\\x").is_none());
    }

    #[test]
    fn browser_links() {
        assert_eq!(browser_exe("Google Chrome").unwrap(), "chrome.exe");
        assert_eq!(browser_exe("edge").unwrap(), "msedge.exe");
        assert!(browser_exe("cmd").is_err());
        assert!(safe_url("https://mail.google.com/mail/?view=cm&fs=1&to=a%40b.com&body=hi").is_ok());
        assert!(safe_url("https://x.com/\" --evil").is_err());
        assert!(safe_url("file:///C:/x").is_err());
    }
}

#[cfg(test)]
mod picture_tests {
    use super::*;
    #[test]
    fn encodes_the_screen_picture() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
        let f = bmp(2, 1, &[0u8; 8]);
        assert_eq!((&f[..2], f.len()), (&b"BM"[..], 62));
    }
}
