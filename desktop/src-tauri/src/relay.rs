use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use reqwest::blocking::{Client, Response as UpstreamResponse};
use reqwest::header::{HeaderName, HeaderValue};
use serde::Deserialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
use url::Url;

pub const PORT: u16 = 47832;
// The loopback ports and paths a sign-in returns to: ChatGPT (Codex) on 1455 by default, and
// wrangler's Cloudflare sign-in on 8976 (`/oauth/wait?port=8976`). /oauth/wait listens there for
// one sign-in at a time and hands the address to the paired page, so nobody pastes it. Only these.
const CALLBACKS: &[(u16, &str)] = &[(1455, "/auth/callback"), (8976, "/oauth/callback")];
const CALLBACK_WAIT: Duration = Duration::from_secs(300);
// The latest wait: a new sign-in replaces one the page gave up on (it can't tell the Relay it left).
static WAIT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
// Whether the Wisp server (wisp.rs) is listening: /health offers it to a paired page only then.
static WISP_UP: AtomicBool = AtomicBool::new(false);
const MAX_REQUEST_BODY: usize = 8 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
// noveo.dev, and the old domains that now redirect to it (vøid.dev in punycode, v0id.build).
pub const ALLOWED_ORIGINS: &[&str] = &[
    "https://noveo.dev",
    "https://v0id.build",
    "https://xn--vid-0na.dev",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
];

pub struct RelayState {
    pub token: String,
    running: Arc<AtomicBool>,
    error: Mutex<Option<String>>,
    wisp: std::sync::Once,
}

impl RelayState {
    pub fn new() -> Result<Self, String> {
        let state = Self { token: load_or_create_token()?, running: Arc::new(AtomicBool::new(false)), error: Mutex::new(None), wisp: std::sync::Once::new() };
        install_native_host()?;
        Ok(state)
    }

    pub fn is_running(&self) -> bool { self.running.load(Ordering::Relaxed) }

    pub fn error(&self) -> Option<String> { self.error.lock().ok().and_then(|e| e.clone()) }

    pub fn start(&self) -> Result<(), String> {
        if self.running.swap(true, Ordering::SeqCst) { return Ok(()); }
        // A just-stopped server may take up to one recv_timeout tick to release the port.
        let mut bound = Server::http(("127.0.0.1", PORT));
        for _ in 0..10 {
            match bound {
                Ok(_) => break,
                Err(_) => {
                    std::thread::sleep(Duration::from_millis(50));
                    bound = Server::http(("127.0.0.1", PORT));
                }
            }
        }
        let server = match bound {
            Ok(server) => {
                if let Ok(mut error) = self.error.lock() { *error = None; }
                server
            }
            Err(e) => {
                self.running.store(false, Ordering::SeqCst);
                let message = format!("Port {PORT} is in use ({e})");
                if let Ok(mut error) = self.error.lock() { *error = Some(message.clone()); }
                return Err(message);
            }
        };
        // The Wisp server (wisp.rs) binds once and follows `running`. If its port is taken, the
        // HTTP relay still runs and /health doesn't offer Wisp.
        self.wisp.call_once(|| {
            if crate::wisp::spawn(self.token.clone(), ALLOWED_ORIGINS, self.running.clone()).is_ok() { WISP_UP.store(true, Ordering::SeqCst); }
        });
        let running = self.running.clone();
        let token = self.token.clone();
        std::thread::spawn(move || {
            while running.load(Ordering::Relaxed) {
                match server.recv_timeout(Duration::from_millis(300)) {
                    Ok(Some(request)) => handle(request, &token),
                    Ok(None) => continue,
                    Err(_) => continue,
                }
            }
        });
        Ok(())
    }

    pub fn stop(&self) { self.running.store(false, Ordering::SeqCst); }
}

