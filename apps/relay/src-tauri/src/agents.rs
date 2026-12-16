// Agents on this computer (Claude Code, Cursor, …) asking an open Noveo tab to build something.
//
// Off by default. While it's on (Settings → Computer → Agents), src/mcp.rs serves an MCP endpoint
// on 127.0.0.1:47837 for local agents. Each one needs a token the person makes in Settings, after
// this app asks them natively to allow it. Tokens are kept only as SHA-256 hashes in agents.json,
// one per agent, and each can be revoked there.
//
// The Relay does none of the work itself. A tool call waits here until the paired Noveo tab picks
// it up: the tab long-polls /agents/next with signed requests (src/relay.rs, src/pairing.rs), runs
// the call with its own functions, sends progress and then the answer back. No tab: the call fails
// at once. One tab takes calls at a time; another tab is told it's busy until the first goes quiet.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::sync::{mpsc, oneshot};

pub const MCP_PORT: u16 = 47837;
const TOKEN_PREFIX: &str = "noveo_";
const MAX_TOKENS: usize = 16;
const MAX_NAME: usize = 60;
/// A tab that hasn't polled for this long is gone (a long poll lasts at most POLL_WAIT).
const TAB_GONE: Duration = Duration::from_secs(40);
/// A call nobody picked up in this long fails: the tab is there but stuck.
const PICKUP: Duration = Duration::from_secs(20);
pub const POLL_WAIT: Duration = Duration::from_secs(25);
pub const NO_TAB: &str = "No Noveo tab is open. Open https://noveo.dev/app in the browser where Noveo Relay is connected, with agents on in Settings.";

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn hash(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}
fn is_hex(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| b.is_ascii_hexdigit())
}
/// Equal-length strings compared without an early exit.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

// --- Tokens -------------------------------------------------------------------------------------

#[derive(Clone)]
struct Token {
    id: String,
    name: String,
    hash: String,
    created: u64,
    used: Option<u64>,
}

/// The id of an agent that came in without a token (Access::anyone).
pub const LOCAL: &str = "local";

/// Who is calling: the agent a token names, or any agent on this computer (LOCAL).
#[derive(Clone, Debug, PartialEq)]
pub struct Caller {
    pub id: String,
    pub name: String,
}

struct Saved {
    enabled: bool,
    tokens: Vec<Token>,
}

/// Whether agents may connect, and the tokens that let them. Saved in agents.json (0600).
pub struct Access {
    saved: Mutex<Saved>,
    path: PathBuf,
}

impl Access {
    pub fn load() -> Result<Self, String> {
        let dir = dirs::config_dir()
            .ok_or("No application config directory")?
            .join("v0id");
        Ok(Self::load_from(dir.join("agents.json")))
    }

