//! Updates from this app's own GitHub releases. Each merge publishes `build-N` with MeeAi-Setup.exe;
//! this build knows its N (MEEAI_BUILD, set by the release workflow), so it can offer a newer one.
//! Only installers from this repository's release downloads are ever fetched, and the SHA-256 file
//! published beside each installer must match before it runs.

use serde::{Deserialize, Serialize};

const REPO: &str = "Meeketank/MeeAi";
const FILE: &str = "MeeAi-Setup.exe";

pub fn this_build() -> u32 { option_env!("MEEAI_BUILD").and_then(|b| b.parse().ok()).unwrap_or(0) }

#[derive(Deserialize)]
struct Asset { name: String, browser_download_url: String }
#[derive(Deserialize)]
struct Release { tag_name: String, #[serde(default)] draft: bool, #[serde(default)] assets: Vec<Asset> }

#[derive(Serialize, Debug, PartialEq)]
pub struct Update { pub current: u32, pub latest: u32, pub url: String, pub sha_url: String }

/// Newest `build-N` release that has the installer, if it is newer than this build.
pub fn newest(json: &str, current: u32) -> Option<Update> {
    let list: Vec<Release> = serde_json::from_str(json).ok()?;
    list.into_iter()
        .filter(|r| !r.draft)
        .filter_map(|r| {
            let n: u32 = r.tag_name.strip_prefix("build-")?.parse().ok()?;
            let exe = r.assets.iter().find(|a| a.name == FILE)?.browser_download_url.clone();
            let sha = r.assets.iter().find(|a| a.name == format!("{FILE}.sha256")).map(|a| a.browser_download_url.clone())?;
            Some(Update { current, latest: n, url: exe, sha_url: sha })
        })
        .max_by_key(|u| u.latest)
        .filter(|u| u.latest > current)
}

fn trusted(url: &str) -> bool { url.starts_with(&format!("https://github.com/{REPO}/releases/download/")) }

#[cfg(windows)]
fn curl(args: &[&str]) -> Result<Vec<u8>, String> {
    use std::os::windows::process::CommandExt;
    // curl.exe ships with Windows 10 and 11, so no HTTP library is bundled for one request a day.
    let o = std::process::Command::new("curl.exe").args(["-sSfL", "--max-time", "300", "-A", "MeeAi"]).args(args)
        .creation_flags(0x0800_0000).output().map_err(|e| format!("Could not reach GitHub: {e}"))?;
    if o.status.success() { Ok(o.stdout) } else { Err(format!("GitHub did not answer: {}", String::from_utf8_lossy(&o.stderr).trim())) }
}

#[cfg(windows)]
pub fn check() -> Result<Option<Update>, String> {
    let body = curl(&["-H", "Accept: application/vnd.github+json", &format!("https://api.github.com/repos/{REPO}/releases?per_page=15")])?;
    Ok(newest(&String::from_utf8_lossy(&body), this_build()))
}

#[cfg(windows)]
pub fn download(url: &str, sha_url: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    if !trusted(url) || !trusted(sha_url) { return Err("That update does not come from MeeAi's releases.".into()) }
    let path = std::env::temp_dir().join(FILE);
    let p = path.to_string_lossy().into_owned();
    curl(&["-o", &p, url])?;
    let want = String::from_utf8_lossy(&curl(&[sha_url])?).trim().to_uppercase();
    let got = std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &format!("(Get-FileHash -Algorithm SHA256 -LiteralPath '{}').Hash", p.replace('\'', "''"))])
        .creation_flags(0x0800_0000).output().map_err(|e| e.to_string())?;
    let got = String::from_utf8_lossy(&got.stdout).trim().to_uppercase();
    if got.is_empty() || !want.starts_with(&got) {
        let _ = std::fs::remove_file(&path);
        return Err("The downloaded update did not match its checksum, so it was deleted.".into());
    }
    Ok(p)
}

#[cfg(not(windows))]
pub fn check() -> Result<Option<Update>, String> { Err("Updates are only for the Windows app.".into()) }
#[cfg(not(windows))]
pub fn download(_: &str, _: &str) -> Result<String, String> { Err("Updates are only for the Windows app.".into()) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn picks_the_newest_build_with_an_installer() {
        let j = r#"[
          {"tag_name":"build-1","assets":[{"name":"MeeAi-Setup.exe","browser_download_url":"https://github.com/Meeketank/MeeAi/releases/download/build-1/MeeAi-Setup.exe"},{"name":"MeeAi-Setup.exe.sha256","browser_download_url":"https://github.com/Meeketank/MeeAi/releases/download/build-1/MeeAi-Setup.exe.sha256"}]},
          {"tag_name":"build-3","assets":[{"name":"MeeAi-Setup.exe","browser_download_url":"https://github.com/Meeketank/MeeAi/releases/download/build-3/MeeAi-Setup.exe"},{"name":"MeeAi-Setup.exe.sha256","browser_download_url":"https://github.com/Meeketank/MeeAi/releases/download/build-3/MeeAi-Setup.exe.sha256"}]},
          {"tag_name":"build-4","assets":[]},
          {"tag_name":"v9","assets":[]}
        ]"#;
        assert_eq!(newest(j, 2).unwrap().latest, 3);
        assert!(newest(j, 3).is_none());
        assert!(trusted("https://github.com/Meeketank/MeeAi/releases/download/build-3/MeeAi-Setup.exe"));
        assert!(!trusted("https://evil.example/MeeAi-Setup.exe"));
    }
}