fn load_or_create_token() -> Result<String, String> {
    // The folder keeps its first name, so an updated Relay keeps its pairing token.
    let dir = dirs::config_dir().ok_or("No application config directory")?.join("v0id");
    let path = dir.join("relay.json");
    if let Ok(text) = std::fs::read_to_string(&path) {
        if let Ok(saved) = serde_json::from_str::<HashMap<String, String>>(&text) {
            if let Some(token) = saved.get("token") {
                if token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()) { return Ok(token.clone()); }
            }
        }
    }
    let token = format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(&path, serde_json::json!({ "token": token }).to_string()).map_err(|e| e.to_string())?;
    #[cfg(unix)] {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
    }
    Ok(token)
}

fn handle(mut request: Request, token: &str) {
    let origin = header(&request, "origin");
    let allowed_origin = origin.as_deref().filter(|o| ALLOWED_ORIGINS.contains(o));
    let host_ok = header(&request, "host").is_some_and(|h| h == format!("127.0.0.1:{PORT}") || h == format!("localhost:{PORT}"));
    let path = request.url().split('?').next().unwrap_or("/").to_string();
    let method = request.method().clone();

    if !host_ok || (origin.is_some() && allowed_origin.is_none()) {
        return respond(request, 403, "forbidden", None);
    }
    if method == Method::Options {
        return respond(request, 204, "", allowed_origin);
    }
    if path == "/health" && (method == Method::Get || method == Method::Post) {
        if header(&request, "x-v0id-relay").as_deref() == Some(token) {
            // The Wisp port only to a page that has the token (src/guestWisp.ts).
            // `callbacks`: the sign-in ports /oauth/wait takes (src/relay.ts relayCallbacks).
            let callbacks: Vec<u16> = CALLBACKS.iter().map(|(port, _)| *port).collect();
            let body = if WISP_UP.load(Ordering::SeqCst) { serde_json::json!({ "ready": true, "wisp": crate::wisp::WISP_PORT, "callbacks": callbacks }) } else { serde_json::json!({ "ready": true, "callbacks": callbacks }) };
            return respond_json(request, 200, &body.to_string(), allowed_origin);
        }
        if method == Method::Get {
            return respond(request, 200, "{\"ready\":true}", allowed_origin);
        }
        return respond(request, 403, "invalid pairing token", allowed_origin);
    }
    // Pairing without pasting: the token goes only to a Noveo page, which the browser vouches for
    // with its Origin header (a page can't forge it). Anything else on this machine could already
    // reach the internet itself; every other route still checks the token.
    if path == "/pair" && method == Method::Get {
        return match may_pair(origin.as_deref()) {
            Some(o) => respond_json(request, 200, &serde_json::json!({ "token": token }).to_string(), Some(o)),
            None => respond(request, 403, "forbidden", None),
        };
    }
    if path == "/oauth/wait" && method == Method::Post {
        if header(&request, "x-v0id-relay").as_deref() != Some(token) {
            return respond(request, 403, "invalid pairing token", allowed_origin);
        }
        let Some((port, callback_path)) = callback_for(request.url()) else {
            return respond(request, 400, "unknown sign-in port", allowed_origin);
        };
        let id = WAIT_ID.fetch_add(1, Ordering::SeqCst) + 1;
        // Waits on its own thread: the relay keeps answering /fetch (the sign-in's token request) meanwhile.
        let origin = allowed_origin.map(str::to_string);
        std::thread::spawn(move || {
            let result = wait_for_callback(port, callback_path, CALLBACK_WAIT, id);
            match result {
                Ok(address) => respond_json(request, 200, &serde_json::json!({ "url": address }).to_string(), origin.as_deref()),
                Err((status, text)) => respond(request, status, &text, origin.as_deref()),
            }
        });
        return;
    }
    if path != "/fetch" || method != Method::Post {
        return respond(request, 404, "not found", allowed_origin);
    }
    if header(&request, "x-v0id-relay").as_deref() != Some(token) {
        return respond(request, 403, "invalid pairing token", allowed_origin);
    }

    let mut body = String::new();
    if request.as_reader().take((MAX_REQUEST_BODY + 1) as u64).read_to_string(&mut body).is_err() || body.len() > MAX_REQUEST_BODY {
        return respond(request, 413, "request too large", allowed_origin);
    }
    let payload = match serde_json::from_str::<FetchRequest>(&body) {
        Ok(p) => p,
        Err(_) => return respond(request, 400, "invalid request", allowed_origin),
    };
    match fetch_public(payload) {
        Ok((response, final_url)) => stream(response, final_url, request, allowed_origin),
        Err(error) => respond(request, 502, &error, allowed_origin),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FetchRequest {
    url: String,
    #[serde(default = "get")]
    method: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    #[serde(default)]
    body_base64: Option<String>,
}
fn get() -> String { "GET".into() }

fn fetch_public(payload: FetchRequest) -> Result<(UpstreamResponse, Url), String> {
    let mut url = Url::parse(&payload.url).map_err(|_| "invalid target URL".to_string())?;
    let mut method = reqwest::Method::from_bytes(payload.method.as_bytes()).map_err(|_| "invalid method".to_string())?;
    let mut body = match payload.body_base64 {
        Some(text) => BASE64.decode(text).map_err(|_| "invalid request body".to_string())?,
        None => Vec::new(),
    };
    let mut headers = payload.headers;
    remove_forbidden_headers(&mut headers);
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;

    for _ in 0..=MAX_REDIRECTS {
        validate_public_url(&url)?;
        let mut request = client.request(method.clone(), url.clone());
        for (name, value) in &headers {
            let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| "invalid request header".to_string())?;
            let value = HeaderValue::from_str(value).map_err(|_| "invalid request header".to_string())?;
            request = request.header(name, value);
        }
        if !body.is_empty() { request = request.body(body.clone()); }
        let response = request.send().map_err(|_| "target is unreachable".to_string())?;
        if !response.status().is_redirection() {
            let final_url = response.url().clone();
            return Ok((response, final_url));
        }
        let location = response.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()).ok_or("invalid redirect")?;
        let next = url.join(location).map_err(|_| "invalid redirect")?;
        let different_origin = next.origin() != url.origin();
        if different_origin { remove_sensitive_headers(&mut headers); }
        if response.status() == reqwest::StatusCode::SEE_OTHER
            || ((response.status() == reqwest::StatusCode::MOVED_PERMANENTLY || response.status() == reqwest::StatusCode::FOUND) && method == reqwest::Method::POST)
        {
            method = reqwest::Method::GET;
            body.clear();
        }
        url = next;
    }
    Err("too many redirects".into())
}

