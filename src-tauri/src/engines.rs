//! Optional local engines (language model and speech) run as child programs on this PC only.
//! MeeAi never downloads them for you: you point it at files you already have.

use serde::Serialize;
use std::{collections::HashMap, path::Path, process::{Child, Command}, sync::Mutex};

#[derive(Default)]
pub struct Engines(pub Mutex<HashMap<String, Child>>);

#[derive(Serialize)]
pub struct EngineStatus {
    pub name: String,
    pub running: bool,
}

const ALLOWED: [&str; 3] = ["llama-server", "whisper-server", "server"];

fn check_exe(exe: &str) -> Result<(), String> {
    let p = Path::new(exe);
    if !p.is_file() { return Err("That program file does not exist.".into()); }
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    if !ALLOWED.contains(&stem.as_str()) {
        return Err("Only llama-server and whisper-server programs can be started here.".into());
    }
    Ok(())
}

pub fn start(e: &Engines, name: &str, exe: &str, args: Vec<String>, port: u16) -> Result<(), String> {
    check_exe(exe)?;
    if !matches!(name, "llm" | "stt") { return Err("Unknown engine.".into()); }
    let mut map = e.0.lock().map_err(|_| "busy")?;
    if let Some(c) = map.get_mut(name) {
        if c.try_wait().map(|s| s.is_none()).unwrap_or(false) { return Ok(()); }
    }
    let mut cmd = Command::new(exe);
    cmd.args(&args).args(["--host", "127.0.0.1", "--port", &port.to_string()]);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
    let child = cmd.spawn().map_err(|e| format!("Could not start it: {e}"))?;
    map.insert(name.to_string(), child);
    Ok(())
}

pub fn stop(e: &Engines, name: &str) {
    if let Ok(mut m) = e.0.lock() {
        if let Some(mut c) = m.remove(name) { let _ = c.kill(); let _ = c.wait(); }
    }
}

pub fn stop_all(e: &Engines) {
    if let Ok(mut m) = e.0.lock() {
        for (_, mut c) in m.drain() { let _ = c.kill(); let _ = c.wait(); }
    }
}

pub fn status(e: &Engines) -> Vec<EngineStatus> {
    let mut m = match e.0.lock() { Ok(m) => m, Err(_) => return vec![] };
    ["llm", "stt"].iter().map(|n| EngineStatus {
        name: n.to_string(),
        running: m.get_mut(*n).map(|c| c.try_wait().map(|s| s.is_none()).unwrap_or(false)).unwrap_or(false),
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_other_programs() {
        assert!(check_exe("/bin/sh").is_err());
        assert!(check_exe("/nonexistent/llama-server").is_err());
    }
}