    fn load_from(path: PathBuf) -> Self {
        let v: Value = std::fs::read_to_string(&path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        let tokens = v["tokens"]
            .as_array()
            .map(|list| {
                list.iter()
                    .filter_map(|t| {
                        let (id, name, hash) =
                            (t["id"].as_str()?, t["name"].as_str()?, t["hash"].as_str()?);
                        (is_hex(id, 16) && is_hex(hash, 64)).then(|| Token {
                            id: id.into(),
                            name: clean_name(name),
                            hash: hash.into(),
                            created: t["created"].as_u64().unwrap_or(0),
                            used: t["used"].as_u64(),
                        })
                    })
                    .take(MAX_TOKENS)
                    .collect()
            })
            .unwrap_or_default();
        Self {
            saved: Mutex::new(Saved {
                enabled: v["enabled"].as_bool() == Some(true),
                tokens,
            }),
            path,
        }
    }

    fn save(&self) -> Result<(), String> {
        let text = {
            let s = self.saved.lock().map_err(|_| "agents lock poisoned")?;
            let tokens: Vec<_> = s.tokens.iter().map(|t| json!({ "id": t.id, "name": t.name, "hash": t.hash, "created": t.created, "used": t.used })).collect();
            json!({ "enabled": s.enabled, "tokens": tokens }).to_string()
        };
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&self.path, text).map_err(|e| e.to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&self.path, std::fs::Permissions::from_mode(0o600))
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn enabled(&self) -> bool {
        self.saved.lock().map(|s| s.enabled).unwrap_or(false)
    }

    pub fn set_enabled(&self, on: bool) -> Result<(), String> {
        self.saved
            .lock()
            .map_err(|_| "agents lock poisoned")?
            .enabled = on;
        self.save()
    }

    /// What Settings lists: never a hash.
    pub fn status(&self) -> Value {
        let s = self.saved.lock();
        let (enabled, tokens) = s
            .as_ref()
            .map(|s| (s.enabled, s.tokens.clone()))
            .unwrap_or((false, Vec::new()));
        let list: Vec<_> = tokens
            .iter()
            .map(|t| json!({ "id": t.id, "name": t.name, "created": t.created, "used": t.used }))
            .collect();
        json!({ "enabled": enabled, "port": MCP_PORT, "tokens": list })
    }

    /// A new token for `name`. Returned once; only its hash is kept. A 17th drops the oldest.
    pub fn mint(&self, name: &str) -> Result<(Caller, String), String> {
        let name = clean_name(name);
        if name.is_empty() {
            return Err("Name the agent.".into());
        }
        let id = uuid::Uuid::new_v4().simple().to_string()[..16].to_string();
        let token = format!(
            "{TOKEN_PREFIX}{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        {
            let mut s = self.saved.lock().map_err(|_| "agents lock poisoned")?;
            s.tokens.push(Token {
                id: id.clone(),
                name: name.clone(),
                hash: hash(&token),
                created: now_ms(),
                used: None,
            });
            let extra = s.tokens.len().saturating_sub(MAX_TOKENS);
            s.tokens.drain(..extra);
        }
        self.save()?;
        Ok((Caller { id, name }, token))
    }

    pub fn revoke(&self, id: &str) -> Result<bool, String> {
        let found = {
            let mut s = self.saved.lock().map_err(|_| "agents lock poisoned")?;
            let before = s.tokens.len();
            s.tokens.retain(|t| t.id != id);
            before != s.tokens.len()
        };
        if found {
            self.save()?;
        }
        Ok(found)
    }

    /// Any agent on this computer, while agents are on. By the owner's choice the endpoint needs no
    /// token: loopback, the Host check and the Origin check (src/mcp.rs) keep out other machines
    /// and web pages, and the person turns agents on and off in Settings. Its name comes from the
    /// MCP client's own (src/mcp.rs).
    pub fn anyone(&self) -> Option<Caller> {
        self.enabled().then(|| Caller {
            id: LOCAL.into(),
            name: "An agent".into(),
        })
    }

    /// The caller an `Authorization` header names, while agents are on. A token made before
    /// tokens became optional still names its agent.
    pub fn verify(&self, authorization: Option<&str>) -> Option<Caller> {
        let token = authorization?.strip_prefix("Bearer ")?.trim();
        if !token.starts_with(TOKEN_PREFIX) || token.len() != TOKEN_PREFIX.len() + 64 {
            return None;
        }
        let presented = hash(token);
        let caller = {
            let mut s = self.saved.lock().ok()?;
            if !s.enabled {
                return None;
            }
            // Every hash is compared, so the time taken doesn't say which one matched.
            let mut found = None;
            for (i, t) in s.tokens.iter().enumerate() {
                if same(&t.hash, &presented) {
                    found = Some(i);
                }
            }
            let t = s.tokens.get_mut(found?)?;
            // Last use, to the minute: enough for Settings, and only one write a minute.
            let now = now_ms();
            let stale = t.used.is_none_or(|u| now.saturating_sub(u) > 60_000);
            if stale {
                t.used = Some(now);
            }
            (
                Caller {
                    id: t.id.clone(),
                    name: t.name.clone(),
                },
                stale,
            )
        };
        if caller.1 {
            let _ = self.save();
        }
        Some(caller.0)
    }
}

/// A name to show in the tab: printable, trimmed, short.
fn clean_name(name: &str) -> String {
    name.chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(MAX_NAME)
        .collect()
}

// --- Who may reach the endpoint -----------------------------------------------------------------

/// The Host a request to the endpoint must carry: this machine's loopback name and the port, so a
/// page that rebinds its own domain to 127.0.0.1 is still turned away.
pub fn host_allowed(host: Option<&str>) -> bool {
    host.is_some_and(|h| {
        h == format!("127.0.0.1:{MCP_PORT}")
            || h == format!("localhost:{MCP_PORT}")
            || h == format!("[::1]:{MCP_PORT}")
    })
}

/// Agents send no Origin. A browser always does on a POST, and only Noveo's own pages may: no
/// other site can drive the tab through here. (No CORS headers are sent, so even those can't read
/// an answer; they have no token either.)
pub fn origin_allowed(origin: Option<&str>) -> bool {
    match origin {
        None => true,
        Some(o) => crate::relay::ALLOWED_ORIGINS.contains(&o) || o == "https://noveo.localhost",
    }
}

// --- The bridge to the tab ----------------------------------------------------------------------

#[derive(Debug, PartialEq)]
pub enum Poll {
    /// A call for the tab to run.
    Call {
        id: u64,
        tool: String,
        args: Value,
        caller: String,
    },
    /// A call the agent gave up on: the tab stops it.
    Cancel(u64),
    /// Nothing within the wait.
    Idle,
    /// Another tab is taking calls.
    Busy,
}

/// What the tab says while a call runs.
#[derive(Debug, Clone, PartialEq)]
pub struct Progress {
    pub message: String,
    pub progress: f64,
}

pub type Answer = Result<Value, String>;

struct Call {
    tool: String,
    args: Value,
    caller: String,
    taken: bool,
    queued: Instant,
    progress: mpsc::UnboundedSender<Progress>,
    done: oneshot::Sender<Answer>,
}

struct Tab {
    client: String,
    tab: String,
    seen: Instant,
}

#[derive(Default)]
struct Inner {
    tab: Option<Tab>,
    calls: HashMap<u64, Call>,
    queue: VecDeque<u64>,
    cancels: VecDeque<u64>,
    next: u64,
}

/// A submitted call: its id, the answer to wait for, and its progress.
pub struct Pending {
    pub id: u64,
    pub answer: oneshot::Receiver<Answer>,
    pub progress: mpsc::UnboundedReceiver<Progress>,
}

#[derive(Default)]
pub struct Bridge {
    inner: Mutex<Inner>,
    wake: Condvar,
}

fn fail(call: Call, why: &str) {
    let _ = call.done.send(Err(why.into()));
}

impl Bridge {
    /// Hands a call to the tab, or fails at once when no tab is there.
    pub fn submit(&self, tool: &str, args: Value, caller: &str) -> Result<Pending, String> {
        self.submit_at(tool, args, caller, Instant::now())
    }