fn remove_forbidden_headers(headers: &mut HashMap<String, String>) {
    headers.retain(|name, _| !matches!(name.to_ascii_lowercase().as_str(),
        "host" | "content-length" | "connection" | "origin" | "referer" | "cookie" | "proxy-authorization" | "x-v0id-relay"));
}
fn remove_sensitive_headers(headers: &mut HashMap<String, String>) {
    headers.retain(|name, _| !matches!(name.to_ascii_lowercase().as_str(), "authorization" | "x-api-key" | "cookie" | "proxy-authorization"));
}

fn validate_public_url(url: &Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https") { return Err("only public http(s) targets".into()); }
    if !url.username().is_empty() || url.password().is_some() { return Err("target credentials are refused".into()); }
    let host = url.host_str().ok_or("target has no host")?.trim_end_matches('.').to_ascii_lowercase();
    if !host.contains('.') || host.ends_with(".local") || host.ends_with(".internal") || host.ends_with(".lan") || host.ends_with(".home.arpa") || host.ends_with(".ts.net") || host.ends_with(".onion") {
        return Err("private targets are refused".into());
    }
    if let Ok(ip) = host.parse::<IpAddr>() { return public_ip(ip).then_some(()).ok_or("private targets are refused".into()); }
    let port = url.port_or_known_default().ok_or("invalid target port")?;
    let addresses: Vec<SocketAddr> = (host.as_str(), port).to_socket_addrs().map_err(|_| "target DNS failed".to_string())?.collect();
    if addresses.is_empty() || addresses.iter().any(|a| !public_ip(a.ip())) { return Err("private targets are refused".into()); }
    Ok(())
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => !(ip.is_private() || ip.is_loopback() || ip.is_link_local() || ip.is_broadcast() || ip.is_documentation() || ip.is_unspecified() || (ip.octets()[0] == 100 && (64..=127).contains(&ip.octets()[1])) || ip.octets()[0] >= 224),
        IpAddr::V6(ip) => !(ip.is_loopback() || ip.is_unique_local() || ip.is_unicast_link_local() || ip.is_multicast() || ip.is_unspecified()),
    }
}

