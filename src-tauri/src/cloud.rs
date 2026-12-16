//! Optional cloud models. Off unless the person picks one and saves their own key.
//! The key lives in Windows Credential Manager and reaches curl on stdin, never in the process list.

/// The only addresses a key is ever sent to.
pub fn endpoint(provider: &str) -> Result<&'static str, String> {
    Ok(match provider {
        "openai" => "https://api.openai.com/v1/chat/completions",
        "anthropic" => "https://api.anthropic.com/v1/chat/completions",
        "gemini" => "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "openrouter" => "https://openrouter.ai/api/v1/chat/completions",
        _ => return Err("Unknown AI provider.".into()),
    })
}

/// Nothing that could end the quoted line in curl's config.
pub fn safe_key(key: &str) -> Result<&str, String> {
    let k = key.trim();
    let ok = !k.is_empty() && k.len() <= 512 && k.chars().all(|c| c.is_ascii_graphic() && c != '"' && c != '\\');
    if ok { Ok(k) } else { Err("That does not look like an API key.".into()) }
}

#[cfg(windows)]
mod vault {
    use windows::core::{HSTRING, PWSTR};
    use windows::Win32::Security::Credentials::*;
    fn name(provider: &str) -> HSTRING { HSTRING::from(format!("MeeAi/{provider}")) }

    pub fn save(provider: &str, key: &str) -> Result<(), String> {
        let mut target: Vec<u16> = format!("MeeAi/{provider}\0").encode_utf16().collect();
        let mut blob = key.as_bytes().to_vec();
        let c = CREDENTIALW {
            Type: CRED_TYPE_GENERIC, TargetName: PWSTR(target.as_mut_ptr()), CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(), Persist: CRED_PERSIST_LOCAL_MACHINE, ..Default::default()
        };
        unsafe { CredWriteW(&c, 0) }.map_err(|e| format!("Windows could not save the key: {e}"))
    }

    pub fn load(provider: &str) -> Result<String, String> {
        let mut p: *mut CREDENTIALW = std::ptr::null_mut();
        unsafe {
            CredReadW(&name(provider), CRED_TYPE_GENERIC, None, &mut p).map_err(|_| "No API key saved for this provider. Add it in Settings.".to_string())?;
            let key = String::from_utf8_lossy(std::slice::from_raw_parts((*p).CredentialBlob, (*p).CredentialBlobSize as usize)).into_owned();
            CredFree(p as *const _);
            Ok(key)
        }
    }
}
#[cfg(not(windows))]
mod vault {
    const NO: &str = "Cloud keys are only stored on Windows.";
    pub fn save(_: &str, _: &str) -> Result<(), String> { Err(NO.into()) }
    pub fn load(_: &str) -> Result<String, String> { Err(NO.into()) }
}

pub fn set_key(provider: &str, key: &str) -> Result<(), String> {
    endpoint(provider)?;
    vault::save(provider, safe_key(key)?)
}

/// Sends one chat request and returns the provider's answer.
pub fn chat(provider: &str, body: &str) -> Result<String, String> {
    use std::io::Write;
    use std::process::{Command, Stdio};
    let url = endpoint(provider)?;
    let key = vault::load(provider)?;
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let file = std::env::temp_dir().join(format!("meeai-{}-{}.json", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    std::fs::write(&file, body).map_err(|e| e.to_string())?;
    let mut cmd = Command::new("curl.exe");
    cmd.args(["-sS", "--fail-with-body", "--max-time", "80", "-K", "-", "-H", "content-type: application/json", "--data-binary"])
        .arg(format!("@{}", file.display())).arg(url)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let out = cmd.spawn().and_then(|mut child| {
        if let Some(mut i) = child.stdin.take() { writeln!(i, "header = \"Authorization: Bearer {key}\"")?; }
        child.wait_with_output()
    });
    // The request can hold a picture of the screen: never leave it on disk.
    let _ = std::fs::remove_file(&file);
    let out = out.map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    if out.status.success() { Ok(text) } else {
        Err(format!("The AI provider refused the request: {} {}", String::from_utf8_lossy(&out.stderr).trim(), text.chars().take(300).collect::<String>()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keys_only_go_to_known_https_addresses() {
        for p in ["openai", "anthropic", "gemini", "openrouter"] { assert!(endpoint(p).unwrap().starts_with("https://")); }
        assert!(endpoint("evil").is_err());
        assert!(safe_key("sk-abc_123").is_ok());
        assert!(safe_key("a\"\nurl = x").is_err());
        assert!(safe_key("").is_err());
    }
}
