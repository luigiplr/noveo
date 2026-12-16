use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use reqwest::blocking::{Client, Response as UpstreamResponse};
use reqwest::header::{HeaderName, HeaderValue};
use serde::Deserialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
use url::Url;

pub const PORT: u16 = 47832;
// The loopback ports and paths a sign-in returns to: ChatGPT (Codex) on 1455 by default,
// wrangler's Cloudflare sign-in on 8976 (`/oauth/wait?port=8976`), and neonctl's or Grok CLI's
// on 47836 (both take that client's return on any 127.0.0.1 port, but only at /callback).
// /oauth/wait listens there for one sign-in at a time and hands the address to the paired page,
// so nobody pastes it. Only these.
const CALLBACKS: &[(u16, &str)] = &[
    (1455, "/auth/callback"),
    (8976, "/oauth/callback"),
    (47836, "/callback"),
];
const CALLBACK_WAIT: Duration = Duration::from_secs(300);
// The latest wait: a new sign-in replaces one the page gave up on (it can't tell the Relay it left).
static WAIT_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
// Whether the Wisp server (wisp.rs) is listening: /health offers it to a paired page only then.
static WISP_UP: AtomicBool = AtomicBool::new(false);
/// Whether the TLS ports for Safari are up (local_tls.rs).
static TLS_UP: AtomicBool = AtomicBool::new(false);
const MAX_REQUEST_BODY: usize = 8 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
// noveo.dev, and the old domains that now redirect to it (vøid.dev in punycode, v0id.build).
pub const ALLOWED_ORIGINS: &[&str] = &[
    "https://noveo.dev",
    "https://v0id.build",
    "https://xn--vid-0na.dev",
];

/// Whether a page's origin may use the Relay: Noveo's (above), or any page served from this
/// machine (localhost and its subdomains, 127.0.0.1, [::1], on any port), so every local dev
/// server works. A local page still has to be paired: each request is signed with a paired key.
pub fn origin_allowed(origin: &str) -> bool {
    if ALLOWED_ORIGINS.contains(&origin) {
        return true;
    }
    let Ok(url) = Url::parse(origin) else {
        return false;
    };
    if !matches!(url.scheme(), "http" | "https")
        || url.path() != "/"
        || url.query().is_some()
        || !url.username().is_empty()
    {
        return false;
    }
    // An origin is scheme, host and port only: anything more isn't one.
    if origin.trim_end_matches('/') != url.as_str().trim_end_matches('/') {
        return false;
    }
    match url.host() {
        Some(url::Host::Domain(d)) => d == "localhost" || d.ends_with(".localhost"),
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => false,
    }
}

pub struct RelayState {
    pub pairing: Arc<crate::pairing::Pairing>,
    pub host: Arc<crate::host::HostState>,
    pub phone: Arc<crate::phone::PhoneState>,
    /// Agents on this computer driving the open tab over MCP (agents.rs, mcp.rs): off by default.
    pub agents: Arc<crate::agents::Agents>,
    running: Arc<AtomicBool>,
    error: Mutex<Option<String>>,
    wisp: std::sync::Once,
}