fn stream(response: UpstreamResponse, final_url: Url, request: Request, origin: Option<&str>) {
    let status = response.status();
    let mut headers = cors_headers(origin);
    headers.push(Header::from_bytes("x-v0id-final-url", final_url.as_str()).unwrap());
    headers.push(Header::from_bytes("access-control-expose-headers", "content-type,retry-after,x-ratelimit-limit,x-ratelimit-remaining,x-v0id-final-url").unwrap());
    for (name, value) in response.headers() {
        let lower = name.as_str().to_ascii_lowercase();
        if matches!(lower.as_str(), "content-type" | "retry-after" | "x-ratelimit-limit" | "x-ratelimit-remaining") {
            if let Ok(header) = Header::from_bytes(name.as_str(), value.as_bytes()) { headers.push(header); }
        }
    }
    let response = Response::new(StatusCode(status.as_u16()), headers, response, None, None);
    let _ = request.respond(response);
}

/** The sign-in a /oauth/wait asks for: `?port=` one of CALLBACKS, or the first (ChatGPT's) without one. */
fn callback_for(url: &str) -> Option<(u16, &'static str)> {
    let parsed = Url::parse(&format!("http://localhost{url}")).ok()?;
    let Some(asked) = parsed.query_pairs().find(|(k, _)| k == "port").map(|(_, v)| v.into_owned()) else { return Some(CALLBACKS[0]) };
    let port = asked.parse::<u16>().ok()?;
    CALLBACKS.iter().copied().find(|(p, _)| *p == port)
}

/**
 * Listens on 127.0.0.1:`port` until the sign-in's browser tab comes back to `callback_path` with a
 * code (or an error), answers it with a page that says it can be closed, and returns the full
 * address. Anything else on that port gets a 404. Gives up after `wait`.
 */
fn wait_for_callback(port: u16, callback_path: &str, wait: Duration, id: u64) -> Result<String, (u16, String)> {
    // A wait it replaces lets the port go within half a second.
    let mut server = None;
    for _ in 0..10 {
        if let Ok(s) = Server::http(("127.0.0.1", port)) { server = Some(s); break; }
        std::thread::sleep(Duration::from_millis(250));
    }
    let server = server.ok_or_else(|| (409, format!("port {port} is in use (is Codex or wrangler signing in?)")))?;
    let deadline = std::time::Instant::now() + wait;
    while let Some(left) = deadline.checked_duration_since(std::time::Instant::now()) {
        if WAIT_ID.load(Ordering::SeqCst) != id { return Err((409, "a newer sign-in started".into())); }
        let Ok(Some(request)) = server.recv_timeout(left.min(Duration::from_millis(500))) else { continue };
        let url = request.url().to_string();
        let host_ok = header(&request, "host").is_some_and(|h| h == format!("localhost:{port}") || h == format!("127.0.0.1:{port}"));
        let query = Url::parse(&format!("http://localhost{url}")).ok();
        let done = host_ok && request.method() == &Method::Get && query.as_ref().is_some_and(|u| u.path() == callback_path && u.query_pairs().any(|(k, _)| k == "code" || k == "error"));
        if !done {
            respond(request, 404, "not found", None);
            continue;
        }
        let page = "<!doctype html><meta charset=utf-8><title>Signed in</title><body style=\"font:15px system-ui;display:grid;place-content:center;height:100vh;margin:0\"><p>Signed in. You can close this tab and go back to Noveo.</p>";
        let mut headers = cors_headers(None);
        headers.push(Header::from_bytes("content-type", "text/html; charset=utf-8").unwrap());
        let _ = request.respond(Response::new(StatusCode(200), headers, std::io::Cursor::new(page.as_bytes().to_vec()), Some(page.len()), None));
        return Ok(format!("http://localhost:{port}{url}"));
    }
    Err((408, "the sign-in timed out".into()))
}

