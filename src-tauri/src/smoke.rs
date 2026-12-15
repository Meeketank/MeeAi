//! Runs on the Windows build machine (cargo test in CI): the real native paths, each with a time limit,
//! so a call that hangs on a real PC fails here with its name instead of freezing the app.

use crate::{apps, native};
use std::time::{Duration, Instant};

fn within<T: Send + 'static>(name: &str, secs: u64, f: impl FnOnce() -> T + Send + 'static) -> T {
    let (tx, rx) = std::sync::mpsc::channel();
    let t0 = Instant::now();
    std::thread::spawn(move || { let _ = tx.send(f()); });
    let out = rx.recv_timeout(Duration::from_secs(secs)).unwrap_or_else(|_| panic!("{name} did not finish in {secs}s"));
    println!("{name}: {} ms", t0.elapsed().as_millis());
    out
}

#[test]
fn native_paths_answer_in_time() {
    let s = within("screen_info", 15, native::screen_info).expect("screen_info");
    println!("  front: {:?} ({}), {} controls", s.window_title, s.process, s.controls.len());
    println!("  ui_quiet_ms: {:?}", within("ui_quiet_ms", 10, native::ui_quiet_ms));
    let list = within("list_apps", 90, || apps::list(true));
    println!("  {} apps, first: {:?}", list.len(), list.iter().take(8).map(|a| a.name.as_str()).collect::<Vec<_>>());
    assert!(!list.is_empty(), "no apps found in the Start menu");
    if let Some(np) = list.iter().find(|a| a.name.eq_ignore_ascii_case("notepad")) {
        let target = np.target.clone();
        within("launch notepad", 15, move || apps::launch(&target)).expect("launch");
        std::thread::sleep(Duration::from_secs(3));
        let w = within("list_windows", 10, native::list_windows);
        println!("  windows: {:?}", w.iter().map(|w| (&w.title, &w.process)).collect::<Vec<_>>());
        let s = within("screen_info after launch", 15, native::screen_info).expect("screen_info");
        println!("  front: {:?} ({}), {} controls", s.window_title, s.process, s.controls.len());
        let focus = |s: &native::ScreenInfo| s.controls.iter().find(|c| c.focused).map(|c| format!("{} {:?} = {:?}", c.role, c.name, c.value));
        println!("  focused before typing: {:?}", focus(&s));
        within("type_text", 10, || native::type_text("hello from MeeAi")).expect("type");
        std::thread::sleep(Duration::from_millis(800));
        let s = within("screen_info after typing", 15, native::screen_info).expect("screen_info");
        println!("  focused after typing: {:?}", focus(&s));
        let _ = std::process::Command::new("taskkill").args(["/IM", "notepad.exe", "/F"]).output();
    } else {
        println!("  Notepad is not in the Start menu here");
    }
    within("open_app link", 10, || native::open_app("ms-settings:about")).expect("ms-settings");
}

/// The offline voice path end to end: Windows' own voice says a sentence into a wav, the helper hears it.
#[test]
fn offline_speech_hears_a_sentence() {
    let wav = std::env::temp_dir().join("meeai-voice.wav");
    let say = format!("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('{}'); $s.Speak('open notepad'); $s.Dispose()", wav.display());
    let ok = std::process::Command::new("powershell").args(["-NoProfile", "-Command", &say]).status().map(|s| s.success()).unwrap_or(false);
    if !ok { println!("no speech synthesizer here, skipped"); return }
    let mut c = crate::speech::imp::offline_command("en-US");
    c.env("MEEAI_WAV", &wav);
    let out = within("offline speech", 60, move || c.output()).expect("helper");
    let text = String::from_utf8_lossy(&out.stdout).to_string();
    println!("  helper said: {text:?}");
    if text.contains("No offline speech recognizer") { println!("  no recognizer on this machine, skipped"); return }
    assert!(text.starts_with("R|"), "helper did not start: {text}");
    assert!(text.to_lowercase().contains("note"), "helper did not hear the sentence: {text}");
}
