// The MCP endpoint for agents on this computer: http://127.0.0.1:47837/mcp, streamable HTTP,
// served by rmcp (the official Rust SDK) on hyper. It listens only while Settings → Computer →
// Agents is on and the Relay is running, binds loopback only, and lets a request through only
// with this machine's Host and no foreign browser Origin. It takes no token, by the owner's choice
// (src/agents.rs, Access::anyone); one made before still names its agent.
//
// Its tools do nothing here: each call goes to the open Noveo tab over the bridge
// (src/agents.rs), which runs it with the page's own functions and answers. With no tab open, a
// call opens noveo.dev/app in the default browser first and waits for it (open_noveo). Progress the tab
// sends comes back as MCP progress notifications when the agent asked for them.
use crate::agents::{Access, Bridge, Caller, LOCAL, MCP_PORT};
use bytes::Bytes;
use http_body_util::{BodyExt, Full, combinators::BoxBody};
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListToolsResult, PaginatedRequestParams, ProgressNotificationParam, ServerCapabilities,
    ServerConfig, Tool, ToolAnnotations,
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

pub fn listening() -> bool {
    LISTENING.load(Ordering::SeqCst)
}

type Body = BoxBody<Bytes, Infallible>;

/// Starts the endpoint if it isn't up. It stops by itself once `access` is off or `running` is.
pub fn start(access: Arc<Access>, bridge: Arc<Bridge>, running: Arc<AtomicBool>) {
    if SERVING.swap(true, Ordering::SeqCst) {
        return;
    }
    let on = {
        let (access, running) = (access.clone(), running.clone());
        move || access.enabled() && running.load(Ordering::Relaxed)
    };
    let spawned = std::thread::Builder::new()
        .name("mcp".into())
        .spawn(move || {
            loop {
                if on() {
                    serve(&access, &bridge, &on);
                }
                LISTENING.store(false, Ordering::SeqCst);
                bridge.close();
                SERVING.store(false, Ordering::SeqCst);
                // Turned on again while this was winding down: carry on rather than leave it off.
                if !(on() && !SERVING.swap(true, Ordering::SeqCst)) {
                    break;
                }
            }
        });
    if spawned.is_err() {
        SERVING.store(false, Ordering::SeqCst);
    }
}