impl RelayState {
    pub fn new() -> Result<Self, String> {
        let running = Arc::new(AtomicBool::new(false));
        let agents = Arc::new(crate::agents::Agents::new(running.clone())?);
        let state = Self {
            pairing: Arc::new(crate::pairing::Pairing::load()?),
            host: Arc::new(crate::host::HostState::default()),
            phone: Arc::new(crate::phone::PhoneState::new(running.clone())),
            agents,
            running,
            error: Mutex::new(None),
            wisp: std::sync::Once::new(),
        };
        install_native_host()?;
        Ok(state)
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Relaxed)
    }

    pub fn error(&self) -> Option<String> {
        self.error.lock().ok().and_then(|e| e.clone())
    }

    pub fn start(&self) -> Result<(), String> {
        if self.running.swap(true, Ordering::SeqCst) {
            return Ok(());
        }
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
                if let Ok(mut error) = self.error.lock() {
                    *error = None;
                }
                server
            }
            Err(e) => {
                self.running.store(false, Ordering::SeqCst);
                let message = format!("Port {PORT} is in use ({e})");
                if let Ok(mut error) = self.error.lock() {
                    *error = Some(message.clone());
                }
                return Err(message);
            }
        };
        // The Wisp server (wisp.rs) binds once and follows `running`. If its port is taken, the
        // HTTP relay still runs and /health doesn't offer Wisp.
        self.wisp.call_once(|| {
            if crate::wisp::spawn(self.pairing.clone(), origin_allowed, self.running.clone())
                .is_ok()
            {
                WISP_UP.store(true, Ordering::SeqCst);
            }
        });
        self.start_tls();
        // The MCP endpoint, if agents were left on (mcp.rs). It stops with the Relay.
        self.agents.serve();
        let running = self.running.clone();
        let pairing = self.pairing.clone();
        let host = self.host.clone();
        let phone = self.phone.clone();
        let agents = self.agents.clone();
        std::thread::spawn(move || {
            while running.load(Ordering::Relaxed) {
                match server.recv_timeout(Duration::from_millis(300)) {
                    Ok(Some(request)) => handle(request, &pairing, &host, &phone, &agents),
                    Ok(None) => continue,
                    Err(_) => continue,
                }
            }
        });
        Ok(())
    }

    pub fn stop(&self) {
        self.host.revoke_all();
        self.phone.disable();
        self.running.store(false, Ordering::SeqCst);
        self.agents.bridge.close();
    }

    /// The TLS ports for Safari (local_tls.rs), once this Mac has its certificate. They bind once
    /// and follow `running`, like Wisp.
    pub fn start_tls(&self) {
        if !crate::local_tls::is_set_up() {
            return;
        }
        if TLS_UP.swap(true, Ordering::SeqCst) {
            let _ = crate::local_tls::reload();
            return;
        }
        if crate::local_tls::spawn(self.running.clone()).is_err() {
            TLS_UP.store(false, Ordering::SeqCst);
        }
    }
}

