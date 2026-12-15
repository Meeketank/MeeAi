//! The built-in AI: llama.cpp's server (bundled with the app, official build b13343) and a small free
//! model (Qwen2.5 1.5B Instruct, Apache-2.0), all on this PC. The model is downloaded once, from a pinned
//! revision, checked against its SHA-256, and kept across updates. It only listens on 127.0.0.1.

use crate::engines::{self, Engines};
use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

pub const PORT: u16 = 39281;
const MODEL_FILE: &str = "qwen2.5-1.5b-instruct-q4_k_m.gguf";
const MODEL_URL: &str = "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf";
const MODEL_SHA256: &str = "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e";
const MODEL_BYTES: u64 = 1_117_320_736;

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct Brain {
    /// off, downloading, checking, starting, ready, error
    pub state: String,
    pub pct: u8,
    pub error: String,
    pub url: String,
}

static STATE: Mutex<Option<Brain>> = Mutex::new(None);

fn set(app: &AppHandle, b: Brain) {
    *STATE.lock().unwrap() = Some(b.clone());
    let _ = app.emit("meeai://brain", b);
}
fn phase(app: &AppHandle, state: &str, pct: u8) { set(app, Brain { state: state.into(), pct, ..Default::default() }) }
fn fail(app: &AppHandle, error: String) { set(app, Brain { state: "error".into(), error, ..Default::default() }) }

pub fn status() -> Brain { STATE.lock().unwrap().clone().unwrap_or(Brain { state: "off".into(), ..Default::default() }) }

/// Download percentage from bytes on disk; 99 at most until the checksum has passed.
pub fn pct(have: u64) -> u8 { ((have.saturating_mul(100) / MODEL_BYTES).min(99)) as u8 }

/// Gets the model if needed and starts the server. Runs in the background; progress goes out as events.
pub fn prepare(app: AppHandle) {
    let busy = matches!(status().state.as_str(), "downloading" | "checking" | "starting" | "ready");
    if busy { return }
    std::thread::spawn(move || if let Err(e) = run(&app) { fail(&app, e) });
}

fn run(app: &AppHandle) -> Result<(), String> {
    let exe = app.path().resource_dir().map_err(|e| e.to_string())?.join("llama").join("llama-server.exe");
    if !exe.is_file() { return Err("The built-in AI is missing from this install. Reinstall MeeAi.".into()) }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("models");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let model = dir.join(MODEL_FILE);
    let ok_mark = dir.join(format!("{MODEL_FILE}.ok"));
    if !(model.is_file() && std::fs::read_to_string(&ok_mark).map(|s| s.trim() == MODEL_SHA256).unwrap_or(false)) {
        download(app, &dir, &model)?;
        std::fs::write(&ok_mark, MODEL_SHA256).map_err(|e| e.to_string())?;
    }
    phase(app, "starting", 100);
    let state = app.state::<Engines>();
    let args = ["-m", &model.to_string_lossy(), "-c", "4096", "--parallel", "1"].map(String::from).to_vec();
    engines::start(&state, "llm", &exe.to_string_lossy(), args, PORT)?;
    // Loading takes a few seconds; the server answers /health with 200 once it can take requests.
    let url = format!("http://127.0.0.1:{PORT}");
    for _ in 0..120 {
        std::thread::sleep(std::time::Duration::from_millis(500));
        if healthy(&url) { set(app, Brain { state: "ready".into(), pct: 100, url, ..Default::default() }); return Ok(()) }
        if !engines::status(&state).iter().any(|s| s.name == "llm" && s.running) { return Err("The built-in AI stopped while loading. Your PC may be low on memory (it needs about 2 GB free).".into()) }
    }
    Err("The built-in AI did not finish loading in 60 seconds.".into())
}

#[cfg(windows)]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000)
}
#[cfg(not(windows))]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command { cmd }

fn healthy(url: &str) -> bool {
    hidden(std::process::Command::new("curl.exe").args(["-sf", "--max-time", "2", &format!("{url}/health")]))
        .output().map(|o| o.status.success()).unwrap_or(false)
}

/// curl.exe (built into Windows) resumes a broken download with -C -. Progress is read from the file size.
fn download(app: &AppHandle, dir: &std::path::Path, model: &std::path::Path) -> Result<(), String> {
    let part = dir.join(format!("{MODEL_FILE}.part"));
    let size = |p: &std::path::Path| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
    let mut child = hidden(std::process::Command::new("curl.exe").args(["-sSfL", "--retry", "5", "--retry-delay", "3", "-C", "-", "-A", "MeeAi", "-o"]).arg(&part).arg(MODEL_URL))
        .stderr(std::process::Stdio::piped()).spawn().map_err(|e| format!("Could not start the download: {e}"))?;
    loop {
        phase(app, "downloading", pct(size(&part)));
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? {
            if !s.success() {
                let mut err = String::new();
                if let Some(mut e) = child.stderr.take() { use std::io::Read; let _ = e.read_to_string(&mut err); }
                return Err(format!("The AI model download stopped ({}). It will continue from where it stopped next time.", err.trim()));
            }
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(700));
    }
    phase(app, "checking", 99);
    let got = hidden(std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &format!("(Get-FileHash -Algorithm SHA256 -LiteralPath '{}').Hash", part.to_string_lossy().replace('\'', "''"))]))
        .output().map_err(|e| e.to_string())?;
    if !String::from_utf8_lossy(&got.stdout).trim().eq_ignore_ascii_case(MODEL_SHA256) {
        let _ = std::fs::remove_file(&part);
        return Err("The downloaded AI model did not match its checksum, so it was deleted. It will download again next time.".into());
    }
    std::fs::rename(&part, model).map_err(|e| e.to_string())
}

pub fn stop(app: &AppHandle) {
    engines::stop(&app.state::<Engines>(), "llm");
    phase(app, "off", 0);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn progress_never_says_done_before_the_check() {
        assert_eq!(pct(0), 0);
        assert_eq!(pct(MODEL_BYTES / 2), 50);
        assert_eq!(pct(MODEL_BYTES), 99);
        assert_eq!(pct(MODEL_BYTES * 2), 99);
    }
}