    fn submit_at(
        &self,
        tool: &str,
        args: Value,
        caller: &str,
        now: Instant,
    ) -> Result<Pending, String> {
        let mut inner = self.inner.lock().map_err(|_| "bridge lock poisoned")?;
        reap(&mut inner, now);
        if inner.tab.is_none() {
            return Err(NO_TAB.into());
        }
        inner.next += 1;
        let id = inner.next;
        let (progress, progress_rx) = mpsc::unbounded_channel();
        let (done, answer) = oneshot::channel();
        inner.calls.insert(
            id,
            Call {
                tool: tool.into(),
                args,
                caller: caller.into(),
                taken: false,
                queued: now,
                progress,
                done,
            },
        );
        inner.queue.push_back(id);
        drop(inner);
        self.wake.notify_all();
        Ok(Pending {
            id,
            answer,
            progress: progress_rx,
        })
    }

    /// The agent stopped waiting (it cancelled, or hung up): the tab is told if it has the call.
    pub fn cancel(&self, id: u64) {
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        if let Some(call) = inner.calls.remove(&id) {
            inner.queue.retain(|q| *q != id);
            if call.taken {
                inner.cancels.push_back(id);
            }
            drop(inner);
            self.wake.notify_all();
        }
    }

    /// Fails calls whose tab went quiet, or that nobody picked up. The MCP side calls this while it waits.
    pub fn reap(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            reap(&mut inner, Instant::now());
        }
    }

    /// The tab's long poll: claims the bridge for this tab (unless another one holds it), then
    /// returns a cancel or a call, waiting up to `wait` for one.
    pub fn poll(&self, client: &str, tab: &str, wait: Duration) -> Poll {
        self.poll_at(client, tab, wait, Instant::now)
    }

