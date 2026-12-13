use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use reqwest::blocking::{Client, Response as UpstreamResponse};
use reqwest::header::{HeaderName, HeaderValue};
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::net::{IpAddr, SocketAddr, ToSocketAddrs};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
use url::Url;

pub const PORT: u16 = 47832;
const MAX_REQUEST_BODY: usize = 8 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
// noveo.dev, and the old domains that now redirect to it (vøid.dev in punycode, v0id.build).
const ALLOWED_ORIGINS: &[&str] = &[
    "https://noveo.dev",
    "https://v0id.build",
    "https://xn--vid-0na.dev",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
];

pub struct RelayState {
    pub token: String,
    running: Arc<AtomicBool>,
}

impl RelayState {
    pub fn new() -> Result<Self, String> {
        Ok(Self { token: load_or_create_token()?, running: Arc::new(AtomicBool::new(false)) })
    }

    pub fn is_running(&self) -> bool { self.running.load(Ordering::Relaxed) }

    pub fn start(&self) -> Result<(), String> {
        if self.running.swap(true, Ordering::SeqCst) { return Ok(()); }
        let server = Server::http(("127.0.0.1", PORT)).map_err(|e| e.to_string())?;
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
        if method == Method::Get || header(&request, "x-v0id-relay").as_deref() == Some(token) {
            return respond(request, 200, "{\"ready\":true}", allowed_origin);
        }
        return respond(request, 403, "invalid pairing token", allowed_origin);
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
