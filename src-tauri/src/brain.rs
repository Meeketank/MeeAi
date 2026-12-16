//! The built-in AI and private voice, all on this PC:
//! - llama.cpp's server (official Vulkan build b13343, which also carries the CPU code) reads sentences the
//!   rules do not know, with the strongest brain the PC runs quickly (all Apache-2.0):
//!   32 GB of memory or more: Qwen3 30B-A3B Instruct 2507 (30B, only 3B at work per word, so fast on a CPU);
//!   a graphics card of 4 GB or more: Qwen3.5 9B, as much of it on the card as fits; otherwise Qwen3.5 4B.
//!   The 4B brain is always installed as the fallback. Qwen3.5 runs with its thinking mode off, for speed;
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

/// Download order: the brain every PC can run, the voice, then the big brain.
pub const MODELS: [Model; 6] = [
    Model { label: "MeeAi brain", file: "Qwen3.5-4B-Q4_K_M.gguf",
        url: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf",
        sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4", bytes: 2_740_937_888 },
    Model { label: "MeeAi voice", file: "ggml-small-q5_1.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin",
        sha256: "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb", bytes: 190_085_487 },
    Model { label: "MeeAi big brain", file: "Qwen3.5-9B-Q4_K_M.gguf",
        url: "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/Qwen3.5-9B-Q4_K_M.gguf",
        sha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8", bytes: 5_680_522_464 },
    Model { label: "MeeAi full brain", file: "Qwen3-30B-A3B-Instruct-2507-Q4_K_M.gguf",
        url: "https://huggingface.co/unsloth/Qwen3-30B-A3B-Instruct-2507-GGUF/resolve/eea7b2be5805a5f151f8847ede8e5f9a9284bf77/Qwen3-30B-A3B-Instruct-2507-Q4_K_M.gguf",
        sha256: "6c997b8af17debdfb01d890214400ccbab00db6acc0ba8da5de1cc906c4774d0", bytes: 18_556_686_752 },
    Model { label: "MeeAi eyes", file: "mmproj-F16.gguf",
        url: "https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/mmproj-F16.gguf",
        sha256: "cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864", bytes: 672_423_616 },
    Model { label: "MeeAi big eyes", file: "Qwen3.5-9B-mmproj-F16.gguf",
        url: "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/mmproj-F16.gguf",
        sha256: "f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f", bytes: 918_166_080 },
];
const SMALL: usize = 0;
const VOICE: usize = 1;
const BIG: usize = 2;
const FULL: usize = 3;
const EYES: usize = 4;
const BIG_EYES: usize = 5;
/// The vision part of a brain. The 30B brain reads text only.
pub fn eyes(which: usize) -> Option<usize> { match which { SMALL => Some(EYES), BIG => Some(BIG_EYES), _ => None } }

/// Total memory of the PC.
#[cfg(windows)]
fn ram_bytes() -> u64 {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    if unsafe { GlobalMemoryStatusEx(&mut m) }.is_ok() { m.ullTotalPhys } else { 0 }
}
#[cfg(not(windows))]
fn ram_bytes() -> u64 { 0 }

const GB: u64 = 1024 * 1024 * 1024;
/// Which brain this PC runs best. Windows reports a little under the installed memory, so 32 GB shows as about 31.
pub fn tier(ram: u64, vram: u64) -> usize {
    if ram >= 30 * GB { FULL } else if use_big(vram) { BIG } else { SMALL }
}
/// The models this PC downloads: the 3B fallback and the voice always, plus its best brain.
pub fn needed(ram: u64, vram: u64) -> Vec<usize> {
    let t = tier(ram, vram);
    let mut v = if t == SMALL { vec![SMALL, VOICE] } else { vec![SMALL, VOICE, t] };
    v.extend(eyes(t));
    v
}

/// Video memory of the largest graphics card, from what Windows records for each display adapter.
#[cfg(windows)]
fn gpu_bytes() -> u64 {
    let out = hidden(std::process::Command::new("reg").args(["query", r"HKLM\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}", "/s", "/v", "HardwareInformation.qwMemorySize"]))
        .output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    max_vram(&out)
}
#[cfg(not(windows))]
fn gpu_bytes() -> u64 { 0 }

/// Largest REG_QWORD value in `reg query` output.
pub fn max_vram(reg_output: &str) -> u64 {
    reg_output.lines().filter(|l| l.contains("REG_QWORD"))
        .filter_map(|l| l.split_whitespace().last().and_then(|v| u64::from_str_radix(v.trim_start_matches("0x"), 16).ok()))
        .max().unwrap_or(0)
}
/// The big brain needs a real graphics card to answer in a second or two; on the CPU it takes 10 s or more.
pub fn use_big(vram: u64) -> bool { vram >= 4 * GB }

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct Brain {
    /// off, downloading, checking, starting, ready, error
    pub state: String,
    /// What is being worked on now ("MeeAi brain").
    pub item: String,
    /// Over all downloads together.
    pub pct: u8,
    pub error: String,
    /// Planner address once ready.
    pub url: String,
    /// Voice address once ready (empty if the voice server could not start).
    pub stt_url: String,
    /// The loaded brain can look at a picture of the screen.
    pub vision: bool,
}

static STATE: Mutex<Option<Brain>> = Mutex::new(None);

fn set(app: &AppHandle, b: Brain) {
    *STATE.lock().unwrap() = Some(b.clone());
    let _ = app.emit("meeai://brain", b);
}
fn phase(app: &AppHandle, state: &str, item: &str, pct: u8) { set(app, Brain { state: state.into(), item: item.into(), pct, ..Default::default() }) }

pub fn status() -> Brain { STATE.lock().unwrap().clone().unwrap_or(Brain { state: "off".into(), ..Default::default() }) }

/// Percentage over the models being fetched, from bytes already on disk; 99 at most until the checksums pass.
pub fn pct(total: u64, done_before: u64, have: u64) -> u8 {
    ((done_before + have).saturating_mul(100) / total.max(1)).min(99) as u8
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
    // Models from older versions (the 1.5B brain) are replaced, so their space comes back.
    for e in std::fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let base = name.trim_end_matches(".ok").trim_end_matches(".part");
        if !MODELS.iter().any(|m| m.file == base) { let _ = std::fs::remove_file(e.path()); }
    }
    let want = needed(ram_bytes(), gpu_bytes());
    let total: u64 = want.iter().map(|&i| MODELS[i].bytes).sum();
    let mut before = 0;
    for m in want.iter().map(|&i| &MODELS[i]) {
        if !verified(&dir, m) {
            download(app, &dir, m, before, total)?;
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
    let vram = gpu_bytes();
    let t = tier(ram_bytes(), vram);
    let llama = llama.to_string_lossy().into_owned();
    // Voice is a bonus: if it cannot start, Windows speech still works.
    let stt_ok = whisper.is_file() && engines::start(&state, "stt", &whisper.to_string_lossy(), vec!["-m".into(), path(&MODELS[VOICE]), "-l".into(), "auto".into(), "-nf".into(), "-t".into(), threads.clone()], STT_PORT).is_ok();
    let url = format!("http://127.0.0.1:{LLM_PORT}");
    let stt = format!("http://127.0.0.1:{STT_PORT}");
    // The best brain first; if it will not load (too little free memory, a graphics driver problem), the 3B brain.
    let mut last = String::new();
    let mut tries = Vec::new();
    for pick in if t != SMALL && verified(&dir, &MODELS[t]) { vec![t, SMALL] } else { vec![SMALL] } {
        let see = eyes(pick).filter(|&i| verified(&dir, &MODELS[i]));
        if see.is_some() { tries.push((pick, see)) }
        // Without the eyes it needs less memory and still reads sentences.
        tries.push((pick, None));
    }
    for (pick, see) in tries {
        engines::stop(&state, "llm");
        let gpu = use_big(vram) && pick != SMALL;
        let mut args = brain_args(pick, &path(&MODELS[pick]), gpu, &threads);
        if let Some(i) = see { args.extend(["--mmproj".into(), path(&MODELS[i])]) }
        if let Err(e) = engines::start(&state, "llm", &llama, args, LLM_PORT) { last = e; continue }
        // llama-server answers /health with 200 once it can take requests; a big brain takes a while from a slow disk.
        for _ in 0..360 {
            std::thread::sleep(std::time::Duration::from_millis(500));
            if healthy(&format!("{url}/health")) {
                let stt_url = if stt_ok && healthy(&stt) { stt } else { String::new() };
                set(app, Brain { state: "ready".into(), pct: 100, item: MODELS[pick].label.into(), url, stt_url, vision: see.is_some(), ..Default::default() });
                return Ok(())
            }
            if !engines::status(&state).iter().any(|s| s.name == "llm" && s.running) { last = "The built-in AI stopped while loading. Your PC may be low on free memory.".into(); break }
            last = "The built-in AI did not finish loading in 3 minutes.".into();
        }
    }
    Err(last)
}

#[cfg(windows)]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000)
}
#[cfg(not(windows))]
fn hidden(cmd: &mut std::process::Command) -> &mut std::process::Command { cmd }

/// Server arguments. With a real graphics card the work goes to it (for the 30B brain only the shared layers,
/// its experts stay in memory); otherwise everything stays on the CPU, steadier than a small integrated GPU.
pub fn brain_args(which: usize, model: &str, gpu: bool, threads: &str) -> Vec<String> {
    let mut a: Vec<String> = ["-m", model, "-c", "4096", "--parallel", "1", "-t", threads].iter().map(|s| s.to_string()).collect();
    match (gpu, which == FULL) {
        (true, true) => a.extend(["-ngl", "99", "--cpu-moe"].map(String::from)),
        // llama.cpp places as many layers on the card as fit, leaving 512 MB for Windows and other apps.
        (true, false) => a.extend(["-ngl", "auto", "--fit", "on", "--fit-target", "512"].map(String::from)),
        (false, _) => a.extend(["-ngl", "0", "--device", "none"].map(String::from)),
    }
    // Qwen3.5 thinks before answering by default; MeeAi needs the answer at once.
    if which != FULL { a.extend(["--reasoning", "off"].map(String::from)) }
    a
}

fn healthy(url: &str) -> bool {
    hidden(std::process::Command::new("curl.exe").args(["-s", "-o", "NUL", "-w", "%{http_code}", "--max-time", "2", url]))
        .output().map(|o| String::from_utf8_lossy(&o.stdout).starts_with('2')).unwrap_or(false)
}

/// curl.exe (built into Windows) resumes a broken download with -C -. Progress is read from the file size.
fn download(app: &AppHandle, dir: &Path, m: &Model, before: u64, total: u64) -> Result<(), String> {
    let part = dir.join(format!("{}.part", m.file));
    let size = |p: &Path| std::fs::metadata(p).map(|x| x.len()).unwrap_or(0);
    let mut child = hidden(std::process::Command::new("curl.exe").args(["-sSfL", "--retry", "5", "--retry-delay", "3", "-C", "-", "-A", "MeeAi", "-o"]).arg(&part).arg(m.url))
        .stderr(std::process::Stdio::piped()).spawn().map_err(|e| format!("Could not start the download: {e}"))?;
    loop {
        phase(app, "downloading", m.label, pct(total, before, size(&part)));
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
    phase(app, "checking", m.label, pct(total, before, m.bytes));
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
    fn progress_covers_the_models_and_waits_for_the_check() {
        let total: u64 = MODELS.iter().map(|m| m.bytes).sum();
        assert_eq!(pct(total, 0, 0), 0);
        assert!((49..=50).contains(&pct(total, 0, total / 2)));
        assert_eq!(pct(total, total - 10, 10), 99);
        assert!(MODELS.iter().all(|m| m.sha256.len() == 64 && m.url.starts_with("https://huggingface.co/") && m.url.contains(m.file.trim_start_matches("Qwen3.5-9B-"))));
    }
    #[test]
    fn picks_the_big_brain_only_with_a_real_graphics_card() {
        let out = "HKEY_LOCAL_MACHINE\\...\\0000\n    HardwareInformation.qwMemorySize    REG_QWORD    0x200000000\n\nHKEY_LOCAL_MACHINE\\...\\0001\n    HardwareInformation.qwMemorySize    REG_QWORD    0x8000000\n";
        assert_eq!(max_vram(out), 8 * 1024 * 1024 * 1024);
        assert!(use_big(max_vram(out)));
        assert!(!use_big(128 * 1024 * 1024));
        assert_eq!(max_vram(""), 0);
    }
    #[test]
    fn each_pc_gets_the_strongest_brain_it_runs_fast() {
        assert_eq!(tier(16 * GB, 0), SMALL);
        assert_eq!(tier(16 * GB, 8 * GB), BIG);
        assert_eq!(tier(31 * GB, 0), FULL);
        assert_eq!(needed(8 * GB, 0), vec![SMALL, VOICE, EYES]);
        assert_eq!(needed(16 * GB, 8 * GB), vec![SMALL, VOICE, BIG, BIG_EYES]);
        assert_eq!(needed(64 * GB, 12 * GB), vec![SMALL, VOICE, FULL]);
        assert!(brain_args(FULL, "m", true, "4").contains(&"--cpu-moe".to_string()));
        assert!(brain_args(SMALL, "m", false, "4").contains(&"none".to_string()));
        assert!(brain_args(BIG, "m", true, "4").contains(&"--fit-target".to_string()));
        assert!(!brain_args(FULL, "m", false, "4").contains(&"--reasoning".to_string()));
    }
}