fn handle(
    mut request: Request,
    pairing: &Arc<crate::pairing::Pairing>,
    host: &Arc<crate::host::HostState>,
    phone: &Arc<crate::phone::PhoneState>,
    agents: &Arc<crate::agents::Agents>,
) {
    let origin = header(&request, "origin");
    let allowed_origin = origin.as_deref().filter(|o| origin_allowed(o));
    // The plain port, or the TLS one in front of it (local_tls.rs), which passes requests on as they are.
    let host_ok = header(&request, "host").is_some_and(|h| {
        [PORT, crate::local_tls::RELAY_TLS_PORT]
            .iter()
            .any(|p| h == format!("127.0.0.1:{p}") || h == format!("localhost:{p}"))
    });
    let path = request.url().split('?').next().unwrap_or("/").to_string();
    let method = request.method().clone();

    // Only a Noveo page: its browser vouches for the Origin, which a page elsewhere can't forge.
    if !host_ok || allowed_origin.is_none() {
        return respond(request, 403, "forbidden", None);
    }
    let target = request.url().to_string();
    let auth = header(&request, crate::pairing::AUTH_HEADER);
    let signed = |body: &[u8]| {
        auth.as_deref()
            .is_some_and(|a| pairing.verify(method.as_str(), &target, a, body))
    };
    if method == Method::Options {
        return respond(request, 204, "", allowed_origin);
    }
    if path == "/health" && (method == Method::Get || method == Method::Post) {
        let client = auth
            .as_deref()
            .and_then(|a| pairing.verify_client(method.as_str(), &target, a, b""));
        if let Some(client) = client {
            // The Wisp port only to a page that has the token (src/guestWisp.ts).
            // `callbacks`: the sign-in ports /oauth/wait takes (src/relay.ts relayCallbacks).
            let callbacks: Vec<u16> = CALLBACKS.iter().map(|(port, _)| *port).collect();
            // `wispTls`: the same Wisp server over TLS, for Safari (local_tls.rs).
            let mut body = serde_json::json!({ "ready": true, "callbacks": callbacks, "host": host.status_json(&client) });
            if WISP_UP.load(Ordering::SeqCst) {
                body["wisp"] = crate::wisp::WISP_PORT.into();
            }
            if WISP_UP.load(Ordering::SeqCst) && TLS_UP.load(Ordering::SeqCst) {
                body["wispTls"] = crate::local_tls::WISP_TLS_PORT.into();
            }
            return respond_json(request, 200, &body.to_string(), allowed_origin);
        }
        if method == Method::Get {
            return respond(request, 200, "{\"ready\":true}", allowed_origin);
        }
        return respond(request, 403, "invalid signature", allowed_origin);
    }
    // Pairing without pasting: a key of its own for each Noveo page's browser (the Origin check
    // above). The key is never sent again; every other route takes only requests it signed.
    if path == "/pair" && method == Method::Get {
        return match (may_pair(origin.as_deref()), pairing.pair()) {
            (Some(o), Ok((id, key))) => respond_json(
                request,
                200,
                &serde_json::json!({ "id": id, "key": key }).to_string(),
                Some(o),
            ),
            (Some(o), Err(_)) => respond(request, 500, "couldn't save the pairing", Some(o)),
            (None, _) => respond(request, 403, "forbidden", None),
        };
    }
    // Phone pairing for Noveo's Settings (phone.rs): turns the LAN server on and reads the code, or turns it off.
    if (path == "/phone/code" || path == "/phone/stop") && method == Method::Post {
        if !signed(b"") {
            return respond(request, 403, "invalid signature", allowed_origin);
        }
        if path == "/phone/stop" {
            phone.disable();
            return respond_json(request, 200, "{}", allowed_origin);
        }
        return match phone.enable() {
            Ok(()) => respond_json(request, 200, &phone.screen().to_string(), allowed_origin),
            Err(e) => respond(request, 503, &e, allowed_origin),
        };
    }
    // The open session's join link, for the phone page (phone.rs). Only a paired Noveo page can set it.
    if path == "/phone/offer" && method == Method::Post {
        let mut body = String::new();
        if request
            .as_reader()
            .take(1024)
            .read_to_string(&mut body)
            .is_err()
        {
            return respond(request, 400, "invalid request", allowed_origin);
        }
        if !signed(body.as_bytes()) {
            return respond(request, 403, "invalid signature", allowed_origin);
        }
        let link = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v["link"].as_str().map(str::to_string))
            .unwrap_or_default();
        return if phone.set_offer(&link) {
            respond_json(request, 200, "{}", allowed_origin)
        } else {
            respond(request, 400, "not a Noveo link", allowed_origin)
        };
    }
    // Agents on this computer (agents.rs): the page turns them on, makes tokens (after the Relay's
    // own dialog) and takes their calls with a long poll. Signed like /host/*, each on its own thread.
    if path.starts_with("/agents/") {
        if method != Method::Post {
            return respond(request, 405, "POST required", allowed_origin);
        }
        let mut body = Vec::new();
        if request
            .as_reader()
            .take((MAX_REQUEST_BODY + 1) as u64)
            .read_to_end(&mut body)
            .is_err()
            || body.len() > MAX_REQUEST_BODY
        {
            return respond(request, 413, "request too large", allowed_origin);
        }
        let Some(client) = auth
            .as_deref()
            .and_then(|a| pairing.verify_client(method.as_str(), &target, a, &body))
        else {
            return respond(request, 403, "invalid signature", allowed_origin);
        };
        let origin = allowed_origin.map(str::to_string);
        let (agents, host) = (agents.clone(), host.clone());
        std::thread::spawn(move || match agents.handle(&host, &client, &path, &body) {
            Ok(value) => respond_json(request, 200, &value.to_string(), origin.as_deref()),
            Err((status, text)) => respond(request, status, &text, origin.as_deref()),
        });
        return;
    }
    if path.starts_with("/host/") {
        if method != Method::Post {
            return respond(request, 405, "POST required", allowed_origin);
        }
        let mut body = Vec::new();
        if request
            .as_reader()
            .take((MAX_REQUEST_BODY + 1) as u64)
            .read_to_end(&mut body)
            .is_err()
            || body.len() > MAX_REQUEST_BODY
        {
            return respond(request, 413, "request too large", allowed_origin);
        }
        let Some(client) = auth
            .as_deref()
            .and_then(|a| pairing.verify_client(method.as_str(), &target, a, &body))
        else {
            return respond(request, 403, "invalid signature", allowed_origin);
        };
        let origin = allowed_origin.map(str::to_string);
        let host = host.clone();
        std::thread::spawn(move || match host.handle(&client, &path, &body) {
            Ok(value) => respond_json(request, 200, &value.to_string(), origin.as_deref()),
            Err((status, text)) => respond(request, status, &text, origin.as_deref()),
        });
        return;
    }
    if path == "/oauth/wait" && method == Method::Post {
        if !signed(b"") {
            return respond(request, 403, "invalid signature", allowed_origin);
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
                Ok(address) => respond_json(
                    request,
                    200,
                    &serde_json::json!({ "url": address }).to_string(),
                    origin.as_deref(),
                ),
                Err((status, text)) => respond(request, status, &text, origin.as_deref()),
            }
        });
        return;
    }
    if path != "/fetch" || method != Method::Post {
        return respond(request, 404, "not found", allowed_origin);
    }
    // Each fetch reads, waits on the target and streams on its own thread: on the accept loop, one
    // streamed reply or deploy upload held up every /health behind it, and the page took the Relay
    // for stopped. No cap: every request the page sends is served at once.
    let origin = allowed_origin.map(str::to_string);
    let pairing = pairing.clone();
    std::thread::spawn(move || {
        let origin = origin.as_deref();
        let mut body = String::new();
        if request
            .as_reader()
            .take((MAX_REQUEST_BODY + 1) as u64)
            .read_to_string(&mut body)
            .is_err()
            || body.len() > MAX_REQUEST_BODY
        {
            return respond(request, 413, "request too large", origin);
        }
        if !auth
            .as_deref()
            .is_some_and(|a| pairing.verify(method.as_str(), &target, a, body.as_bytes()))
        {
            return respond(request, 403, "invalid signature", origin);
        }
        let payload = match serde_json::from_str::<FetchRequest>(&body) {
            Ok(p) => p,
            Err(_) => return respond(request, 400, "invalid request", origin),
        };
        match fetch_public(payload) {
            Ok((response, final_url)) => stream(response, final_url, request, origin),
            Err(error) => respond(request, 502, &error, origin),
        }
    });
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
fn get() -> String {
    "GET".into()
}

