//! A small MCP server so other agents (Claude Code, Codex, Cursor) can ask MeeAi to do things.
//! Off by default. 127.0.0.1 only, needs the token from Settings, and refuses web pages (Origin header).
//! Tasks go to the same supervised session as the person's own commands.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

pub const PORT: u16 = 39283;
static TOKEN: Mutex<Option<String>> = Mutex::new(None);
static WAITING: Mutex<Option<HashMap<u64, Sender<(bool, String)>>>> = Mutex::new(None);

fn tool(name: &str, description: &str, props: Value, required: &[&str]) -> Value {
    json!({ "name": name, "description": description, "inputSchema": { "type": "object", "properties": props, "required": required } })
}

/// Answers one request. `call` runs a tool in the app and returns (worked, text).
pub fn handle(headers: &[(String, String)], body: &str, token: Option<&str>, call: impl Fn(&str, &str) -> (bool, String)) -> (u16, String) {
    let header = |n: &str| headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(n)).map(|(_, v)| v.as_str());
    let Some(token) = token else { return (404, String::new()) };
    let local = header("host").is_some_and(|h| h.starts_with("127.0.0.1:") || h.starts_with("localhost:"));
    if header("origin").is_some() || !local { return (403, String::new()) }
    if header("authorization") != Some(format!("Bearer {token}").as_str()) { return (401, String::new()) }
    let Ok(req) = serde_json::from_str::<Value>(body) else { return (400, String::new()) };
    // Notifications have no id and get no answer.
    let Some(id) = req.get("id").cloned() else { return (202, String::new()) };
    let result = match req["method"].as_str().unwrap_or("") {
        "initialize" => json!({ "protocolVersion": "2025-03-26", "capabilities": { "tools": {} }, "serverInfo": { "name": "meeai", "version": env!("CARGO_PKG_VERSION") } }),
        "ping" => json!({}),
        "tools/list" => json!({ "tools": [
            tool("run_task", "Ask MeeAi to do something on this Windows PC. The person is asked to allow it first.", json!({ "instruction": { "type": "string" } }), &["instruction"]),
            tool("read_screen", "The visible text of the window in front, with secrets removed.", json!({}), &[]),
            tool("stop", "Stop whatever MeeAi is doing.", json!({}), &[]),
        ] }),
        "tools/call" => {
            let name = req["params"]["name"].as_str().unwrap_or("");
            let arg = req["params"]["arguments"]["instruction"].as_str().unwrap_or("");
            let (ok, text) = if matches!(name, "run_task" | "read_screen" | "stop") && arg.len() <= 2000 { call(name, arg) } else { (false, "Unknown tool or instruction too long.".into()) };
            json!({ "content": [{ "type": "text", "text": text }], "isError": !ok })
        }
        _ => return (200, json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "Unknown method" } }).to_string()),
    };
    (200, json!({ "jsonrpc": "2.0", "id": id, "result": result }).to_string())
}

fn ask_app(app: &AppHandle, tool: &str, arg: &str) -> (bool, String) {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = channel();
    WAITING.lock().unwrap().get_or_insert_default().insert(id, tx);
    let _ = app.emit_to("main", "meeai://mcp", json!({ "id": id, "tool": tool, "arg": arg }));
    let r = rx.recv_timeout(Duration::from_secs(180)).unwrap_or((false, "MeeAi did not finish in 3 minutes.".into()));
    if let Some(w) = WAITING.lock().unwrap().as_mut() { w.remove(&id); }
    r
}

pub fn reply(id: u64, ok: bool, text: String) {
    if let Some(tx) = WAITING.lock().unwrap().as_mut().and_then(|w| w.remove(&id)) { let _ = tx.send((ok, text)); }
}

fn serve(app: AppHandle, stream: TcpStream) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    // Caps the whole request, so a stray program cannot fill memory.
    let mut r = BufReader::new(stream.try_clone()?.take(80 * 1024));
    let mut first = String::new();
    r.read_line(&mut first)?;
    let mut headers = Vec::new();
    loop {
        let mut line = String::new();
        if r.read_line(&mut line)? == 0 || line.trim().is_empty() { break }
        if let Some((k, v)) = line.split_once(':') { headers.push((k.trim().to_string(), v.trim().to_string())) }
    }
    let len: usize = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.parse().ok()).unwrap_or(0);
    let mut body = vec![0; len.min(64 * 1024)];
    r.read_exact(&mut body)?;
    let token = TOKEN.lock().unwrap().clone();
    let (status, out) = if first.starts_with("POST /mcp ") {
        handle(&headers, &String::from_utf8_lossy(&body), token.as_deref(), |t, a| ask_app(&app, t, a))
    } else { (405, String::new()) };
    let mut s = stream;
    write!(s, "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{out}", out.len())
}

/// Turns the server on with this token, or off with None.
pub fn set(app: AppHandle, token: Option<String>) -> Result<(), String> {
    if token.as_ref().is_some_and(|t| t.len() < 32) { return Err("The token is too short.".into()) }
    static STARTED: Mutex<bool> = Mutex::new(false);
    let mut started = STARTED.lock().unwrap();
    if token.is_some() && !*started {
        let l = TcpListener::bind(("127.0.0.1", PORT)).map_err(|e| format!("Port {PORT} is busy: {e}"))?;
        std::thread::spawn(move || for s in l.incoming().flatten() {
            let app = app.clone();
            std::thread::spawn(move || { let _ = serve(app, s); });
        });
        *started = true;
    }
    *TOKEN.lock().unwrap() = token;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn h(extra: &[(&str, &str)]) -> Vec<(String, String)> {
        [("Host", "127.0.0.1:39283")].iter().chain(extra).map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }
    #[test]
    fn refuses_web_pages_and_wrong_tokens() {
        let call = |_: &str, _: &str| -> (bool, String) { panic!("must not run") };
        let body = r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"stop"}}"#;
        assert_eq!(handle(&h(&[]), body, None, call).0, 404);
        assert_eq!(handle(&h(&[]), body, Some("t"), call).0, 401);
        assert_eq!(handle(&h(&[("Authorization", "Bearer t"), ("Origin", "https://x.y")]), body, Some("t"), call).0, 403);
        assert_eq!(handle(&[("Host".into(), "evil.example".into())], body, Some("t"), call).0, 403);
    }
    #[test]
    fn lists_and_runs_tools() {
        let auth = h(&[("Authorization", "Bearer t")]);
        let run = |t: &str, a: &str| (true, format!("{t}:{a}"));
        let (s, b) = handle(&auth, r#"{"id":1,"method":"tools/list"}"#, Some("t"), run);
        assert!(s == 200 && b.contains("run_task"));
        let (_, b) = handle(&auth, r#"{"id":2,"method":"tools/call","params":{"name":"run_task","arguments":{"instruction":"open notepad"}}}"#, Some("t"), run);
        assert!(b.contains("run_task:open notepad"));
        assert_eq!(handle(&auth, r#"{"method":"notifications/initialized"}"#, Some("t"), run).0, 202);
    }
}