    fn poll_at(
        &self,
        client: &str,
        tab: &str,
        wait: Duration,
        clock: impl Fn() -> Instant,
    ) -> Poll {
        let Ok(mut inner) = self.inner.lock() else {
            return Poll::Idle;
        };
        let deadline = clock() + wait;
        loop {
            let now = clock();
            reap(&mut inner, now);
            if inner
                .tab
                .as_ref()
                .is_some_and(|t| t.client != client || t.tab != tab)
            {
                return Poll::Busy;
            }
            inner.tab = Some(Tab {
                client: client.into(),
                tab: tab.into(),
                seen: now,
            });
            if let Some(id) = inner.cancels.pop_front() {
                return Poll::Cancel(id);
            }
            while let Some(id) = inner.queue.pop_front() {
                if let Some(call) = inner.calls.get_mut(&id) {
                    call.taken = true;
                    return Poll::Call {
                        id,
                        tool: call.tool.clone(),
                        args: call.args.clone(),
                        caller: call.caller.clone(),
                    };
                }
            }
            let Some(left) = deadline
                .checked_duration_since(now)
                .filter(|d| !d.is_zero())
            else {
                return Poll::Idle;
            };
            inner = match self.wake.wait_timeout(inner, left) {
                Ok((g, _)) => g,
                Err(_) => return Poll::Idle,
            };
        }
    }

    fn holder<'a>(inner: &'a mut Inner, client: &str, tab: &str) -> Option<&'a mut Tab> {
        inner
            .tab
            .as_mut()
            .filter(|t| t.client == client && t.tab == tab)
    }

    /// Progress from the tab that holds the call. False for anyone else.
    pub fn progress(&self, client: &str, tab: &str, id: u64, update: Progress) -> bool {
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        let Some(t) = Self::holder(&mut inner, client, tab) else {
            return false;
        };
        t.seen = Instant::now();
        inner
            .calls
            .get(&id)
            .filter(|c| c.taken)
            .is_some_and(|c| c.progress.send(update).is_ok())
    }

    /// The answer from the tab that holds the call. False for anyone else, or a call that's gone.
    pub fn answer(&self, client: &str, tab: &str, id: u64, answer: Answer) -> bool {
        let Ok(mut inner) = self.inner.lock() else {
            return false;
        };
        let Some(t) = Self::holder(&mut inner, client, tab) else {
            return false;
        };
        t.seen = Instant::now();
        if !inner.calls.get(&id).is_some_and(|c| c.taken) {
            return false;
        }
        let call = inner.calls.remove(&id).expect("checked above");
        call.done.send(answer).is_ok()
    }

    /// The tab let go (the setting went off, or the page is closing): its calls fail now.
    pub fn leave(&self, client: &str, tab: &str) {
        let Ok(mut inner) = self.inner.lock() else {
            return;
        };
        if Self::holder(&mut inner, client, tab).is_none() {
            return;
        }
        drop_tab(&mut inner, "The Noveo tab stopped taking requests.");
    }

    /// Agents were turned off: every waiting call fails and the tab is let go.
    pub fn close(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            drop_tab(&mut inner, "Agents were turned off in Noveo.");
        }
        self.wake.notify_all();
    }

    /// Whether a tab is taking calls now.
    pub fn has_tab(&self) -> bool {
        self.inner
            .lock()
            .map(|mut inner| {
                reap(&mut inner, Instant::now());
                inner.tab.is_some()
            })
            .unwrap_or(false)
    }

    pub fn status(&self) -> Value {
        let Ok(mut inner) = self.inner.lock() else {
            return json!({});
        };
        reap(&mut inner, Instant::now());
        json!({ "tab": inner.tab.is_some(), "calls": inner.calls.len() })
    }
}

fn drop_tab(inner: &mut Inner, why: &str) {
    inner.tab = None;
    inner.queue.clear();
    inner.cancels.clear();
    for (_, call) in inner.calls.drain() {
        fail(call, why);
    }
}

