//! The built-in AI and private voice, all on this PC:
//! - llama.cpp's server (official build b13343) with Qwen2.5 1.5B Instruct (Apache-2.0) reads sentences
//!   the rules do not know;
//! - whisper.cpp's server (official build b5907) with Whisper small (MIT) hears English and Hindi.
//! The programs ship inside the installer. The models are downloaded once, during install (the installer
//! runs `meeai --setup`, which shows the progress), from pinned revisions, checked against SHA-256, and
//! kept across updates. Both servers listen on 127.0.0.1 only.

use crate::engines::{self, Engines};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

pub const LLM_PORT: u16 = 39281;
pub const STT_PORT: u16 = 39282;

pub struct Model { pub label: &'static str, file: &'static str, url: &'static str, sha256: &'static str, pub bytes: u64 }

pub const MODELS: [Model; 2] = [
    Model { label: "AI model (Qwen2.5 1.5B)", file: "qwen2.5-1.5b-instruct-q4_k_m.gguf",
        url: "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf",
        sha256: "6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e", bytes: 1_117_320_736 },
    Model { label: "Voice model (Whisper small)", file: "ggml-small-q5_1.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin",
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb", bytes: 190_085_487 },
];

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct Brain {
    /// off, downloading, checking, starting, ready, error
    pub state: String,
    /// What is being worked on now ("AI model (Qwen2.5 1.5B)").
    pub item: String,
    /// Over all downloads together.
    pub pct: u8,
    pub error: String,
    /// Planner address once ready.
    pub url: String,
    /// Voice address once ready (empty if the voice server could not start).
    pub stt_url: String,
}

static STATE: Mutex<Option<Brain>> = Mutex::new(None);

fn set(app: &AppHandle, b: Brain) {
    *STATE.lock().unwrap() = Some(b.clone());
    let _ = app.emit("meeai://brain", b);
}
fn phase(app: &AppHandle, state: &str, item: &str, pct: u8) { set(app, Brain { state: state.into(), item: item.into(), pct, ..Default::default() }) }

pub fn status() -> Brain { STATE.lock().unwrap().clone().unwrap_or(Brain { state: "off".into(), ..Default::default() }) }

/// Percentage over all models from bytes already on disk; 99 at most until the checksums pass.
pub fn pct(done_before: u64, have: u64) -> u8 {
    let total: u64 = MODELS.iter().map(|m| m.bytes).sum();
    ((done_before + have).saturating_mul(100) / total).min(99) as u8
}

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("models");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}
fn verified(dir: &Path, m: &Model) -> bool {
    dir.join(m.file).is_file() && std::fs::read_to_string(dir.join(format!("{}.ok", m.file))).map(|s| s.trim() == m.sha256).unwrap_or(false)
}

/// Downloads whatever model is missing. Used by the installer's setup step and, if that was skipped, at start.
pub fn ensure_models(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = models_dir(app)?;
    let mut before = 0;
    for m in &MODELS {
        if !verified(&dir, m) {
            download(app, &dir, m, before)?;
            std::fs::write(dir.join(format!("{}.ok", m.file)), m.sha256).map_err(|e| e.to_string())?;
        }
        before += m.bytes;
    }
    Ok(dir)
}

fn busy() -> bool { matches!(status().state.as_str(), "downloading" | "checking" | "starting" | "ready") }

/// Gets the models if needed and starts both servers, in the background; progress goes out as events.
pub fn prepare(app: AppHandle) {
    // The CI self-test checks the app, not a 1.3 GB download.
    if busy() || std::env::var_os("MEEAI_SELFTEST").is_some() { return }
    std::thread::spawn(move || if let Err(e) = run(&app) { set(&app, Brain { state: "error".into(), error: e, ..Default::default() }) });
}

/// The installer's step: download with a visible window, then report how it went.
pub fn setup(app: AppHandle) {
    if busy() { return }
    std::thread::spawn(move || match ensure_models(&app) {
        Ok(_) => phase(&app, "installed", "", 100),
        Err(e) => set(&app, Brain { state: "error".into(), error: e, ..Default::default() }),
    });
}