/** The origin a pairing answer may go to: one of Noveo's, never a request without one. */
fn may_pair(origin: Option<&str>) -> Option<&str> {
    origin.filter(|o| ALLOWED_ORIGINS.contains(o))
}

fn respond_json(request: Request, status: u16, text: &str, origin: Option<&str>) {
    let mut headers = cors_headers(origin);
    headers.push(Header::from_bytes("content-type", "application/json").unwrap());
    let response = Response::new(StatusCode(status), headers, std::io::Cursor::new(text.as_bytes().to_vec()), Some(text.len()), None);
    let _ = request.respond(response);
}

fn respond(request: Request, status: u16, text: &str, origin: Option<&str>) {
    let mut headers = cors_headers(origin);
    headers.push(Header::from_bytes("content-type", "text/plain; charset=utf-8").unwrap());
    let response = Response::new(StatusCode(status), headers, std::io::Cursor::new(text.as_bytes().to_vec()), Some(text.len()), None);
    let _ = request.respond(response);
}

fn cors_headers(origin: Option<&str>) -> Vec<Header> {
    let mut headers = vec![Header::from_bytes("cache-control", "no-store").unwrap()];
    if let Some(origin) = origin {
        headers.push(Header::from_bytes("access-control-allow-origin", origin).unwrap());
        headers.push(Header::from_bytes("vary", "origin").unwrap());
        headers.push(Header::from_bytes("access-control-allow-methods", "GET, POST, OPTIONS").unwrap());
        headers.push(Header::from_bytes("access-control-allow-headers", "content-type,x-v0id-relay").unwrap());
        // Chrome's Private Network Access check for a public HTTPS page reaching loopback.
        headers.push(Header::from_bytes("access-control-allow-private-network", "true").unwrap());
    }
    headers
}