fn reap(inner: &mut Inner, now: Instant) {
    if inner
        .tab
        .as_ref()
        .is_some_and(|t| now.saturating_duration_since(t.seen) > TAB_GONE)
    {
        drop_tab(inner, "The Noveo tab closed before it answered.");
        return;
    }
    let stuck: Vec<u64> = inner
        .calls
        .iter()
        .filter(|(_, c)| !c.taken && now.saturating_duration_since(c.queued) > PICKUP)
        .map(|(id, _)| *id)
        .collect();
    for id in stuck {
        inner.queue.retain(|q| *q != id);
        if let Some(call) = inner.calls.remove(&id) {
            fail(
                call,
                "The Noveo tab didn't pick up the request. Check that it's open and try again.",
            );
        }
    }
}

// --- The page's routes --------------------------------------------------------------------------

/// What the /agents/* routes need. `running` is the Relay's own switch (the tray's Start and Stop).
pub struct Agents {
    pub access: Arc<Access>,
    pub bridge: Arc<Bridge>,
    pub running: Arc<std::sync::atomic::AtomicBool>,
}

impl Agents {
    pub fn new(running: Arc<std::sync::atomic::AtomicBool>) -> Result<Self, String> {
        Ok(Self {
            access: Arc::new(Access::load()?),
            bridge: Arc::new(Bridge::default()),
            running,
        })
    }

    /// Starts the MCP endpoint if agents are on (the Relay just started, or they were turned on).
    pub fn serve(&self) {
        if self.access.enabled() {
            crate::mcp::start(
                self.access.clone(),
                self.bridge.clone(),
                self.running.clone(),
            );
        }
    }

    fn status(&self) -> Value {
        let mut v = self.access.status();
        v["listening"] = crate::mcp::listening().into();
        v["bridge"] = self.bridge.status();
        v
    }

    /// One signed request from a paired page (src/relay.rs checked the signature): `client` is its
    /// pairing id. Runs on its own thread: /agents/next waits, and /agents/token shows a dialog.
    pub fn handle(
        &self,
        host: &crate::host::HostState,
        client: &str,
        path: &str,
        body: &[u8],
    ) -> Result<Value, (u16, String)> {
        let v: Value = if body.is_empty() {
            json!({})
        } else {
            serde_json::from_slice(body).map_err(|_| (400, "invalid request".to_string()))?
        };
        let tab = || tab_id(body).ok_or((400, "Pass a tab id.".to_string()));
        match path {
            "/agents/status" => Ok(self.status()),
            "/agents/enable" => {
                let on = v["on"]
                    .as_bool()
                    .ok_or((400, "Pass on: true or false.".to_string()))?;
                // With no tokens, turning agents on is the one yes the person gives, so the page can
                // ask but only this app's own dialog can say it.
                if on && !self.access.enabled() {
                    let message = "Let agents on this computer use Noveo?\n\nAny agent on this computer, like Claude Code, Codex or Cursor, can ask your open Noveo tab to build, read and change the project's files, run commands in its Linux and ask to publish. Web pages and other devices can't. Turn it off in Noveo's Settings.";
                    if !host.confirm("Allow agents?", message.into(), "Allow")? {
                        return Ok(self.status());
                    }
                }
                self.access.set_enabled(on).map_err(|e| (500, e))?;
                if on {
                    self.serve();
                } else {
                    self.bridge.close();
                }
                Ok(self.status())
            }
            "/agents/token" => {
                let name = clean_name(v["name"].as_str().unwrap_or(""));
                if name.is_empty() {
                    return Err((400, "Name the agent.".into()));
                }
                // The page can ask, but only the person, in this app's own dialog, can say yes.
                let message = format!(
                    "Let “{name}” use Noveo?\n\nAn agent on this computer with this token can ask your open Noveo tab to build, read the project's files and ask to publish. You can revoke it in Noveo's Settings."
                );
                if !host.confirm("Allow an agent?", message, "Allow")? {
                    return Ok(json!({ "declined": true }));
                }
                let (caller, token) = self.access.mint(&name).map_err(|e| (500, e))?;
                Ok(json!({ "id": caller.id, "name": caller.name, "token": token }))
            }
            "/agents/revoke" => {
                let id = v["id"].as_str().ok_or((400, "Pass an id.".to_string()))?;
                self.access.revoke(id).map_err(|e| (500, e))?;
                Ok(self.status())
            }
            "/agents/next" => {
                if !self.access.enabled() {
                    return Ok(json!({ "off": true }));
                }
                Ok(poll_json(&self.bridge.poll(client, &tab()?, POLL_WAIT)))
            }
            "/agents/progress" => {
                let (id, update) =
                    parse_progress(body).ok_or((400, "invalid progress".to_string()))?;
                Ok(json!({ "ok": self.bridge.progress(client, &tab()?, id, update) }))
            }
            "/agents/answer" => {
                let (id, answer) = parse_answer(body).ok_or((400, "invalid answer".to_string()))?;
                Ok(json!({ "ok": self.bridge.answer(client, &tab()?, id, answer) }))
            }
            "/agents/leave" => {
                self.bridge.leave(client, &tab()?);
                Ok(json!({}))
            }
            _ => Err((404, "not found".into())),
        }
    }
}