fn serve(access: &Arc<Access>, bridge: &Arc<Bridge>, on: &impl Fn() -> bool) {
    let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
    else {
        return;
    };
    runtime.block_on(async {
        // A port just let go may take a moment to come back.
        let mut listener = None;
        for _ in 0..20 {
            if !on() {
                return;
            }
            if let Ok(l) = tokio::net::TcpListener::bind(("127.0.0.1", MCP_PORT)).await {
                listener = Some(l);
                break;
            }
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
        let Some(listener) = listener else {
            eprintln!("[relay] port {MCP_PORT} is in use; agents can't connect");
            return;
        };
        LISTENING.store(true, Ordering::SeqCst);
        let mut config = StreamableHttpServerConfig::default();
        let stop = config.cancellation_token.clone();
        config.max_request_body_bytes = 1024 * 1024;
        let service = StreamableHttpService::new(
            {
                let bridge = bridge.clone();
                move || {
                    Ok(Noveo {
                        bridge: bridge.clone(),
                    })
                }
            },
            Arc::new(sessions()),
            config,
        );
        while on() {
            let Ok(accepted) =
                tokio::time::timeout(Duration::from_millis(500), listener.accept()).await
            else {
                continue;
            };
            let Ok((stream, _)) = accepted else { continue };
            let (access, service) = (access.clone(), service.clone());
            tokio::spawn(async move {
                let handle = hyper::service::service_fn(move |req| {
                    let (access, service) = (access.clone(), service.clone());
                    async move { Ok::<_, Infallible>(gate(req, &access, service).await) }
                });
                let _ = hyper::server::conn::http1::Builder::new()
                    .serve_connection(hyper_util::rt::TokioIo::new(stream), handle)
                    .await;
            });
        }
        stop.cancel();
    });
}

fn plain(status: u16, text: &str) -> http::Response<Body> {
    let mut response = http::Response::new(Full::new(Bytes::from(text.to_string())).boxed());
    *response.status_mut() =
        http::StatusCode::from_u16(status).unwrap_or(http::StatusCode::FORBIDDEN);
    response.headers_mut().insert(
        http::header::CONTENT_TYPE,
        http::HeaderValue::from_static("text/plain; charset=utf-8"),
    );
    response.headers_mut().insert(
        http::header::CACHE_CONTROL,
        http::HeaderValue::from_static("no-store"),
    );
    if status == 401 {
        response.headers_mut().insert(
            http::header::WWW_AUTHENTICATE,
            http::HeaderValue::from_static("Bearer realm=\"noveo\""),
        );
    }
    response
}

/// Who may reach the MCP service: the caller, or a status and why not. The caller is looked up
/// last, so a request from the wrong Host or a web page never counts as a token's use.
fn admit(
    path: &str,
    host: Option<&str>,
    origin: Option<&str>,
    caller: impl FnOnce() -> Option<Caller>,
) -> Result<Caller, (u16, &'static str)> {
    if !crate::agents::host_allowed(host) {
        return Err((403, "Use http://127.0.0.1:47837/mcp."));
    }
    if !crate::agents::origin_allowed(origin) {
        return Err((403, "Web pages can't use this endpoint."));
    }
    if path != "/mcp" {
        return Err((404, "Not found. The endpoint is /mcp."));
    }
    caller().ok_or((
        401,
        "Turn on agents in Noveo's Settings → Computer → Agents.",
    ))
}

async fn gate(
    mut req: http::Request<hyper::body::Incoming>,
    access: &Access,
    mut service: StreamableHttpService<Noveo, LocalSessionManager>,
) -> http::Response<Body> {
    let header = |name: http::header::HeaderName| {
        req.headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
    };
    let (host, origin, auth) = (
        header(http::header::HOST),
        header(http::header::ORIGIN),
        header(http::header::AUTHORIZATION),
    );
    let caller = match admit(req.uri().path(), host.as_deref(), origin.as_deref(), || {
        // A token, if the agent still sends one, names it; without one (or with a revoked one)
        // it's any agent on this computer.
        access.verify(auth.as_deref()).or_else(|| access.anyone())
    }) {
        Ok(caller) => caller,
        Err((status, why)) => return plain(status, why),
    };
    req.extensions_mut().insert(caller);
    match tower_service::Service::call(&mut service, req).await {
        Ok(response) => response,
        Err(never) => match never {},
    }
}

/// The longest any tool may take (limit), so a session is never dropped in the middle of a call.
const LONGEST_CALL: Duration = Duration::from_secs(30 * 60);

/// rmcp ends a session after five quiet minutes, and a session is quiet while its call runs in the
/// tab: a build over five minutes lost its answer. Idle sessions still go, after the longest call.
fn sessions() -> LocalSessionManager {
    let mut m = LocalSessionManager::default();
    m.session_config.keep_alive = Some(LONGEST_CALL + Duration::from_secs(5 * 60));
    m
}

// --- The tools ----------------------------------------------------------------------------------

/// How long each tool may take in the tab. A build is a whole agent turn; publish waits on the person.
fn limit(tool: &str) -> Duration {
    match tool {
        "build" => LONGEST_CALL,
        "publish" => Duration::from_secs(20 * 60),
        "open_project" | "restart_preview" | "restore_version" | "delete_project"
        | "share_project" | "join_session" | "leave_session" => Duration::from_secs(5 * 60),
        // run_command takes up to 10 minutes in the tab, then answers.
        "run_command" => Duration::from_secs(11 * 60),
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
        // The rest (apps/web/src/outsideAgents/moreTools.ts): what the person can do in the tab.
        Tool::new(
            "rename_project",
            "Renames a project. Left out, id is the open project.",
            schema(json!({ "type": "object", "required": ["name"], "properties": {
                "name": { "type": "string", "description": "The new name." },
                "id": { "type": "string", "description": "A project id from list_projects." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "delete_project",
            "Deletes a project and its files from the browser the Noveo tab is in, for good. Ask the person first.",
            schema(json!({ "type": "object", "required": ["id"], "properties": { "id": { "type": "string", "description": "A project id from list_projects." } } })),
        ).annotate(ToolAnnotations::new().destructive(true)),
        Tool::new(
            "read_chat",
            "The open project's conversation with Noveo's agent, newest last, and any questions it is waiting on (answer them with answer_question).",
            schema(json!({ "type": "object", "properties": { "last": { "type": "number", "description": "How many items, newest last. Default 30." } } })),
        ).annotate(read()),
        Tool::new(
            "answer_question",
            "Answers the questions Noveo's agent is waiting on (read_chat lists them), one answer per question, in order.",
            schema(json!({ "type": "object", "required": ["answers"], "properties": {
                "answers": { "type": "array", "items": { "type": "string" }, "description": "One answer per question." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new("stop", "Stops the turn Noveo's agent is running, as the Chat's Stop button does.", none()).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new("new_chat", "Starts a new conversation for the open project. The files stay as they are.", none()).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new("list_files", "The open project's files, by path (no node_modules, .next or .git).", none()).annotate(read()),
        Tool::new(
            "write_file",
            "Writes a text file in the open project, whole (made if it's new). The preview updates by itself. For changes you can describe, build is usually better.",
            schema(json!({ "type": "object", "required": ["path", "content"], "properties": {
                "path": { "type": "string", "description": "A path in the project, like app/page.tsx." },
                "content": { "type": "string", "description": "The file's whole new content." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(true)),
        Tool::new(
            "run_command",
            "Runs a shell command in the project's folder, in the Linux running in the Noveo tab (Bun, Node, git, PHP…), and returns its output. Nothing runs on this computer.",
            schema(json!({ "type": "object", "required": ["command"], "properties": {
                "command": { "type": "string", "description": "A shell command line." },
                "timeout_seconds": { "type": "number", "description": "Default 120, at most 600." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(true)),
        Tool::new(
            "check_preview",
            "Opens a route in the preview and reports how it went: status, build and runtime errors, and the page's text.",
            schema(json!({ "type": "object", "properties": { "path": { "type": "string", "description": "A route, like /about. Left out: the page the preview is on." } } })),
        ).annotate(read()),
        Tool::new("restart_preview", "Restarts the project's dev server, for when the preview is stuck or down.", none()).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "set_layout",
            "Sizes and switches the tab's panes: the right one (the preview, terminal or editor) can take the whole window (full), most of it (large), an even split, a small part, or step aside (hidden). Pass only what should change; returns the layout after. The browser's own full screen needs the person's click.",
            schema(json!({ "type": "object", "properties": {
                "right": { "type": "string", "enum": ["full", "large", "even", "small", "hidden"], "description": "The right pane's size." },
                "tab": { "type": "string", "enum": ["preview", "terminal", "editor"], "description": "What the right pane shows." },
                "left": { "type": "string", "enum": ["chat", "terminal"], "description": "What the left pane shows." }
            } })),
        ).annotate(ToolAnnotations::new().destructive(false).idempotent(true)),
        Tool::new("list_versions", "The open project's saved versions, oldest first: each turn of the agent and each version the person saved.", none()).annotate(read()),
        Tool::new(
            "save_version",
            "Saves the project's files as they are now as a version, with a label.",
            schema(json!({ "type": "object", "required": ["label"], "properties": { "label": { "type": "string", "description": "What changed, in a few words." } } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "restore_version",
            "Puts the project's files back as they were at a version (from list_versions), as a new version, so it can be undone.",
            schema(json!({ "type": "object", "required": ["version"], "properties": { "version": { "type": "string", "description": "A version's id from list_versions: a commit, or #n." } } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "list_models",
            "The model Noveo's agent uses, and every model source set up in the Noveo tab's browser with its models. Keys and sign-ins are set up by the person in Settings.",
            none(),
        ).annotate(read()),
        Tool::new(
            "set_model",
            "Chooses the model Noveo's agent uses, from a source list_models shows.",
            schema(json!({ "type": "object", "required": ["model"], "properties": {
                "model": { "type": "string", "description": "A model id." },
                "source": { "type": "string", "description": "A source id from list_models. Left out: the source in use." },
            } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        // Working together (apps/web/src/collab): the same share and join as the tab's Share.
        Tool::new(
            "share_project",
            "Starts a live shared session for the open project and returns its invite link. People who open the link edit with you live, each in their own browser. Already sharing: returns the link and who's here.",
            schema(json!({ "type": "object", "properties": { "name": { "type": "string", "description": "The name others see for the person, needed the first time only." } } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new(
            "join_session",
            "Joins someone's shared session from its invite link or code. Its project opens in the tab in place of the one open now, which stays saved. The person must have joined one before in that browser (a name and the terms); if not, they open the invite link themselves.",
            schema(json!({ "type": "object", "required": ["invite"], "properties": { "invite": { "type": "string", "description": "The invite link (noveo.dev/join#…) or its code." } } })),
        ).annotate(ToolAnnotations::new().destructive(false)),
        Tool::new("get_session", "The shared session the tab is in, if any: the invite link, who's here and what each is doing, and the agent's queue. In a session, build waits its turn in that queue.", none()).annotate(read()),
        Tool::new(
            "leave_session",
            "The owner stops sharing, which ends the session for everyone. A guest leaves; keep_copy keeps the project as a copy of their own.",
            schema(json!({ "type": "object", "properties": { "keep_copy": { "type": "boolean", "description": "A guest only: keep a copy of the project. Default false." } } })),
        ).annotate(ToolAnnotations::new().destructive(true)),
    ]
}

#[derive(Clone)]
struct Noveo {
    bridge: Arc<Bridge>,
}

/// When the Relay last opened Noveo in the browser.
static OPENED: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);
/// How long a call waits for the tab it opened to connect.
const TAB_WAIT: std::time::Duration = std::time::Duration::from_secs(45);
/// Opens the browser at most this often, so an agent calling in a loop can't fill it with tabs.
const REOPEN: std::time::Duration = std::time::Duration::from_secs(90);

/// No tab is taking calls: opens noveo.dev/app in the default browser (where the person paired
/// the Relay, usually), whose tab connects on load with agents on, and waits for it. False if
/// none connects in time. The page is Noveo's own, so this opens nothing an agent chose.
async fn open_noveo(bridge: &Bridge) -> bool {
    let open_now = OPENED.lock().is_ok_and(|mut last| {
        let due = last.is_none_or(|t| t.elapsed() > REOPEN);
        if due {
            *last = Some(std::time::Instant::now());
        }
        due
    });
    if open_now && open::that_detached("https://noveo.dev/app").is_err() {
        return false;
    }
    let start = std::time::Instant::now();
    while start.elapsed() < TAB_WAIT {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        if bridge.has_tab() {
            return true;
        }
    }
    false
}

/// Cancels the call on the bridge if the agent stops waiting (it cancels or hangs up).
struct Waiting {
    bridge: Arc<Bridge>,
    id: u64,
    done: bool,
}
impl Drop for Waiting {
    fn drop(&mut self) {
        if !self.done {
            self.bridge.cancel(self.id);
        }
    }
}

fn as_text(result: Value) -> String {
    match result {
        Value::String(s) => s,
        other => serde_json::to_string_pretty(&other).unwrap_or_default(),
    }
}

impl Noveo {
    async fn forward(
        &self,
        tool: &str,
        args: Value,
        caller: &Caller,
        ctx: &RequestContext<RoleServer>,
    ) -> CallToolResult {
        let error = |why: String| CallToolResult::error(vec![ContentBlock::text(why)]);
        if !self.bridge.has_tab() && !open_noveo(&self.bridge).await {
            return error(crate::agents::NO_TAB.into());
        }
        let mut pending = match self.bridge.submit(tool, args, &caller.name) {
            Ok(p) => p,
            Err(why) => return error(why),
        };
        let mut waiting = Waiting {
            bridge: self.bridge.clone(),
            id: pending.id,
            done: false,
        };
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
        match answer {
            Ok(result) => CallToolResult::success(vec![ContentBlock::text(as_text(result))]),
            Err(why) => error(why),
        }
    }
}

impl ServerHandler for Noveo {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("noveo", env!("CARGO_PKG_VERSION")))
            .with_instructions("Noveo builds apps in a browser tab on this computer, and these tools work in that tab; if none is open, the first call opens it in the default browser. Call build with a prompt to have Noveo's agent make or change the open project; it returns a summary, the files changed and a preview URL that opens only in that browser. The other tools do what the person can do there: projects, the chat, files, a shell in the tab's Linux, the preview and the layout of the panes, versions, the model, and sharing the project live or joining someone else's. publish needs the person's approval in the tab.")
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _ctx: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(tools()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        ctx: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let name = request.name.to_string();
        if !tools().iter().any(|t| t.name == name) {
            return Err(ErrorData::invalid_params(
                format!("No tool called {name}."),
                None,
            ));
        }
        // The gate put the verified caller on the HTTP request (gate above); rmcp passes its parts on.
        let caller = ctx
            .extensions
            .get::<http::request::Parts>()
            .and_then(|p| p.extensions.get::<Caller>())
            .cloned();
        let Some(mut caller) = caller else {
            return Err(ErrorData::invalid_request("Not authorized.", None));
        };
        if caller.id == LOCAL {
            let client = ctx.peer.peer_info().map(|p| p.client_info.name.clone());
            caller.name = agent_name(client.as_deref());
        }
        let args = Value::Object(request.arguments.unwrap_or_default());
        Ok(self.forward(&name, args, &caller, &ctx).await.into())
    }
}

/// What the tab shows for an agent that came without a token: its MCP client's name, as people
/// know it.
fn agent_name(client: Option<&str>) -> String {
    let raw = client.unwrap_or("").trim();
    let low = raw.to_ascii_lowercase();
    let known = [
        ("claude", "Claude Code"),
        ("codex", "Codex"),
        ("chatgpt", "ChatGPT"),
        ("openai", "ChatGPT"),
        ("cursor", "Cursor"),
    ];
    if let Some((_, name)) = known.iter().find(|(k, _)| low.contains(k)) {
        return (*name).into();
    }
    let clean: String = raw.chars().filter(|c| !c.is_control()).take(40).collect();
    if clean.is_empty() {
        "An agent".into()
    } else {
        clean
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn caller() -> Caller {
        Caller {
            id: "0123456789abcdef".into(),
            name: "Claude Code".into(),
        }
    }

    #[test]
    fn the_gate_needs_host_origin_and_path() {
        let ok = || Some(caller());
        let status = |r: Result<Caller, (u16, &str)>| r.err().map(|e| e.0);
        assert_eq!(
            admit("/mcp", Some("127.0.0.1:47837"), None, ok),
            Ok(caller())
        );
        assert_eq!(
            admit(
                "/mcp",
                Some("localhost:47837"),
                Some("https://noveo.dev"),
                ok
            ),
            Ok(caller())
        );
        assert_eq!(
            status(admit("/mcp", Some("127.0.0.1:47837"), None, || None)),
            Some(401)
        );
        assert_eq!(
            status(admit("/mcp", Some("attacker.example:47837"), None, ok)),
            Some(403),
            "DNS rebinding"
        );
        assert_eq!(
            status(admit(
                "/mcp",
                Some("127.0.0.1:47837"),
                Some("https://evil.example"),
                ok
            )),
            Some(403),
            "a web page"
        );
        assert_eq!(
            status(admit(
                "/mcp",
                Some("127.0.0.1:47837"),
                Some("http://localhost:3000"),
                ok
            )),
            Some(403),
            "a local page"
        );
        assert_eq!(
            status(admit("/other", Some("127.0.0.1:47837"), None, ok)),
            Some(404)
        );
        let mut checked = false;
        let _ = admit("/mcp", Some("evil.example:47837"), None, || {
            checked = true;
            None
        });
        assert!(!checked, "the caller was looked up for a refused Host");
    }

    #[test]
    fn the_tabs_tools() {
        let names: Vec<String> = tools().iter().map(|t| t.name.to_string()).collect();
        assert_eq!(
            names,
            [
                "list_projects",
                "open_project",
                "build",
                "get_preview_url",
                "read_file",
                "publish",
                "rename_project",
                "delete_project",
                "read_chat",
                "answer_question",
                "stop",
                "new_chat",
                "list_files",
                "write_file",
                "run_command",
                "check_preview",
                "restart_preview",
                "set_layout",
                "list_versions",
                "save_version",
                "restore_version",
                "list_models",
                "set_model",
                "share_project",
                "join_session",
                "get_session",
                "leave_session",
            ]
        );
        assert!(
            tools()
                .iter()
                .all(|t| t.input_schema.get("type") == Some(&json!("object")))
        );
    }

    #[test]
    fn a_session_outlasts_every_call() {
        let keep = sessions().session_config.keep_alive.unwrap();
        for t in tools() {
            assert!(limit(&t.name) <= LONGEST_CALL, "{}", t.name);
            assert!(limit(&t.name) < keep, "{}", t.name);
        }
    }

    #[test]
    fn a_client_without_a_token_goes_by_its_own_name() {
        assert_eq!(agent_name(Some("claude-code")), "Claude Code");
        assert_eq!(agent_name(Some("codex-mcp-client")), "Codex");
        assert_eq!(agent_name(Some("cursor-vscode")), "Cursor");
        assert_eq!(agent_name(Some("my-agent")), "my-agent");
        assert_eq!(agent_name(None), "An agent");
    }

    #[test]
    fn answers_become_text() {
        assert_eq!(as_text(json!("hi")), "hi");
        assert!(as_text(json!({ "a": 1 })).contains("\"a\": 1"));
    }
}