fn fetch_public(payload: FetchRequest) -> Result<(UpstreamResponse, Url), String> {
    let mut url = Url::parse(&payload.url).map_err(|_| "invalid target URL".to_string())?;
    let mut method = reqwest::Method::from_bytes(payload.method.as_bytes())
        .map_err(|_| "invalid method".to_string())?;
    let mut body = match payload.body_base64 {
        Some(text) => BASE64
            .decode(text)
            .map_err(|_| "invalid request body".to_string())?,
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
        validate_target(&url)?;
        let mut request = client.request(method.clone(), url.clone());
        for (name, value) in &headers {
            let name = HeaderName::from_bytes(name.as_bytes())
                .map_err(|_| "invalid request header".to_string())?;
            let value =
                HeaderValue::from_str(value).map_err(|_| "invalid request header".to_string())?;
            request = request.header(name, value);
        }
        if !body.is_empty() {
            request = request.body(body.clone());
        }
        let response = request.send().map_err(|e| {
            if e.is_timeout() {
                "target timed out"
            } else {
                "target is unreachable"
            }
            .to_string()
        })?;
        if !response.status().is_redirection() {
            let final_url = response.url().clone();
            return Ok((response, final_url));
        }
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or("invalid redirect")?;
        let next = url.join(location).map_err(|_| "invalid redirect")?;
        let different_origin = next.origin() != url.origin();
        if different_origin {
            remove_sensitive_headers(&mut headers);
        }
        if response.status() == reqwest::StatusCode::SEE_OTHER
            || ((response.status() == reqwest::StatusCode::MOVED_PERMANENTLY
                || response.status() == reqwest::StatusCode::FOUND)
                && method == reqwest::Method::POST)
        {
            method = reqwest::Method::GET;
            body.clear();
        }
        url = next;
    }
    Err("too many redirects".into())
}