fn header(request: &Request, name: &str) -> Option<String> {
    request.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name)).map(|h| h.value.as_str().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_local_and_private_targets() {
        for url in ["http://localhost:5173", "http://127.0.0.1:80", "http://10.0.0.2", "http://169.254.169.254", "http://[::1]", "https://foo.ts.net", "file:///etc/passwd"] {
            let parsed = Url::parse(url).unwrap();
            assert!(validate_public_url(&parsed).is_err(), "accepted {url}");
        }
    }

    #[test]
    fn allows_noveo_and_the_old_domains_only() {
        for origin in ["https://noveo.dev", "https://xn--vid-0na.dev", "https://v0id.build", "http://localhost:5173"] {
            assert!(ALLOWED_ORIGINS.contains(&origin), "refused {origin}");
        }
        for origin in ["https://noveo.dev.example.com", "http://noveo.dev", "https://evil.dev"] {
            assert!(!ALLOWED_ORIGINS.contains(&origin), "allowed {origin}");
        }
    }

    #[test]
    fn catches_the_callback_and_ignores_other_paths() {
        let port = 48111;
        let id = WAIT_ID.fetch_add(1, Ordering::SeqCst) + 1;
        let waiter = std::thread::spawn(move || wait_for_callback(port, "/auth/callback", Duration::from_secs(10), id));
        std::thread::sleep(Duration::from_millis(300));
        let client = Client::new();
        let other = client.get(format!("http://127.0.0.1:{port}/favicon.ico")).header("host", format!("localhost:{port}")).send().unwrap();
        assert_eq!(other.status(), 404);
        let ok = client.get(format!("http://127.0.0.1:{port}/auth/callback?code=abc&state=xyz")).header("host", format!("localhost:{port}")).send().unwrap();
        assert_eq!(ok.status(), 200);
        assert_eq!(waiter.join().unwrap().unwrap(), format!("http://localhost:{port}/auth/callback?code=abc&state=xyz"));
    }

    #[test]
    fn waits_only_on_known_sign_in_ports() {
        assert_eq!(callback_for("/oauth/wait"), Some((1455, "/auth/callback")));
        assert_eq!(callback_for("/oauth/wait?port=8976"), Some((8976, "/oauth/callback")));
        for url in ["/oauth/wait?port=22", "/oauth/wait?port=47832", "/oauth/wait?port=abc", "/oauth/wait?port="] {
            assert_eq!(callback_for(url), None, "accepted {url}");
        }
    }

    #[test]
    fn pairs_only_with_noveo_pages() {
        assert_eq!(may_pair(Some("https://noveo.dev")), Some("https://noveo.dev"));
        assert_eq!(may_pair(None), None);
        assert_eq!(may_pair(Some("https://evil.dev")), None);
        assert_eq!(may_pair(Some("null")), None);
    }

    #[test]
    fn answers_chromes_private_network_check() {
        assert!(cors_headers(Some("https://noveo.dev")).iter().any(|h| h.field.equiv("access-control-allow-private-network")));
    }

    #[test]
    fn refuses_url_credentials() {
        let url = Url::parse("https://user:pass@example.com").unwrap();
        assert!(validate_public_url(&url).is_err());
    }

    #[test]
    fn strips_browser_and_sensitive_headers() {
        let mut headers = HashMap::from([
            ("Origin".into(), "bad".into()), ("authorization".into(), "secret".into()),
            ("x-api-key".into(), "secret".into()), ("accept".into(), "application/json".into()),
        ]);
        remove_forbidden_headers(&mut headers);
        remove_sensitive_headers(&mut headers);
        assert_eq!(headers.len(), 1);
        assert!(headers.contains_key("accept"));
    }
}


// --- Native messaging ------------------------------------------------------
// Chrome's native messaging is length-prefixed JSON over stdio. It has no
// Private Network Access check, so this is the browser pairing that works on
// public HTTPS sites as well as localhost.

const EXTENSION_ID: &str = "aalfaplldleajcjhdfifcmkickpniphl";

fn install_native_host() -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        let home = dirs::home_dir().ok_or("no home directory")?;
        #[cfg(target_os = "macos")]
        let host_dirs = vec![home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts")];
        #[cfg(target_os = "linux")]
        let host_dirs = vec![
            home.join(".config/google-chrome/NativeMessagingHosts"),
            home.join(".config/chromium/NativeMessagingHosts"),
        ];
        // An AppImage runs from a temporary mount. Chrome must launch the AppImage itself,
        // otherwise this path stops working as soon as the tray app exits.
        #[cfg(target_os = "linux")]
        let path = match std::env::var_os("APPIMAGE") {
            Some(path) => std::path::PathBuf::from(path),
            None => std::env::current_exe().map_err(|e| e.to_string())?,
        };
        #[cfg(target_os = "macos")]
        let path = std::env::current_exe().map_err(|e| e.to_string())?;
        let manifest = serde_json::json!({
            "name": "dev.noveo.relay",
            "description": "Noveo's local network companion",
            "path": path,
            "type": "stdio",
            "allowed_origins": [format!("chrome-extension://{EXTENSION_ID}/")],
        });
        for dir in host_dirs {
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            std::fs::write(dir.join("dev.noveo.relay.json"), serde_json::to_string_pretty(&manifest).unwrap()).map_err(|e| e.to_string())?;
        }
    }
    #[cfg(target_os = "windows")]
    {
        let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).create_subkey(r"Software\Google\Chrome\NativeMessagingHosts\dev.noveo.relay").map_err(|e| e.to_string())?.0;
        key.set_value("path", &std::env::current_exe().map_err(|e| e.to_string())?.to_string_lossy().to_string()).map_err(|e| e.to_string())?;
        key.set_value("type", &"stdio").map_err(|e| e.to_string())?;
        key.set_value("allowed_origins", &vec![format!("chrome-extension://{EXTENSION_ID}/")]).map_err(|e| e.to_string())?;
        key.set_value("name", &"dev.noveo.relay").map_err(|e| e.to_string())?;
        key.set_value("description", &"Noveo's local network companion").map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn read_frame() -> Result<Option<serde_json::Value>, String> {
    use std::io::Read as _;
    let mut size = [0u8; 4];
    // Chrome closing the pipe (the extension disconnected) ends the host.
    match std::io::stdin().read_exact(&mut size) {
        Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
        r => r.map_err(|e| e.to_string())?,
    }
    let len = u32::from_le_bytes(size) as usize;
    if len > 1024 * 1024 { return Err("native message too large".into()); }
    let mut body = vec![0u8; len];
    std::io::stdin().read_exact(&mut body).map_err(|e| e.to_string())?;
    Ok(Some(serde_json::from_slice(&body).map_err(|_| "invalid native JSON".to_string())?))
}