/// The JSON the tab gets from /agents/next.
pub fn poll_json(poll: &Poll) -> Value {
    match poll {
        Poll::Call {
            id,
            tool,
            args,
            caller,
        } => json!({ "call": { "id": id, "tool": tool, "args": args, "caller": caller } }),
        Poll::Cancel(id) => json!({ "cancel": id }),
        Poll::Idle => json!({}),
        Poll::Busy => json!({ "busy": true }),
    }
}

/// The tab's answer body: `{ id, ok: true, result }` or `{ id, ok: false, error }`.
pub fn parse_answer(body: &[u8]) -> Option<(u64, Answer)> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let id = v["id"].as_u64()?;
    match v["ok"].as_bool()? {
        true => Some((id, Ok(v.get("result").cloned().unwrap_or(Value::Null)))),
        false => Some((
            id,
            Err(v["error"]
                .as_str()
                .unwrap_or("The Noveo tab couldn't do that.")
                .chars()
                .take(4000)
                .collect()),
        )),
    }
}

/// The tab's progress body: `{ id, message, progress }`.
pub fn parse_progress(body: &[u8]) -> Option<(u64, Progress)> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let message: String = v["message"]
        .as_str()
        .unwrap_or("")
        .chars()
        .take(300)
        .collect();
    Some((
        v["id"].as_u64()?,
        Progress {
            message,
            progress: v["progress"].as_f64().unwrap_or(0.0),
        },
    ))
}