fn remove_forbidden_headers(headers: &mut HashMap<String, String>) {
    headers.retain(|name, _| {
        !matches!(
            name.to_ascii_lowercase().as_str(),
            "host"
                | "content-length"
                | "connection"
                | "origin"
                | "referer"
                | "cookie"
                | "proxy-authorization"
                | "x-v0id-relay"
                | "x-noveo-relay"
        )
    });
}
fn remove_sensitive_headers(headers: &mut HashMap<String, String>) {
    headers.retain(|name, _| {
        !matches!(
            name.to_ascii_lowercase().as_str(),
            "authorization" | "x-api-key" | "cookie" | "proxy-authorization"
        )
    });
}

/// Like the Wisp server, /fetch reaches any host by the user's choice: the internet, their LAN
/// and tailnet, and this machine. It takes only http(s) URLs, without credentials in them.
fn validate_target(url: &Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err("only http(s) targets".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("target credentials are refused".into());
    }
    url.host_str().ok_or("target has no host")?;
    Ok(())
}

fn stream(response: UpstreamResponse, final_url: Url, request: Request, origin: Option<&str>) {
    let status = response.status();
    let mut headers = cors_headers(origin);
    headers.push(Header::from_bytes("x-v0id-final-url", final_url.as_str()).unwrap());
    headers.push(
        Header::from_bytes(
            "access-control-expose-headers",
            "content-type,retry-after,x-ratelimit-limit,x-ratelimit-remaining,x-v0id-final-url",
        )
        .unwrap(),
    );
    for (name, value) in response.headers() {
        let lower = name.as_str().to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "content-type" | "retry-after" | "x-ratelimit-limit" | "x-ratelimit-remaining"
        ) {
            if let Ok(header) = Header::from_bytes(name.as_str(), value.as_bytes()) {
                headers.push(header);
            }
        }
    }
    let response = Response::new(StatusCode(status.as_u16()), headers, response, None, None);
    let _ = request.respond(response);
}

/** The sign-in a /oauth/wait asks for: `?port=` one of CALLBACKS, or the first (ChatGPT's) without one. */
fn callback_for(url: &str) -> Option<(u16, &'static str)> {
    let parsed = Url::parse(&format!("http://localhost{url}")).ok()?;
    let Some(asked) = parsed
        .query_pairs()
        .find(|(k, _)| k == "port")
        .map(|(_, v)| v.into_owned())
    else {
        return Some(CALLBACKS[0]);
    };
    let port = asked.parse::<u16>().ok()?;
    CALLBACKS.iter().copied().find(|(p, _)| *p == port)
}

/**
 * Listens on 127.0.0.1:`port` until the sign-in's browser tab comes back to `callback_path` with a
 * code (or an error), answers it with a page that says it can be closed, and returns the full
 * address. Anything else on that port gets a 404. Gives up after `wait`.
 */