fn write_frame(value: &serde_json::Value) -> Result<(), String> {
    let body = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    let len = u32::try_from(body.len()).map_err(|_| "native message too large")?;
    let mut out = std::io::stdout().lock();
    out.write_all(&len.to_le_bytes()).map_err(|e| e.to_string())?;
    out.write_all(&body).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

/** Whether the tray app's relay is on (its loopback server answers): "ready" means the person turned it on. */
fn tray_relay_on() -> bool {
    std::net::TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], PORT)), Duration::from_millis(300)).is_ok()
}

/** The native-messaging host: runs in the copy of this program Chrome starts, until Chrome closes its stdin. */
pub fn native_host() {
    loop {
        let message = match read_frame() {
            Ok(Some(m)) => m,
            Ok(None) => break,
            Err(_) => break,
        };
        let kind = message.get("type").and_then(|v| v.as_str()).unwrap_or("");
        if kind == "health" {
            let _ = write_frame(&serde_json::json!({ "ready": tray_relay_on() }));
            continue;
        }
        if kind == "abort" { continue; }
        if kind != "fetch" { continue; }
        let id = message.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if id.is_empty() { continue; }
        let request = match message.get("request").cloned() {
            Some(value) => match serde_json::from_value::<FetchRequest>(value) {
                Ok(r) => r,
                Err(_) => { let _ = write_frame(&serde_json::json!({ "id": id, "type": "error", "message": "invalid request" })); continue; },
            },
            None => { let _ = write_frame(&serde_json::json!({ "id": id, "type": "error", "message": "missing request" })); continue; },
        };
        match fetch_public(request) {
            Ok((mut response, final_url)) => {
                let status = response.status();
                let status_text = status.canonical_reason().unwrap_or("");
                let mut headers = Vec::new();
                for (name, value) in response.headers() {
                    if matches!(name.as_str(), "content-type" | "retry-after" | "x-ratelimit-limit" | "x-ratelimit-remaining") {
                        if let Ok(v) = value.to_str() { headers.push([name.as_str(), v]); }
                    }
                }
                headers.push(["x-v0id-final-url", final_url.as_str()]);
                let _ = write_frame(&serde_json::json!({ "id": id, "type": "head", "status": status.as_u16(), "statusText": status_text, "headers": headers }));
                let mut buffer = [0u8; 64 * 1024];
                loop {
                    match response.read(&mut buffer) {
                        Ok(0) => break,
                        Ok(n) => {
                            if write_frame(&serde_json::json!({ "id": id, "type": "chunk", "base64": BASE64.encode(&buffer[..n]) })).is_err() { break; }
                        }
                        Err(_) => { let _ = write_frame(&serde_json::json!({ "id": id, "type": "error", "message": "response stream failed" })); break; }
                    }
                }
                let _ = write_frame(&serde_json::json!({ "id": id, "type": "end" }));
            }
            Err(error) => { let _ = write_frame(&serde_json::json!({ "id": id, "type": "error", "message": error })); }
        }
    }
}