/// A tab id: whatever the page picked, if it's a short plain token.
pub fn tab_id(body: &[u8]) -> Option<String> {
    let v: Value = serde_json::from_slice(body).ok()?;
    let tab = v["tab"].as_str()?;
    (!tab.is_empty()
        && tab.len() <= 64
        && tab.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
    .then(|| tab.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn access() -> Access {
        Access::load_from(std::env::temp_dir().join(format!(
            "noveo-agents-{}.json",
            uuid::Uuid::new_v4().simple()
        )))
    }

    #[test]
    fn tokens_work_only_while_on_and_until_revoked() {
        let a = access();
        let (caller, token) = a.mint("Claude Code").unwrap();
        let header = format!("Bearer {token}");
        assert_eq!(a.verify(Some(&header)), None, "off by default");
        a.set_enabled(true).unwrap();
        assert_eq!(a.verify(Some(&header)), Some(caller.clone()));
        assert!(a.revoke(&caller.id).unwrap());
        assert_eq!(a.verify(Some(&header)), None, "revoked");
        let _ = std::fs::remove_file(&a.path);
    }

    #[test]
    fn refuses_wrong_and_malformed_tokens() {
        let a = access();
        a.set_enabled(true).unwrap();
        let (_, token) = a.mint("Cursor").unwrap();
        let mut wrong = token.clone();
        wrong.replace_range(
            token.len() - 1..,
            if token.ends_with('0') { "1" } else { "0" },
        );
        for h in [
            None,
            Some(token.as_str()),
            Some("Bearer"),
            Some("Bearer "),
            Some("Basic abc"),
            Some(&*format!("Bearer {wrong}")),
            Some(&*format!("Bearer {token}x")),
            Some(&*format!("bearer {token}")),
        ] {
            assert_eq!(a.verify(h), None, "accepted {h:?}");
        }
        let _ = std::fs::remove_file(&a.path);
    }

    #[test]
    fn keeps_only_hashes_and_survives_a_restart() {
        let a = access();
        a.set_enabled(true).unwrap();
        let (caller, token) = a.mint("  Claude\u{7} Code  ").unwrap();
        assert_eq!(caller.name, "Claude Code");
        let file = std::fs::read_to_string(&a.path).unwrap();
        assert!(
            !file.contains(&token) && !file.contains(&token[TOKEN_PREFIX.len()..]),
            "the token itself was saved"
        );
        assert!(
            !a.status().to_string().contains(&hash(&token)),
            "status shows a hash"
        );
        let again = Access::load_from(a.path.clone());
        assert_eq!(again.verify(Some(&format!("Bearer {token}"))), Some(caller));
        let _ = std::fs::remove_file(&a.path);
    }

    #[test]
    fn names_are_required() {
        assert!(access().mint(" \n ").is_err());
    }

    #[test]
    fn only_loopback_hosts_and_noveo_origins() {
        for h in ["127.0.0.1:47837", "localhost:47837", "[::1]:47837"] {
            assert!(host_allowed(Some(h)), "refused {h}");
        }
        for h in [
            "127.0.0.1:47832",
            "evil.com:47837",
            "127.0.0.1",
            "localhost",
            "noveo.dev",
        ] {
            assert!(!host_allowed(Some(h)), "allowed {h}");
        }
        assert!(!host_allowed(None));
        for o in [
            None,
            Some("https://noveo.dev"),
            Some("https://noveo.localhost"),
        ] {
            assert!(origin_allowed(o), "refused {o:?}");
        }
        for o in [
            "https://evil.dev",
            "http://localhost:5173",
            "null",
            "https://noveo.dev.evil.dev",
            "http://noveo.dev",
        ] {
            assert!(!origin_allowed(Some(o)), "allowed {o}");
        }
    }

    #[test]
    fn no_tab_fails_at_once() {
        let b = Bridge::default();
        assert_eq!(
            b.submit("list_projects", json!({}), "Claude Code")
                .err()
                .as_deref(),
            Some(NO_TAB)
        );
    }

    #[test]
    fn a_call_goes_to_the_tab_and_its_answer_comes_back() {
        let b = Bridge::default();
        assert_eq!(b.poll("c1", "tab-a", Duration::ZERO), Poll::Idle);
        let mut pending = b
            .submit("build", json!({ "prompt": "a todo app" }), "Claude Code")
            .unwrap();
        let Poll::Call {
            id,
            tool,
            args,
            caller,
        } = b.poll("c1", "tab-a", Duration::ZERO)
        else {
            panic!("no call")
        };
        assert_eq!(
            (id, tool.as_str(), caller.as_str()),
            (pending.id, "build", "Claude Code")
        );
        assert_eq!(args["prompt"], "a todo app");
        assert!(b.progress(
            "c1",
            "tab-a",
            id,
            Progress {
                message: "writing files".into(),
                progress: 1.0
            }
        ));
        assert_eq!(
            pending.progress.try_recv().unwrap().message,
            "writing files"
        );
        assert!(
            !b.answer("c2", "tab-a", id, Ok(json!("nope"))),
            "another pairing answered"
        );
        assert!(
            !b.answer("c1", "tab-b", id, Ok(json!("nope"))),
            "another tab answered"
        );
        assert!(b.answer("c1", "tab-a", id, Ok(json!({ "summary": "done" }))));
        assert_eq!(
            pending.answer.try_recv().unwrap().unwrap()["summary"],
            "done"
        );
        assert!(!b.answer("c1", "tab-a", id, Ok(json!(1))), "answered twice");
    }

    #[test]
    fn one_tab_at_a_time() {
        let b = Bridge::default();
        assert_eq!(b.poll("c1", "tab-a", Duration::ZERO), Poll::Idle);
        assert_eq!(b.poll("c1", "tab-b", Duration::ZERO), Poll::Busy);
        assert_eq!(b.poll("c2", "tab-a", Duration::ZERO), Poll::Busy);
        b.leave("c2", "tab-a");
        assert_eq!(
            b.poll("c1", "tab-b", Duration::ZERO),
            Poll::Busy,
            "a stranger can't make the tab leave"
        );
        b.leave("c1", "tab-a");
        assert_eq!(b.poll("c1", "tab-b", Duration::ZERO), Poll::Idle);
    }

    #[test]
    fn a_cancelled_call_tells_the_tab() {
        let b = Bridge::default();
        b.poll("c1", "t", Duration::ZERO);
        let queued = b.submit("read_file", json!({}), "x").unwrap();
        b.cancel(queued.id);
        assert_eq!(
            b.poll("c1", "t", Duration::ZERO),
            Poll::Idle,
            "not taken yet: just dropped"
        );
        let taken = b.submit("build", json!({}), "x").unwrap();
        assert!(matches!(
            b.poll("c1", "t", Duration::ZERO),
            Poll::Call { .. }
        ));
        b.cancel(taken.id);
        assert_eq!(b.poll("c1", "t", Duration::ZERO), Poll::Cancel(taken.id));
        assert!(!b.answer("c1", "t", taken.id, Ok(json!(1))));
    }

    #[test]
    fn a_quiet_tab_or_an_untaken_call_fails() {
        let b = Bridge::default();
        let t0 = Instant::now();
        b.poll_at("c1", "t", Duration::ZERO, || t0);
        let mut untaken = b.submit_at("list_projects", json!({}), "x", t0).unwrap();
        b.poll_at("c1", "other", Duration::ZERO, || {
            t0 + PICKUP + Duration::from_secs(1)
        });
        assert!(
            untaken.answer.try_recv().unwrap().is_err(),
            "nobody picked it up"
        );
        let mut taken = b.submit_at("build", json!({}), "x", t0).unwrap();
        assert!(matches!(
            b.poll_at("c1", "t", Duration::ZERO, || t0),
            Poll::Call { .. }
        ));
        assert_eq!(
            b.submit_at(
                "build",
                json!({}),
                "x",
                t0 + TAB_GONE + Duration::from_secs(1)
            )
            .err()
            .as_deref(),
            Some(NO_TAB)
        );
        assert!(
            taken
                .answer
                .try_recv()
                .unwrap()
                .unwrap_err()
                .contains("closed")
        );
    }

    #[test]
    fn a_long_poll_wakes_for_a_call() {
        let b = std::sync::Arc::new(Bridge::default());
        b.poll("c1", "t", Duration::ZERO);
        let waiter = {
            let b = b.clone();
            std::thread::spawn(move || b.poll("c1", "t", Duration::from_secs(5)))
        };
        std::thread::sleep(Duration::from_millis(100));
        let started = Instant::now();
        let _pending = b.submit("get_preview_url", json!({}), "x").unwrap();
        assert!(matches!(waiter.join().unwrap(), Poll::Call { .. }));
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    #[test]
    fn turning_off_fails_what_waits() {
        let b = Bridge::default();
        b.poll("c1", "t", Duration::ZERO);
        let mut p = b.submit("build", json!({}), "x").unwrap();
        b.close();
        assert!(p.answer.try_recv().unwrap().is_err());
        assert_eq!(
            b.submit("build", json!({}), "x").err().as_deref(),
            Some(NO_TAB)
        );
    }

    #[test]
    fn reads_what_the_tab_sends() {
        assert_eq!(
            parse_answer(br#"{"id":3,"ok":true,"result":{"a":1}}"#),
            Some((3, Ok(json!({ "a": 1 }))))
        );
        assert_eq!(
            parse_answer(br#"{"id":3,"ok":false,"error":"no"}"#),
            Some((3, Err("no".into())))
        );
        assert_eq!(parse_answer(br#"{"ok":true}"#), None);
        assert_eq!(
            parse_progress(br#"{"id":2,"message":"hi","progress":4}"#),
            Some((
                2,
                Progress {
                    message: "hi".into(),
                    progress: 4.0
                }
            ))
        );
        assert_eq!(tab_id(br#"{"tab":"ab-12"}"#).as_deref(), Some("ab-12"));
        for bad in [
            &br#"{"tab":""}"#[..],
            br#"{"tab":"a b"}"#,
            br#"{}"#,
            b"nope",
        ] {
            assert_eq!(tab_id(bad), None);
        }
        assert_eq!(
            poll_json(&Poll::Call {
                id: 1,
                tool: "build".into(),
                args: json!({}),
                caller: "c".into()
            }),
            json!({ "call": { "id": 1, "tool": "build", "args": {}, "caller": "c" } })
        );
        assert_eq!(poll_json(&Poll::Busy), json!({ "busy": true }));
    }
}