fn wait_for_callback(
    port: u16,
    callback_path: &str,
    wait: Duration,
    id: u64,
) -> Result<String, (u16, String)> {
    // A wait it replaces lets the port go within half a second.
    let mut server = None;
    for _ in 0..10 {
        if let Ok(s) = Server::http(("127.0.0.1", port)) {
            server = Some(s);
            break;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let server = server.ok_or_else(|| {
        (
            409,
            format!("port {port} is in use (is another sign-in running?)"),
        )
    })?;
    let deadline = std::time::Instant::now() + wait;
    while let Some(left) = deadline.checked_duration_since(std::time::Instant::now()) {
        if WAIT_ID.load(Ordering::SeqCst) != id {
            return Err((409, "a newer sign-in started".into()));
        }
        let Ok(Some(request)) = server.recv_timeout(left.min(Duration::from_millis(500))) else {
            continue;
        };
        let url = request.url().to_string();
        let host_ok = header(&request, "host")
            .is_some_and(|h| h == format!("localhost:{port}") || h == format!("127.0.0.1:{port}"));
        let query = Url::parse(&format!("http://localhost{url}")).ok();
        let done = host_ok
            && request.method() == &Method::Get
            && query.as_ref().is_some_and(|u| {
                u.path() == callback_path
                    && u.query_pairs().any(|(k, _)| k == "code" || k == "error")
            });
        if !done {
            respond(request, 404, "not found", None);
            continue;
        }
        let page = "<!doctype html><meta charset=utf-8><title>Signed in</title><body style=\"font:15px system-ui;display:grid;place-content:center;height:100vh;margin:0\"><p>Signed in. You can close this tab and go back to Noveo.</p>";
        let mut headers = cors_headers(None);
        headers.push(Header::from_bytes("content-type", "text/html; charset=utf-8").unwrap());
        let _ = request.respond(Response::new(
            StatusCode(200),
            headers,
            std::io::Cursor::new(page.as_bytes().to_vec()),
            Some(page.len()),
            None,
        ));
        return Ok(format!("http://localhost:{port}{url}"));
    }
    Err((408, "the sign-in timed out".into()))
}

/** The origin a pairing answer may go to: one of Noveo's, never a request without one. */
fn may_pair(origin: Option<&str>) -> Option<&str> {
    origin.filter(|o| origin_allowed(o))
}

fn respond_json(request: Request, status: u16, text: &str, origin: Option<&str>) {
    let mut headers = cors_headers(origin);
    headers.push(Header::from_bytes("content-type", "application/json").unwrap());
    let response = Response::new(
        StatusCode(status),
        headers,
        std::io::Cursor::new(text.as_bytes().to_vec()),
        Some(text.len()),
        None,
    );
    let _ = request.respond(response);
}

fn respond(request: Request, status: u16, text: &str, origin: Option<&str>) {
    let mut headers = cors_headers(origin);
    headers.push(Header::from_bytes("content-type", "text/plain; charset=utf-8").unwrap());
    let response = Response::new(
        StatusCode(status),
        headers,
        std::io::Cursor::new(text.as_bytes().to_vec()),
        Some(text.len()),
        None,
    );
    let _ = request.respond(response);
}

fn cors_headers(origin: Option<&str>) -> Vec<Header> {
    let mut headers = vec![Header::from_bytes("cache-control", "no-store").unwrap()];
    if let Some(origin) = origin {
        headers.push(Header::from_bytes("access-control-allow-origin", origin).unwrap());
        headers.push(Header::from_bytes("vary", "origin").unwrap());
        headers.push(
            Header::from_bytes("access-control-allow-methods", "GET, POST, OPTIONS").unwrap(),
        );
        headers.push(
            Header::from_bytes("access-control-allow-headers", "content-type,x-noveo-relay")
                .unwrap(),
        );
        // Chrome's Private Network Access check for a public HTTPS page reaching loopback.
        headers.push(Header::from_bytes("access-control-allow-private-network", "true").unwrap());
    }
    headers
}

fn header(request: &Request, name: &str) -> Option<String> {
    request
        .headers()
        .iter()
        .find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name))
        .map(|h| h.value.as_str().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reaches_any_http_host() {
        for url in [
            "https://example.com",
            "http://localhost:5173",
            "http://127.0.0.1:47832",
            "http://10.0.0.2",
            "http://[::1]:8080",
            "https://aperture.foo.ts.net",
            "http://100.100.1.2",
            "https://aperture",
            "http://example.onion",
        ] {
            assert!(
                validate_target(&Url::parse(url).unwrap()).is_ok(),
                "refused {url}"
            );
        }
        for url in [
            "file:///etc/passwd",
            "ftp://example.com",
            "data:text/plain,hi",
        ] {
            assert!(
                validate_target(&Url::parse(url).unwrap()).is_err(),
                "accepted {url}"
            );
        }
    }

    #[test]
    fn allows_noveo_the_old_domains_and_local_pages_only() {
        for origin in [
            "https://noveo.dev",
            "https://xn--vid-0na.dev",
            "https://v0id.build",
            "http://localhost:5173",
            "http://localhost:5199",
            "https://noveo.localhost",
            "https://lab.noveo.localhost",
            "http://127.0.0.1:3000",
            "http://[::1]:8080",
            "http://localhost",
        ] {
            assert!(origin_allowed(origin), "refused {origin}");
        }
        for origin in [
            "https://noveo.dev.example.com",
            "http://noveo.dev",
            "https://evil.dev",
            "http://localhost.evil.dev",
            "http://127.0.0.2.nip.io",
            "http://10.0.0.2",
            "file:///",
            "null",
            "chrome-extension://abc",
            "http://localhost:5173/path",
            "http://user@localhost:5173",
        ] {
            assert!(!origin_allowed(origin), "allowed {origin}");
        }
    }

    #[test]
    fn catches_the_callback_and_ignores_other_paths() {
        let port = 48111;
        let id = WAIT_ID.fetch_add(1, Ordering::SeqCst) + 1;
        let waiter = std::thread::spawn(move || {
            wait_for_callback(port, "/auth/callback", Duration::from_secs(10), id)
        });
        std::thread::sleep(Duration::from_millis(300));
        let client = Client::new();
        let other = client
            .get(format!("http://127.0.0.1:{port}/favicon.ico"))
            .header("host", format!("localhost:{port}"))
            .send()
            .unwrap();
        assert_eq!(other.status(), 404);
        let ok = client
            .get(format!(
                "http://127.0.0.1:{port}/auth/callback?code=abc&state=xyz"
            ))
            .header("host", format!("localhost:{port}"))
            .send()
            .unwrap();
        assert_eq!(ok.status(), 200);
        assert_eq!(
            waiter.join().unwrap().unwrap(),
            format!("http://localhost:{port}/auth/callback?code=abc&state=xyz")
        );
    }

    #[test]
    fn waits_only_on_known_sign_in_ports() {
        assert_eq!(callback_for("/oauth/wait"), Some((1455, "/auth/callback")));
        assert_eq!(
            callback_for("/oauth/wait?port=8976"),
            Some((8976, "/oauth/callback"))
        );
        assert_eq!(
            callback_for("/oauth/wait?port=47836"),
            Some((47836, "/callback"))
        );
        for url in [
            "/oauth/wait?port=22",
            "/oauth/wait?port=47832",
            "/oauth/wait?port=abc",
            "/oauth/wait?port=",
        ] {
            assert_eq!(callback_for(url), None, "accepted {url}");
        }
    }

    #[test]
    fn pairs_only_with_noveo_pages() {
        assert_eq!(
            may_pair(Some("https://noveo.dev")),
            Some("https://noveo.dev")
        );
        assert_eq!(may_pair(None), None);
        assert_eq!(may_pair(Some("https://evil.dev")), None);
        assert_eq!(may_pair(Some("null")), None);
    }

    #[test]
    fn answers_chromes_private_network_check() {
        assert!(
            cors_headers(Some("https://noveo.dev"))
                .iter()
                .any(|h| h.field.equiv("access-control-allow-private-network"))
        );
    }

    #[test]
    fn refuses_url_credentials() {
        let url = Url::parse("https://user:pass@example.com").unwrap();
        assert!(validate_target(&url).is_err());
    }

    #[test]
    fn strips_browser_and_sensitive_headers() {
        let mut headers = HashMap::from([
            ("Origin".into(), "bad".into()),
            ("authorization".into(), "secret".into()),
            ("x-api-key".into(), "secret".into()),
            ("accept".into(), "application/json".into()),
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

/// Noveo Network's Chrome IDs: the store's, and the one the dev `key` gives unpacked and
/// hand-installed builds (apps/extension/wxt.config.ts).
const EXTENSION_IDS: [&str; 2] = [
    "dojefoajcfihnlpnlboghmnacgohgocc",
    "aalfaplldleajcjhdfifcmkickpniphl",
];

fn allowed_origins() -> Vec<String> {
    EXTENSION_IDS
        .iter()
        .map(|id| format!("chrome-extension://{id}/"))
        .collect()
}

fn install_native_host() -> Result<(), String> {
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        let home = dirs::home_dir().ok_or("no home directory")?;
        #[cfg(target_os = "macos")]
        let host_dirs =
            vec![home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts")];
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
            "allowed_origins": allowed_origins(),
        });
        for dir in host_dirs {
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            std::fs::write(
                dir.join("dev.noveo.relay.json"),
                serde_json::to_string_pretty(&manifest).unwrap(),
            )
            .map_err(|e| e.to_string())?;
        }
    }
    #[cfg(target_os = "windows")]
    {
        let key = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .create_subkey(r"Software\Google\Chrome\NativeMessagingHosts\dev.noveo.relay")
            .map_err(|e| e.to_string())?
            .0;
        key.set_value(
            "path",
            &std::env::current_exe()
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .to_string(),
        )
        .map_err(|e| e.to_string())?;
        key.set_value("type", &"stdio").map_err(|e| e.to_string())?;
        key.set_value("allowed_origins", &allowed_origins())
            .map_err(|e| e.to_string())?;
        key.set_value("name", &"dev.noveo.relay")
            .map_err(|e| e.to_string())?;
        key.set_value("description", &"Noveo's local network companion")
            .map_err(|e| e.to_string())?;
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
    if len > 1024 * 1024 {
        return Err("native message too large".into());
    }
    let mut body = vec![0u8; len];
    std::io::stdin()
        .read_exact(&mut body)
        .map_err(|e| e.to_string())?;
    Ok(Some(
        serde_json::from_slice(&body).map_err(|_| "invalid native JSON".to_string())?,
    ))
}

fn write_frame(value: &serde_json::Value) -> Result<(), String> {
    let body = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    let len = u32::try_from(body.len()).map_err(|_| "native message too large")?;
    let mut out = std::io::stdout().lock();
    out.write_all(&len.to_le_bytes())
        .map_err(|e| e.to_string())?;
    out.write_all(&body).map_err(|e| e.to_string())?;
    out.flush().map_err(|e| e.to_string())
}

/** Whether the tray app's relay is on (its loopback server answers): "ready" means the person turned it on. */
fn tray_relay_on() -> bool {
    std::net::TcpStream::connect_timeout(
        &SocketAddr::from(([127, 0, 0, 1], PORT)),
        Duration::from_millis(300),
    )
    .is_ok()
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
        if kind == "abort" {
            continue;
        }
        if kind != "fetch" {
            continue;
        }
        let id = message
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if id.is_empty() {
            continue;
        }
        let request = match message.get("request").cloned() {
            Some(value) => match serde_json::from_value::<FetchRequest>(value) {
                Ok(r) => r,
                Err(_) => {
                    let _ = write_frame(
                        &serde_json::json!({ "id": id, "type": "error", "message": "invalid request" }),
                    );
                    continue;
                }
            },
            None => {
                let _ = write_frame(
                    &serde_json::json!({ "id": id, "type": "error", "message": "missing request" }),
                );
                continue;
            }
        };
        match fetch_public(request) {
            Ok((mut response, final_url)) => {
                let status = response.status();
                let status_text = status.canonical_reason().unwrap_or("");
                let mut headers = Vec::new();
                for (name, value) in response.headers() {
                    if matches!(
                        name.as_str(),
                        "content-type"
                            | "retry-after"
                            | "x-ratelimit-limit"
                            | "x-ratelimit-remaining"
                    ) {
                        if let Ok(v) = value.to_str() {
                            headers.push([name.as_str(), v]);
                        }
                    }
                }
                headers.push(["x-v0id-final-url", final_url.as_str()]);
                let _ = write_frame(
                    &serde_json::json!({ "id": id, "type": "head", "status": status.as_u16(), "statusText": status_text, "headers": headers }),
                );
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
            Err(error) => {
                let _ = write_frame(
                    &serde_json::json!({ "id": id, "type": "error", "message": error }),
                );
            }
        }
    }
}
