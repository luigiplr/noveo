// The MCP endpoint for agents on this computer: http://127.0.0.1:47837/mcp, streamable HTTP,
// served by rmcp (the official Rust SDK) on hyper. It listens only while Settings → Computer →
// Agents is on and the Relay is running, binds loopback only, and lets a request through only
// with this machine's Host, no foreign browser Origin, and a token from src/agents.rs.
//
// Its six tools do nothing here: each call goes to the open Noveo tab over the bridge
// (src/agents.rs), which runs it with the page's own functions and answers. Progress the tab
// sends comes back as MCP progress notifications when the agent asked for them.
use crate::agents::{Access, Bridge, Caller, MCP_PORT};
use bytes::Bytes;
use http_body_util::{BodyExt, Full, combinators::BoxBody};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation, ListToolsResult,
    PaginatedRequestParams, ProgressNotificationParam, ServerCapabilities, ServerConfig, Tool, ToolAnnotations,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::local::LocalSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde_json::{Value, json};
use std::convert::Infallible;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Whether the serving thread is up (it ends when agents go off or the Relay stops).
static SERVING: AtomicBool = AtomicBool::new(false);
/// Whether it holds the port right now: false when another program has it.
static LISTENING: AtomicBool = AtomicBool::new(false);

pub fn listening() -> bool { LISTENING.load(Ordering::SeqCst) }

type Body = BoxBody<Bytes, Infallible>;

/// Starts the endpoint if it isn't up. It stops by itself once `access` is off or `running` is.
pub fn start(access: Arc<Access>, bridge: Arc<Bridge>, running: Arc<AtomicBool>) {
    if SERVING.swap(true, Ordering::SeqCst) { return; }
    let on = { let (access, running) = (access.clone(), running.clone()); move || access.enabled() && running.load(Ordering::Relaxed) };
    let spawned = std::thread::Builder::new().name("mcp".into()).spawn(move || loop {
        if on() { serve(&access, &bridge, &on); }
        LISTENING.store(false, Ordering::SeqCst);
        bridge.close();
        SERVING.store(false, Ordering::SeqCst);
        // Turned on again while this was winding down: carry on rather than leave it off.
        if !(on() && !SERVING.swap(true, Ordering::SeqCst)) { break; }
    });
    if spawned.is_err() { SERVING.store(false, Ordering::SeqCst); }
}