fn run(app: &AppHandle) -> Result<(), String> {
    let res = app.path().resource_dir().map_err(|e| e.to_string())?;
    let llama = res.join("llama").join("llama-server.exe");
    let whisper = res.join("whisper").join("whisper-server.exe");
    if !llama.is_file() { return Err("The built-in AI is missing from this install. Reinstall MeeAi.".into()) }
    let dir = ensure_models(app)?;
    phase(app, "starting", "", 100);
    let state = app.state::<Engines>();
    let threads = std::thread::available_parallelism().map(|n| (n.get() / 2).max(2)).unwrap_or(4).to_string();
    let path = |m: &Model| dir.join(m.file).to_string_lossy().into_owned();
    engines::start(&state, "llm", &llama.to_string_lossy(), vec!["-m".into(), path(&MODELS[0]), "-c".into(), "4096".into(), "--parallel".into(), "1".into(), "-t".into(), threads.clone()], LLM_PORT)?;
    // Voice is a bonus: if it cannot start, Windows speech still works.
    let stt_ok = whisper.is_file() && engines::start(&state, "stt", &whisper.to_string_lossy(), vec!["-m".into(), path(&MODELS[1]), "-l".into(), "auto".into(), "-t".into(), threads], STT_PORT).is_ok();
    let url = format!("http://127.0.0.1:{LLM_PORT}");
    let stt = format!("http://127.0.0.1:{STT_PORT}");
    // Loading takes a few seconds; llama-server answers /health with 200 once it can take requests.
    for _ in 0..120 {
        std::thread::sleep(std::time::Duration::from_millis(500));
        if healthy(&format!("{url}/health")) {
            let stt_url = if stt_ok && healthy(&stt) { stt } else { String::new() };
            set(app, Brain { state: "ready".into(), pct: 100, url, stt_url, ..Default::default() });
            return Ok(())
        }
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
    hidden(std::process::Command::new("curl.exe").args(["-s", "-o", "NUL", "-w", "%{http_code}", "--max-time", "2", url]))
        .output().map(|o| String::from_utf8_lossy(&o.stdout).starts_with('2')).unwrap_or(false)
}

/// curl.exe (built into Windows) resumes a broken download with -C -. Progress is read from the file size.
fn download(app: &AppHandle, dir: &Path, m: &Model, before: u64) -> Result<(), String> {
    let part = dir.join(format!("{}.part", m.file));
    let size = |p: &Path| std::fs::metadata(p).map(|x| x.len()).unwrap_or(0);
    let mut child = hidden(std::process::Command::new("curl.exe").args(["-sSfL", "--retry", "5", "--retry-delay", "3", "-C", "-", "-A", "MeeAi", "-o"]).arg(&part).arg(m.url))
        .stderr(std::process::Stdio::piped()).spawn().map_err(|e| format!("Could not start the download: {e}"))?;
    loop {
        phase(app, "downloading", m.label, pct(before, size(&part)));
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? {
            if !s.success() {
                let mut err = String::new();
                if let Some(mut e) = child.stderr.take() { use std::io::Read; let _ = e.read_to_string(&mut err); }
                return Err(format!("The {} download stopped ({}). Check the internet connection; it continues from where it stopped.", m.label, err.trim()));
            }
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(700));
    }
    phase(app, "checking", m.label, pct(before, m.bytes));
    let got = hidden(std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &format!("(Get-FileHash -Algorithm SHA256 -LiteralPath '{}').Hash", part.to_string_lossy().replace('\'', "''"))]))
        .output().map_err(|e| e.to_string())?;
    if !String::from_utf8_lossy(&got.stdout).trim().eq_ignore_ascii_case(m.sha256) {
        let _ = std::fs::remove_file(&part);
        return Err(format!("The {} download did not match its checksum, so it was deleted. Try again.", m.label));
    }
    std::fs::rename(&part, dir.join(m.file)).map_err(|e| e.to_string())
}

pub fn stop(app: &AppHandle) {
    let state = app.state::<Engines>();
    engines::stop(&state, "llm");
    engines::stop(&state, "stt");
    phase(app, "off", "", 0);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn progress_covers_both_models_and_waits_for_the_check() {
        let total: u64 = MODELS.iter().map(|m| m.bytes).sum();
        assert_eq!(pct(0, 0), 0);
        assert!((49..=50).contains(&pct(0, total / 2)));
        assert_eq!(pct(MODELS[0].bytes, MODELS[1].bytes), 99);
        assert!(MODELS.iter().all(|m| m.sha256.len() == 64 && m.url.starts_with("https://huggingface.co/") && m.url.contains(m.file)));
    }
}
