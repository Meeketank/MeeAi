//! Finds every app the person can start: everything in the Start menu (desktop and Store apps,
//! via Get-StartApps) plus shortcuts and programs on the desktop. Only targets found here can be
//! launched through `launch`, so a sentence can never make MeeAi run an arbitrary path.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct AppEntry {
    pub name: String,
    /// A shortcut or program path, or `shell:AppsFolder\<AppID>`.
    pub target: String,
    /// "start" or "desktop".
    pub from: String,
}

static CACHE: Mutex<Vec<AppEntry>> = Mutex::new(Vec::new());

const LAUNCHABLE: [&str; 4] = ["lnk", "url", "exe", "appref-ms"];

/// Shortcuts and programs in a folder (and its subfolders, two levels down for the Start menu).
pub fn scan(dir: &Path, depth: u8, from: &str, out: &mut Vec<AppEntry>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() {
            if depth > 0 { scan(&p, depth - 1, from, out) }
            continue;
        }
        let ext = p.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
        if !LAUNCHABLE.contains(&ext.as_str()) { continue }
        let name = p.file_stem().and_then(|x| x.to_str()).unwrap_or("").to_string();
        let low = name.to_lowercase();
        // Uninstallers and help links are never what someone means by "open X".
        if name.is_empty() || low.starts_with("uninstall") || low.contains("readme") { continue }
        out.push(AppEntry { name, target: p.to_string_lossy().into_owned(), from: from.into() });
    }
}

fn desktop_dirs() -> Vec<PathBuf> {
    let mut v = vec![];
    if let Ok(h) = std::env::var("USERPROFILE") { v.push(PathBuf::from(&h).join("Desktop")); v.push(PathBuf::from(&h).join("OneDrive").join("Desktop")) }
    if let Ok(p) = std::env::var("PUBLIC") { v.push(PathBuf::from(p).join("Desktop")) }
    v
}

fn start_dirs() -> Vec<PathBuf> {
    let mut v = vec![];
    if let Ok(a) = std::env::var("APPDATA") { v.push(PathBuf::from(a).join(r"Microsoft\Windows\Start Menu\Programs")) }
    if let Ok(p) = std::env::var("ProgramData") { v.push(PathBuf::from(p).join(r"Microsoft\Windows\Start Menu\Programs")) }
    v
}

#[derive(serde::Deserialize)]
struct StartApp { #[serde(rename = "Name")] name: String, #[serde(rename = "AppID")] app_id: String }

/// Parses `Get-StartApps | ConvertTo-Json` (an object when there is one app, an array otherwise).
pub fn parse_start_apps(json: &str) -> Vec<AppEntry> {
    let list: Vec<StartApp> = serde_json::from_str::<Vec<StartApp>>(json)
        .or_else(|_| serde_json::from_str::<StartApp>(json).map(|a| vec![a]))
        .unwrap_or_default();
    list.into_iter()
        .filter(|a| !a.name.trim().is_empty() && !a.app_id.trim().is_empty() && !a.name.to_lowercase().starts_with("uninstall"))
        .map(|a| AppEntry { name: a.name, target: format!(r"shell:AppsFolder\{}", a.app_id), from: "start".into() })
        .collect()
}

#[cfg(windows)]
fn start_apps() -> Vec<AppEntry> {
    use std::os::windows::process::CommandExt;
    let out = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"])
        .creation_flags(0x0800_0000)
        .output();
    match out { Ok(o) => parse_start_apps(&String::from_utf8_lossy(&o.stdout)), Err(_) => vec![] }
}
#[cfg(not(windows))]
fn start_apps() -> Vec<AppEntry> { vec![] }

/// Desktop items first (what the person sees), then the Start menu. Same name keeps the first.
pub fn list(refresh: bool) -> Vec<AppEntry> {
    let mut c = CACHE.lock().unwrap();
    if !c.is_empty() && !refresh { return c.clone() }
    let mut all = vec![];
    for d in desktop_dirs() { scan(&d, 0, "desktop", &mut all) }
    all.extend(start_apps());
    for d in start_dirs() { scan(&d, 2, "start", &mut all) }
    let mut seen = std::collections::HashSet::new();
    all.retain(|a| seen.insert(a.name.to_lowercase()));
    *c = all;
    c.clone()
}

/// Starts an app found by `list`. Uses explorer, not a shell, so nothing in the target is interpreted.
pub fn launch(target: &str) -> Result<(), String> {
    if !list(false).iter().any(|a| a.target == target) {
        return Err("That app is not in the Start menu or on the desktop.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer").arg(target).creation_flags(0x0800_0000).spawn().map(|_| ()).map_err(|e| format!("Could not start it: {e}"))
    }
    #[cfg(not(windows))]
    { Err("Starting apps is only available on Windows.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_apps_json() {
        let many = parse_start_apps(r#"[{"Name":"Spotify","AppID":"SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify"},{"Name":"Uninstall Foo","AppID":"x"},{"Name":"","AppID":"y"}]"#);
        assert_eq!(many, vec![AppEntry { name: "Spotify".into(), target: r"shell:AppsFolder\SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify".into(), from: "start".into() }]);
        assert_eq!(parse_start_apps(r#"{"Name":"VLC media player","AppID":"VideoLAN.VLC"}"#).len(), 1);
        assert!(parse_start_apps("").is_empty());
    }

    #[test]
    fn scans_shortcuts_only() {
        let d = std::env::temp_dir().join(format!("meeai-scan-{}", std::process::id()));
        std::fs::create_dir_all(d.join("sub")).unwrap();
        for f in ["Zoom.lnk", "notes.txt", "Uninstall Zoom.lnk", "sub/Game.url"] { std::fs::write(d.join(f), "").unwrap() }
        let mut out = vec![];
        scan(&d, 1, "desktop", &mut out);
        let mut names: Vec<_> = out.iter().map(|a| a.name.clone()).collect();
        names.sort();
        assert_eq!(names, vec!["Game", "Zoom"]);
        std::fs::remove_dir_all(&d).unwrap();
    }
}
