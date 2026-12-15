//! Voice that works with no setup: the speech recognition built into Windows, in continuous mode.
//! Partial words arrive as `meeai://speech {text, final:false}` while the person talks, each finished
//! phrase as `final:true`, so steps can start before the sentence ends.
//! Windows sends the audio to Microsoft for this; local whisper (engines.rs) is the private option.

use tauri::{AppHandle, Emitter};

#[cfg(windows)]
mod imp {
    use super::*;
    use std::sync::Mutex;
    use windows::core::HSTRING;
    use windows::Foundation::TypedEventHandler;
    use windows::Globalization::Language;
    use windows::Media::SpeechRecognition::*;

    static ACTIVE: Mutex<Option<SpeechRecognizer>> = Mutex::new(None);

    fn err(e: windows::core::Error) -> String {
        // 0x80045509: the "online speech recognition" privacy switch is off.
        if e.code().0 as u32 == 0x8004_5509 {
            "Turn on Online speech recognition in Windows Settings, Privacy and security, Speech. Or set up local voice in Engines.".into()
        } else {
            format!("Windows speech could not start: {}", e.message())
        }
    }

    pub fn start(app: AppHandle, lang: &str) -> Result<(), String> {
        stop();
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
                if !text.trim().is_empty() { let _ = a.emit("meeai://speech", serde_json::json!({ "text": text, "final": true })); }
            }
            Ok(())
        })).map_err(err)?;
        let a = app.clone();
        session.Completed(&TypedEventHandler::new(move |_, args: windows::core::Ref<SpeechContinuousRecognitionCompletedEventArgs>| {
            let status = args.ok()?.Status()?;
            // Long silence or a dropped connection ends the session; tell the app so the glow stops.
            let _ = a.emit("meeai://speech-end", serde_json::json!({ "ok": status == SpeechRecognitionResultStatus::Success }));
            Ok(())
        })).map_err(err)?;
        // Keep listening through pauses; the person ends it with the hotkey.
        if let Ok(t) = r.Timeouts() { let _ = t.SetEndSilenceTimeout(windows::Foundation::TimeSpan { duration: 8_000_000 }); let _ = t.SetBabbleTimeout(windows::Foundation::TimeSpan { duration: 0 }); }
        session.SetAutoStopSilenceTimeout(windows::Foundation::TimeSpan { duration: 36_000_000_000 }).map_err(err)?;
        session.StartAsync().and_then(|op| op.join()).map_err(err)?;
        *ACTIVE.lock().unwrap() = Some(r);
        Ok(())
    }

    pub fn stop() {
        if let Some(r) = ACTIVE.lock().unwrap().take() {
            if let Ok(s) = r.ContinuousRecognitionSession() { let _ = s.StopAsync().and_then(|op| op.join()); }
            let _ = r.Close();
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn start(_: AppHandle, _: &str) -> Result<(), String> { Err("Windows speech is only available on Windows.".into()) }
    pub fn stop() {}
}

#[tauri::command]
pub async fn speech_start(app: AppHandle, lang: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || imp::start(app, &lang)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn speech_stop() { let _ = tauri::async_runtime::spawn_blocking(imp::stop).await; }