fn serve(access: &Arc<Access>, bridge: &Arc<Bridge>, on: &impl Fn() -> bool) {
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread().enable_all().build() else { return };
    runtime.block_on(async {
        // A port just let go may take a moment to come back.
        let mut listener = None;
        for _ in 0..20 {
            if !on() { return; }
            if let Ok(l) = tokio::net::TcpListener::bind(("127.0.0.1", MCP_PORT)).await { listener = Some(l); break; }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        let Some(listener) = listener else { eprintln!("[relay] port {MCP_PORT} is in use; agents can't connect"); return };
        LISTENING.store(true, Ordering::SeqCst);
        let mut config = StreamableHttpServerConfig::default();
        let stop = config.cancellation_token.clone();
        config.max_request_body_bytes = 1024 * 1024;
        let service = StreamableHttpService::new({ let bridge = bridge.clone(); move || Ok(Noveo { bridge: bridge.clone() }) }, Arc::new(LocalSessionManager::default()), config);
        while on() {
            let Ok(accepted) = tokio::time::timeout(Duration::from_millis(500), listener.accept()).await else { continue };
            let Ok((stream, _)) = accepted else { continue };
            let (access, service) = (access.clone(), service.clone());
            tokio::spawn(async move {
                let handle = hyper::service::service_fn(move |req| {
                    let (access, service) = (access.clone(), service.clone());
                    async move { Ok::<_, Infallible>(gate(req, &access, service).await) }
                });
                let _ = hyper::server::conn::http1::Builder::new().serve_connection(hyper_util::rt::TokioIo::new(stream), handle).await;
            });
        }
        stop.cancel();
    });
}

fn plain(status: u16, text: &str) -> http::Response<Body> {
    let mut response = http::Response::new(Full::new(Bytes::from(text.to_string())).boxed());
    *response.status_mut() = http::StatusCode::from_u16(status).unwrap_or(http::StatusCode::FORBIDDEN);
    response.headers_mut().insert(http::header::CONTENT_TYPE, http::HeaderValue::from_static("text/plain; charset=utf-8"));
    response.headers_mut().insert(http::header::CACHE_CONTROL, http::HeaderValue::from_static("no-store"));
    if status == 401 { response.headers_mut().insert(http::header::WWW_AUTHENTICATE, http::HeaderValue::from_static("Bearer realm=\"noveo\"")); }
    response
}

/// Who may reach the MCP service: the caller its token names, or a status and why not. The token
/// is checked last, so a request from the wrong Host or a web page never counts as a use.
fn admit(path: &str, host: Option<&str>, origin: Option<&str>, token: impl FnOnce() -> Option<Caller>) -> Result<Caller, (u16, &'static str)> {
    if !crate::agents::host_allowed(host) { return Err((403, "Use http://127.0.0.1:47837/mcp.")); }
    if !crate::agents::origin_allowed(origin) { return Err((403, "Web pages can't use this endpoint.")); }
    if path != "/mcp" { return Err((404, "Not found. The endpoint is /mcp.")); }
    token().ok_or((401, "Pass a token from Noveo's Settings → Computer → Agents as Authorization: Bearer <token>."))
}

async fn gate(mut req: http::Request<hyper::body::Incoming>, access: &Access, mut service: StreamableHttpService<Noveo, LocalSessionManager>) -> http::Response<Body> {
    let header = |name: http::header::HeaderName| req.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
    let (host, origin, auth) = (header(http::header::HOST), header(http::header::ORIGIN), header(http::header::AUTHORIZATION));
    let caller = match admit(req.uri().path(), host.as_deref(), origin.as_deref(), || access.verify(auth.as_deref())) {
        Ok(caller) => caller,
        Err((status, why)) => return plain(status, why),
    };
    req.extensions_mut().insert(caller);
    match tower_service::Service::call(&mut service, req).await { Ok(response) => response, Err(never) => match never {} }
}

// --- The tools ----------------------------------------------------------------------------------

/// How long each tool may take in the tab. A build is a whole agent turn; publish waits on the person.
fn limit(tool: &str) -> Duration {
    match tool {
        "build" => Duration::from_secs(30 * 60),
        "publish" => Duration::from_secs(20 * 60),
        "open_project" => Duration::from_secs(5 * 60),
        _ => Duration::from_secs(2 * 60),
    }
}

fn schema(value: Value) -> Arc<serde_json::Map<String, Value>> {
    Arc::new(value.as_object().cloned().unwrap_or_default())
}

pub fn tools() -> Vec<Tool> {
    let none = || schema(json!({ "type": "object", "properties": {} }));
    let read = || ToolAnnotations::new().read_only(true);
    vec![
        Tool::new("list_projects", "Lists the projects in the open Noveo tab: id, name, stack, and which one is open.", none()).annotate(read()),
        Tool::new(
            "open_project",
            "Opens a project in the Noveo tab by id (from list_projects), or makes a new one from a starter when you pass `kind` instead (next by default; list_projects shows the stacks). Returns the project now open.",
            schema(json!({ "type": "object", "properties": {
                "id": { "type": "string", "description": "A project id from list_projects." },
                "kind": { "type": "string", "description": "A stack for a new project, like next or wordpress. Leave id out." },
                "name": { "type": "string", "description": "A name for the new project." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "build",
            "Asks the agent in the Noveo tab to build or change the open project, and waits for it to finish. Everything runs in that browser tab. Returns the agent's summary, the files it changed and the preview URL. Takes minutes; progress comes as it works. The person sees the request in the tab and can stop it.",
            schema(json!({ "type": "object", "required": ["prompt"], "properties": {
                "prompt": { "type": "string", "description": "What to build or change, as you'd ask a developer." },
                "project": { "type": "string", "description": "A project id to open first. Left out: the open project." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "get_preview_url",
            "The open project's preview address. It works only in the browser where the Noveo tab is open, while it stays open.",
            schema(json!({ "type": "object", "properties": { "path": { "type": "string", "description": "A route, like /about. Default /." } } })),
        ).annotate(read()),
        Tool::new(
            "read_file",
            "Reads a text file from the open project, by its path in the project (like app/page.tsx). Secrets files (.env*) are never returned.",
            schema(json!({ "type": "object", "required": ["path"], "properties": { "path": { "type": "string" } } })),
        ).annotate(read()),
        Tool::new(
            "publish",
            "Publishes the open project to one of its sites, the way Noveo's own agent does. The person must approve it on a card in the tab; if they decline, don't ask again unless they say so. Returns the live URL, or why it didn't publish.",
            schema(json!({ "type": "object", "properties": {
                "site": { "type": "string", "description": "production, preview, development, or a site's name. Left out: the project's default site, which is never production when there's another." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(true)),
    ]
}

#[derive(Clone)]
struct Noveo { bridge: Arc<Bridge> }

/// Cancels the call on the bridge if the agent stops waiting (it cancels or hangs up).
struct Waiting { bridge: Arc<Bridge>, id: u64, done: bool }
impl Drop for Waiting { fn drop(&mut self) { if !self.done { self.bridge.cancel(self.id); } } }

fn as_text(result: Value) -> String {
    match result { Value::String(s) => s, other => serde_json::to_string_pretty(&other).unwrap_or_default() }
}

impl Noveo {
    async fn forward(&self, tool: &str, args: Value, caller: &Caller, ctx: &RequestContext<RoleServer>) -> CallToolResult {
        let error = |why: String| CallToolResult::error(vec![ContentBlock::text(why)]);
        let mut pending = match self.bridge.submit(tool, args, &caller.name) { Ok(p) => p, Err(why) => return error(why) };
        let mut waiting = Waiting { bridge: self.bridge.clone(), id: pending.id, done: false };
        let mut answered = false;
        let token = ctx.meta.get_progress_token();
        let deadline = tokio::time::sleep(limit(tool));
        tokio::pin!(deadline);
        let mut tick = tokio::time::interval(Duration::from_secs(5));
        let answer = loop {
            tokio::select! {
                answer = &mut pending.answer => { answered = true; break answer.unwrap_or_else(|_| Err("The Noveo tab went away.".into())) }
                Some(update) = pending.progress.recv() => {
                    if let Some(token) = &token {
                        let _ = ctx.peer.notify_progress(ProgressNotificationParam::new(token.clone(), update.progress).with_message(update.message)).await;
                    }
                }
                _ = tick.tick() => self.bridge.reap(),
                _ = ctx.ct.cancelled() => break Err("Cancelled.".into()),
                _ = &mut deadline => break Err(format!("Noveo didn't finish within {} minutes.", limit(tool).as_secs() / 60)),
            }
        };
        // An answered call is off the bridge already; a cancelled or timed-out one tells the tab to stop.
        waiting.done = answered;
        match answer { Ok(result) => CallToolResult::success(vec![ContentBlock::text(as_text(result))]), Err(why) => error(why) }
    }
}

impl ServerHandler for Noveo {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("noveo", env!("CARGO_PKG_VERSION")))
            .with_instructions("Noveo builds apps in the visitor's browser tab. Call build with a prompt to have Noveo's agent make or change the open project; it returns a summary, the files changed and a preview URL that opens only in that browser. publish needs the person's approval in the tab.")
    }

    async fn list_tools(&self, _request: Option<PaginatedRequestParams>, _ctx: RequestContext<RoleServer>) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(&self, request: CallToolRequestParams, ctx: RequestContext<RoleServer>) -> Result<CallToolResponse, ErrorData> {
        let name = request.name.to_string();
        if !tools().iter().any(|t| t.name == name) { return Err(ErrorData::invalid_params(format!("No tool called {name}."), None)); }
        // The gate put the verified caller on the HTTP request (gate above); rmcp passes its parts on.
        let caller = ctx.extensions.get::<http::request::Parts>().and_then(|p| p.extensions.get::<Caller>()).cloned();
        let Some(caller) = caller else { return Err(ErrorData::invalid_request("Not authorized.", None)) };
        let args = Value::Object(request.arguments.unwrap_or_default());
        Ok(self.forward(&name, args, &caller, &ctx).await.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn caller() -> Caller { Caller { id: "0123456789abcdef".into(), name: "Claude Code".into() } }

    #[test]
    fn the_gate_needs_host_origin_path_and_token() {
        let ok = || Some(caller());
        let status = |r: Result<Caller, (u16, &str)>| r.err().map(|e| e.0);
        assert_eq!(admit("/mcp", Some("127.0.0.1:47837"), None, ok), Ok(caller()));
        assert_eq!(admit("/mcp", Some("localhost:47837"), Some("https://noveo.dev"), ok), Ok(caller()));
        assert_eq!(status(admit("/mcp", Some("127.0.0.1:47837"), None, || None)), Some(401));
        assert_eq!(status(admit("/mcp", Some("attacker.example:47837"), None, ok)), Some(403), "DNS rebinding");
        assert_eq!(status(admit("/mcp", Some("127.0.0.1:47837"), Some("https://evil.example"), ok)), Some(403), "a web page");
        assert_eq!(status(admit("/mcp", Some("127.0.0.1:47837"), Some("http://localhost:3000"), ok)), Some(403), "a local page");
        assert_eq!(status(admit("/other", Some("127.0.0.1:47837"), None, ok)), Some(404));
        let mut checked = false;
        let _ = admit("/mcp", Some("evil.example:47837"), None, || { checked = true; None });
        assert!(!checked, "the token was checked for a refused Host");
    }

    #[test]
    fn six_small_tools() {
        let names: Vec<String> = tools().iter().map(|t| t.name.to_string()).collect();
        assert_eq!(names, ["list_projects", "open_project", "build", "get_preview_url", "read_file", "publish"]);
        assert!(tools().iter().all(|t| t.input_schema.get("type") == Some(&json!("object"))));
    }

    #[test]
    fn answers_become_text() {
        assert_eq!(as_text(json!("hi")), "hi");
        assert!(as_text(json!({ "a": 1 })).contains("\"a\": 1"));
    }
}
