//! Voice that works with no setup: the speech recognition built into Windows, in continuous mode.
//! Partial words arrive as `meeai://speech {text, final:false}` while the person talks, each finished
//! phrase as `final:true`, so steps can start before the sentence ends.
//! Order: Windows online speech (audio goes to Microsoft) when its privacy switch is on, otherwise, or when it
//! fails, the offline recognizer that ships with Windows (System.Speech, no network, no consent needed).
//! Local whisper (engines.rs) is chosen before both by the app when it is running.

use tauri::{AppHandle, Emitter};

#[cfg(windows)]
pub mod imp {
    use super::*;
    use std::sync::Mutex;
    use windows::core::HSTRING;
    use windows::Foundation::TypedEventHandler;
    use windows::Globalization::Language;
    use windows::Media::SpeechRecognition::*;

    static ACTIVE: Mutex<Option<SpeechRecognizer>> = Mutex::new(None);
    static OFFLINE: Mutex<Option<std::process::Child>> = Mutex::new(None);
    /// Each start or stop bumps this; events from an older recognizer are dropped, so stopping or
    /// restarting never shows up as "voice stopped" and starts another restart.
    static GEN: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    fn gen() -> u32 { GEN.load(std::sync::atomic::Ordering::SeqCst) }

    /// Why an online session ended, in plain words. Empty for a normal end (silence) that just restarts.
    pub fn end_reason(status: i32) -> &'static str {
        match status {
            1 | 2 => "Windows online speech does not support this language.",
            3 => "Windows online speech could not set up dictation.",
            4 => "The microphone sound is too quiet or noisy for Windows online speech.",
            6 => "Windows online speech stopped for an unknown reason.",
            9 => "Windows online speech lost its internet connection.",
            10 => "Windows online speech cannot use the microphone (check Let desktop apps access your microphone).",
            _ => "",
        }
    }

    /// Known speech HRESULTs in plain words. Windows often has no text for them ("The text associated
    /// with this error code could not be found"), so the code is always shown too.
    pub fn explain(code: u32) -> &'static str {
        match code {
            0x8004_5509 => "Online speech recognition is turned off in Windows privacy settings.",
            0x8004_503A | 0x8004_5500..=0x8004_5508 => "The speech language for this recognizer is not installed.",
            0x8007_0005 => "Windows denied access to the microphone.",
            0x8004_5510 | 0xC00D_36FA | 0xC00D_ABE0 => "No working microphone was found.",
            0x8004_5523 => "Windows speech is not supported for this language.",
            0x8007_000E => "Windows ran out of memory starting speech.",
            0x8001_0106 => "Speech was started on a thread Windows does not allow.",
            0x8001_0012 | 0x8001_0108 | 0x8007_06BA | 0x8007_06BE => "The Windows speech service stopped responding.",
            _ => "",
        }
    }

    fn err(e: windows::core::Error) -> String {
        let code = e.code().0 as u32;
        let known = explain(code);
        let msg = if known.is_empty() { e.message().to_string() } else { known.to_string() };
        format!("{} (code 0x{code:08X})", msg.trim())
    }

    fn reg(path: &str, name: &str) -> Option<String> {
        use std::os::windows::process::CommandExt;
        let o = std::process::Command::new("reg").args(["query", path, "/v", name]).creation_flags(0x0800_0000).output().ok()?;
        String::from_utf8_lossy(&o.stdout).lines().find(|l| l.trim_start().starts_with(name)).and_then(|l| l.split_whitespace().last().map(str::to_string))
    }

    /// Windows privacy switches that silently stop speech. Returns what to change and the Settings page for it.
    pub fn blocked() -> Option<(String, String)> {
        let mic = r"HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
        if reg(mic, "Value").as_deref() == Some("Deny") || reg(&format!(r"{mic}\NonPackaged"), "Value").as_deref() == Some("Deny") {
            return Some(("Windows is blocking the microphone for desktop apps. Turn on Microphone access and Let desktop apps access your microphone.".into(), "ms-settings:privacy-microphone".into()));
        }
        if reg(r"HKCU\Software\Microsoft\Speech_OneCore\Settings\OnlineSpeechPrivacy", "HasAccepted").as_deref() != Some("0x1") {
            return Some(("Turn on Online speech recognition so Windows can hear you. Or set up private local voice in Settings, Engines.".into(), "ms-settings:privacy-speech".into()));
        }
        None
    }

    /// Tries online, then offline. Errors read "message|settings page".
    pub fn start(app: AppHandle, lang: &str, offline_only: bool, allow_offline: bool) -> Result<(), String> {
        stop();
        GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let mic = r"HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
        if reg(mic, "Value").as_deref() == Some("Deny") || reg(&format!(r"{mic}\NonPackaged"), "Value").as_deref() == Some("Deny") {
            return Err("Windows is blocking the microphone for desktop apps. Turn on Microphone access and Let desktop apps access your microphone.|ms-settings:privacy-microphone".into());
        }
        let online = if offline_only { Err("switched off after it stopped.".to_string()) } else { match blocked() { Some((msg, _)) => Err(msg), None => start_online(app.clone(), lang) } };
        match online {
            Ok(()) => { let _ = app.emit("meeai://speech-engine", "online"); Ok(()) }
            Err(e1) if !allow_offline => Err(format!("{e1}|ms-settings:privacy-speech")),
            Err(e1) => match start_offline(app.clone(), lang) {
                Ok(()) => { let _ = app.emit("meeai://speech-engine", "offline"); Ok(()) }
                Err(e2) => Err(format!("Voice could not start. Windows online speech: {e1} Offline speech: {e2}|ms-settings:privacy-speech")),
            },
        }
    }

    /// The offline recognizer in Windows (SAPI via System.Speech), run as a helper process that prints
    /// one line per finished phrase. Needs no network and no privacy consent; English only.
    pub const OFFLINE_SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try {
  Add-Type -AssemblyName System.Speech
  $all = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  $ri = $all | Where-Object { $_.Culture.Name -eq $env:MEEAI_LANG } | Select-Object -First 1
  if (-not $ri) { $ri = $all | Where-Object { $_.Culture.Name -like 'en*' } | Select-Object -First 1 }
  if (-not $ri) { [Console]::WriteLine('E|No offline speech recognizer is installed (add English speech in Windows Settings, Time and language, Speech).'); exit 2 }
  $e = New-Object System.Speech.Recognition.SpeechRecognitionEngine($ri)
  $e.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  try { if ($env:MEEAI_WAV) { $e.SetInputToWaveFile($env:MEEAI_WAV) } else { $e.SetInputToDefaultAudioDevice() } }
  catch { [Console]::WriteLine('E|No microphone is available to the offline recognizer.'); exit 3 }
  [Console]::WriteLine('R|' + $ri.Culture.Name)
  while ($true) {
    try { $r = $e.Recognize([TimeSpan]::FromSeconds(20)) } catch { if ($env:MEEAI_WAV) { break } else { throw } }
    if ($r -and $r.Text -and $r.Confidence -ge 0.3) { [Console]::WriteLine('F|' + $r.Text) }
    elseif ($env:MEEAI_WAV) { break }
  }
} catch { [Console]::WriteLine('E|' + $_.Exception.Message); exit 1 }
"#;

    /// The helper process; also run by the Windows CI test with MEEAI_WAV set.
    pub fn offline_command(lang: &str) -> std::process::Command {
        use std::os::windows::process::CommandExt;
        let utf16: Vec<u8> = OFFLINE_SCRIPT.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
        let mut c = std::process::Command::new("powershell");
        c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &b64(&utf16)])
            .env("MEEAI_LANG", if lang == "auto" { "en-US" } else { lang })
            .stdout(std::process::Stdio::piped()).stdin(std::process::Stdio::null())
            .creation_flags(0x0800_0000);
        c
    }

    fn start_offline(app: AppHandle, lang: &str) -> Result<(), String> {
        use std::io::{BufRead, BufReader};
        let mut child = offline_command(lang).spawn().map_err(|e| format!("could not start the helper: {e}"))?;
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        // The first line says whether it is ready (R|culture) or why not (E|reason).
        match lines.next() {
            Some(Ok(l)) if l.starts_with("R|") => {}
            Some(Ok(l)) => { let _ = child.kill(); return Err(l.trim_start_matches("E|").to_string()) }
            _ => { let _ = child.kill(); return Err("the helper stopped without saying why".into()) }
        }
        let mine = gen();
        std::thread::spawn(move || {
            let mut error = String::new();
            for l in lines.map_while(Result::ok) {
                if gen() != mine { return }
                if let Some(t) = l.strip_prefix("F|") { let _ = app.emit("meeai://speech", serde_json::json!({ "text": t, "final": true })); }
                else if let Some(e) = l.strip_prefix("E|") { error = format!("Offline speech stopped: {e}"); }
            }
            if gen() == mine { let _ = app.emit("meeai://speech-end", serde_json::json!({ "ok": false, "engine": "offline", "error": error })); }
        });
        *OFFLINE.lock().unwrap() = Some(child);
        Ok(())
    }

    fn b64(data: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for c in data.chunks(3) {
            let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            for i in 0..4 { out.push(if i <= c.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' }); }
        }
        out
    }

    fn start_online(app: AppHandle, lang: &str) -> Result<(), String> {
        let r = match lang {
            "" | "auto" => SpeechRecognizer::new(),
            l => Language::CreateLanguage(&HSTRING::from(l)).and_then(|l| SpeechRecognizer::Create(&l)).or_else(|_| SpeechRecognizer::new()),
        }.map_err(err)?;
        // No constraints: free dictation, so any sentence is heard, not a fixed command list.
        let compiled = r.CompileConstraintsAsync().and_then(|op| op.join()).map_err(err)?;
        if compiled.Status().map_err(err)? != SpeechRecognitionResultStatus::Success {
            return Err("Windows speech is not available for this language. Add the speech pack in Windows Settings, Time and language.".into());
        }
        let a = app.clone();
        r.HypothesisGenerated(&TypedEventHandler::new(move |_, args: windows::core::Ref<SpeechRecognitionHypothesisGeneratedEventArgs>| {
            let text = args.ok()?.Hypothesis()?.Text().map(|h| String::from_utf16_lossy(&h))?;
            let _ = a.emit("meeai://speech", serde_json::json!({ "text": text, "final": false }));
            Ok(())
        })).map_err(err)?;
        let session = r.ContinuousRecognitionSession().map_err(err)?;
        let a = app.clone();
        session.ResultGenerated(&TypedEventHandler::new(move |_, args: windows::core::Ref<SpeechContinuousRecognitionResultGeneratedEventArgs>| {
            let res = args.ok()?.Result()?;
            if res.Status()? == SpeechRecognitionResultStatus::Success {
                let text = res.Text().map(|h| String::from_utf16_lossy(&h))?;
                // A fan, traffic or a TV comes back as Rejected or as one or two Low-confidence words.
                let conf = res.Confidence().map(|c| c.0).unwrap_or(0);
                if !keep(conf, &text) {
                    // Several words heard but unsure: tell the person instead of staying silent.
                    if text.split_whitespace().count() >= 2 { let _ = a.emit("meeai://speech-unsure", text); }
                    return Ok(())
                }
                if !text.trim().is_empty() { let _ = a.emit("meeai://speech", serde_json::json!({ "text": text, "final": true })); }
            }
            Ok(())
        })).map_err(err)?;
        let a = app.clone();
        let mine = gen();
        session.Completed(&TypedEventHandler::new(move |_, args: windows::core::Ref<SpeechContinuousRecognitionCompletedEventArgs>| {
            if gen() != mine { return Ok(()) }
            let status = args.ok()?.Status()?.0;
            // Long silence ends a session normally (restart); anything else carries its reason so the app can switch to offline.
            let reason = end_reason(status);
            let _ = a.emit("meeai://speech-end", serde_json::json!({ "ok": reason.is_empty(), "engine": "online", "error": if reason.is_empty() { String::new() } else { format!("{reason} (status {status})") } }));
            Ok(())
        })).map_err(err)?;
        // Keep listening through pauses; the person ends it with the hotkey.
        if let Ok(t) = r.Timeouts() { let _ = t.SetEndSilenceTimeout(windows::Foundation::TimeSpan { duration: 5_000_000 }); let _ = t.SetBabbleTimeout(windows::Foundation::TimeSpan { duration: 0 }); }
        session.SetAutoStopSilenceTimeout(windows::Foundation::TimeSpan { duration: 36_000_000_000 }).map_err(err)?;
        session.StartAsync().and_then(|op| op.join()).map_err(err)?;
        *ACTIVE.lock().unwrap() = Some(r);
        Ok(())
    }

    /// Confidence: 0 High, 1 Medium, 2 Low, 3 Rejected.
    pub fn keep(conf: i32, text: &str) -> bool {
        conf < 2 || (conf == 2 && text.split_whitespace().count() >= 2)
    }

    pub fn stop() {
        GEN.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        if let Some(mut c) = OFFLINE.lock().unwrap().take() { let _ = c.kill(); }
        if let Some(r) = ACTIVE.lock().unwrap().take() {
            if let Ok(s) = r.ContinuousRecognitionSession() { let _ = s.StopAsync().and_then(|op| op.join()); }
            let _ = r.Close();
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn start(_: AppHandle, _: &str, _: bool, _: bool) -> Result<(), String> { Err("Windows speech is only available on Windows.".into()) }
    pub fn stop() {}
}

#[tauri::command]
pub async fn speech_start(app: AppHandle, lang: String, offline: Option<bool>, allow_offline: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::start(app, &lang, offline.unwrap_or(false), allow_offline.unwrap_or(true))).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn speech_stop() { let _ = tauri::async_runtime::spawn_blocking(imp::stop).await; }
