// Native workspace access for the software factory. A paired browser cannot grant itself access:
// /host/setup opens this app's folder picker, then a native confirmation. Grants belong to one
// pairing and live only for this Relay process. File APIs stay below the picked folder; commands
// run there with the user's normal account permissions (the confirmation says they are not sandboxed).
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const MAX_READ: usize = 2 * 1024 * 1024;
const MAX_OUTPUT: usize = 1024 * 1024;
const MAX_FILES: usize = 5000;
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_TIMEOUT: Duration = Duration::from_secs(600);

#[derive(Clone)]
struct Grant {
    root: PathBuf,
}

#[derive(Default)]
struct Inner {
    app: Option<AppHandle>,
    grants: HashMap<String, Grant>,
}

struct Running {
    child: Mutex<Child>,
    cancelled: AtomicBool,
}

/// State shared by the loopback server and the Tauri app. The app handle is attached in setup,
/// after RelayState starts its server; host calls before then simply report that setup is unavailable.
pub struct HostState {
    inner: Mutex<Inner>,
    setup: Mutex<()>,
    running: Mutex<HashMap<String, Arc<Running>>>,
    pending_cancel: Mutex<HashSet<String>>,
    // Revocation invalidates native dialogs and process starts that are already in flight.
    generation: AtomicU64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostStatus {
    pub granted: bool,
    pub workspace: Option<String>,
}

#[derive(Deserialize)]
struct PathRequest {
    path: Option<String>,
}

#[derive(Deserialize)]
struct WriteRequest {
    path: String,
    content: String,
}

#[derive(Deserialize)]
struct RunRequest {
    id: String,
    command: String,
    timeout_ms: Option<u64>,
}

#[derive(Deserialize)]
struct CancelRequest {
    id: String,
}

impl Default for HostState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner::default()),
            setup: Mutex::new(()),
            running: Mutex::new(HashMap::new()),
            pending_cancel: Mutex::new(HashSet::new()),
            generation: AtomicU64::new(0),
        }
    }
}

impl HostState {
    pub fn attach(&self, app: AppHandle) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.app = Some(app);
        }
    }

    pub fn status(&self, client: &str) -> HostStatus {
        let workspace = self.inner.lock().ok().and_then(|inner| {
            inner
                .grants
                .get(client)
                .map(|g| g.root.to_string_lossy().to_string())
        });
        HostStatus {
            granted: workspace.is_some(),
            workspace,
        }
    }

    pub fn status_json(&self, client: &str) -> Value {
        serde_json::to_value(self.status(client)).unwrap_or_else(|_| json!({ "granted": false }))
    }

    /// The two native prompts are the authorization boundary. In particular, the request body
    /// contains no path for the page to supply and no boolean with which to approve commands.
    fn authorize(&self, client: &str) -> Result<Value, (u16, String)> {
        let _one = self
            .setup
            .lock()
            .map_err(|_| internal("setup lock poisoned"))?;
        let generation = self.generation.load(Ordering::SeqCst);
        let app = self
            .inner
            .lock()
            .map_err(|_| internal("host lock poisoned"))?
            .app
            .clone()
            .ok_or((503, "The desktop app is still starting.".into()))?;
        let picked = app
            .dialog()
            .file()
            .set_title("Choose a workspace for Noveo")
            .blocking_pick_folder();
        let Some(picked) = picked else {
            return Ok(self.status_json(client));
        };
        let path = picked
            .into_path()
            .map_err(|_| bad("Choose a local folder."))?;
        let root = std::fs::canonicalize(&path)
            .map_err(|e| bad(format!("Couldn't open that folder: {e}")))?;
        if !root.is_dir() {
            return Err(bad("Choose a folder, not a file."));
        }
        let shown = root.to_string_lossy();
        let allowed = app.dialog()
            .message(format!("Allow Noveo to edit files and run commands in:\n{shown}\n\nCommands use your normal account and can reach the rest of this computer. File tools stay in this folder."))
            .title("Allow this workspace?")
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Allow workspace".into(), "Cancel".into()))
            .blocking_show();
        if allowed && generation == self.generation.load(Ordering::SeqCst) {
            self.inner
                .lock()
                .map_err(|_| internal("host lock poisoned"))?
                .grants
                .insert(client.into(), Grant { root });
        }
        Ok(self.status_json(client))
    }

    fn revoke(&self, client: &str) -> Result<Value, (u16, String)> {
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.inner
            .lock()
            .map_err(|_| internal("host lock poisoned"))?
            .grants
            .remove(client);
        let ids: Vec<String> = self
            .running
            .lock()
            .map_err(|_| internal("process lock poisoned"))?
            .keys()
            .filter(|id| id.starts_with(&format!("{client}:")))
            .cloned()
            .collect();
        for id in ids {
            self.stop(&id);
        }
        Ok(json!({ "granted": false }))
    }

    fn grant(&self, client: &str) -> Result<Grant, (u16, String)> {
        self.inner
            .lock()
            .map_err(|_| internal("host lock poisoned"))?
            .grants
            .get(client)
            .cloned()
            .ok_or((
                403,
                "Choose and allow a workspace in Settings → Workspace first.".into(),
            ))
    }

    fn list(&self, client: &str, body: &[u8]) -> Result<Value, (u16, String)> {
        let grant = self.grant(client)?;
        let request: PathRequest = parse(body)?;
        let base = existing(&grant.root, request.path.as_deref().unwrap_or(""))?;
        if !base.is_dir() {
            return Err(bad("That path isn't a folder."));
        }
        let mut files = Vec::new();
        let mut dirs = vec![base];
        let mut truncated = false;
        while let Some(dir) = dirs.pop() {
            let entries = std::fs::read_dir(&dir)
                .map_err(|e| bad(format!("Couldn't list the folder: {e}")))?;
            for entry in entries {
                let entry = entry.map_err(|e| bad(e.to_string()))?;
                let path = entry.path();
                let kind = entry.file_type().map_err(|e| bad(e.to_string()))?;
                if kind.is_symlink() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if kind.is_dir() {
                    if !skipped_dir(&name) {
                        dirs.push(path);
                    }
                    continue;
                }
                if !kind.is_file() || secret_file(&name) {
                    continue;
                }
                let relative = path
                    .strip_prefix(&grant.root)
                    .map_err(|_| bad("The file is outside the workspace."))?;
                files.push(relative.to_string_lossy().replace('\\', "/"));
                if files.len() >= MAX_FILES {
                    truncated = true;
                    break;
                }
            }
            if truncated {
                break;
            }
        }
        files.sort();
        Ok(json!({ "files": files, "truncated": truncated }))
    }

    fn read(&self, client: &str, body: &[u8]) -> Result<Value, (u16, String)> {
        let grant = self.grant(client)?;
        let request: PathRequest = parse(body)?;
        let path = existing(&grant.root, request.path.as_deref().unwrap_or(""))?;
        let meta = std::fs::metadata(&path).map_err(|e| bad(e.to_string()))?;
        if !meta.is_file() {
            return Err(bad("That path isn't a file."));
        }
        if meta.len() > MAX_READ as u64 {
            return Err((413, format!("Files are limited to {MAX_READ} bytes.")));
        }
        let bytes = std::fs::read(&path).map_err(|e| bad(e.to_string()))?;
        let content = String::from_utf8(bytes).map_err(|_| bad("That file isn't UTF-8 text."))?;
        Ok(json!({ "content": content }))
    }

    fn write(&self, client: &str, body: &[u8]) -> Result<Value, (u16, String)> {
        let grant = self.grant(client)?;
        let request: WriteRequest = parse(body)?;
        let relative = relative(&request.path)?;
        if relative.as_os_str().is_empty() {
            return Err(bad("Pass a file path."));
        }
        let target = grant.root.join(relative);
        let parent = target.parent().ok_or_else(|| bad("Pass a file path."))?;
        // Check the existing ancestor before creating anything, then the canonical parent after:
        // a symlink in the workspace can't turn a write into one outside the grant.
        check_ancestor(&grant.root, parent)?;
        std::fs::create_dir_all(parent).map_err(|e| bad(e.to_string()))?;
        let parent = std::fs::canonicalize(parent).map_err(|e| bad(e.to_string()))?;
        if !parent.starts_with(&grant.root) {
            return Err((403, "Paths stay inside the workspace.".into()));
        }
        let target = parent.join(target.file_name().ok_or_else(|| bad("Pass a file path."))?);
        let temp = parent.join(format!(".noveo-write-{}", uuid::Uuid::new_v4().simple()));
        {
            use std::io::Write as _;
            let mut file = std::fs::File::create(&temp).map_err(|e| bad(e.to_string()))?;
            file.write_all(request.content.as_bytes())
                .map_err(|e| bad(e.to_string()))?;
            file.sync_all().map_err(|e| bad(e.to_string()))?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt as _;
            let _ = std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o644));
        }
        if let Err(error) = std::fs::rename(&temp, &target) {
            let _ = std::fs::remove_file(&temp);
            return Err(bad(error.to_string()));
        }
        Ok(json!({ "bytes": request.content.len() }))
    }

    fn run(&self, client: &str, body: &[u8]) -> Result<Value, (u16, String)> {
        let generation = self.generation.load(Ordering::SeqCst);
        let grant = self.grant(client)?;
        let request: RunRequest = parse(body)?;
        if request.id.is_empty() || request.id.len() > 100 || request.command.trim().is_empty() {
            return Err(bad("Pass an id and a command."));
        }
        if request.command.len() > 100_000 {
            return Err((413, "The command is too long.".into()));
        }
        let key = format!("{client}:{}", request.id);
        if self
            .pending_cancel
            .lock()
            .map_err(|_| internal("cancel lock poisoned"))?
            .remove(&key)
        {
            return Ok(
                json!({ "code": 130, "output": "", "note": "[cancelled]", "timedOut": false }),
            );
        }
        let timeout = Duration::from_millis(
            request
                .timeout_ms
                .unwrap_or(DEFAULT_TIMEOUT.as_millis() as u64),
        )
        .clamp(Duration::from_secs(1), MAX_TIMEOUT);
        let mut command = shell(&request.command);
        let mut child = command
            .current_dir(&grant.root)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| bad(format!("Couldn't start the command: {e}")))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| internal("no command stdout"))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| internal("no command stderr"))?;
        let running = Arc::new(Running {
            child: Mutex::new(child),
            cancelled: AtomicBool::new(false),
        });
        self.running
            .lock()
            .map_err(|_| internal("process lock poisoned"))?
            .insert(key.clone(), running.clone());
        // Cancel can overtake the run request because each host call has its own thread. A
        // revocation can too: in that case don't leave the just-spawned process behind.
        let cancelled_early = self
            .pending_cancel
            .lock()
            .map_err(|_| internal("cancel lock poisoned"))?
            .remove(&key);
        if cancelled_early || generation != self.generation.load(Ordering::SeqCst) {
            running.cancelled.store(true, Ordering::Relaxed);
            terminate(&running);
        }
        let out = std::thread::spawn(move || read_capped(stdout));
        let err = std::thread::spawn(move || read_capped(stderr));
        let started = Instant::now();
        let mut timed_out = false;
        let status = loop {
            if let Some(status) = running
                .child
                .lock()
                .map_err(|_| internal("process lock poisoned"))?
                .try_wait()
                .map_err(|e| bad(e.to_string()))?
            {
                break Some(status);
            }
            if started.elapsed() >= timeout {
                timed_out = true;
                terminate(&running);
                break running
                    .child
                    .lock()
                    .map_err(|_| internal("process lock poisoned"))?
                    .wait()
                    .map_err(|e| bad(e.to_string()))
                    .ok();
            }
            std::thread::sleep(Duration::from_millis(40));
        };
        let stdout = out
            .join()
            .unwrap_or_else(|_| "Couldn't read command output.".into());
        let stderr = err
            .join()
            .unwrap_or_else(|_| "Couldn't read command error output.".into());
        self.running
            .lock()
            .map_err(|_| internal("process lock poisoned"))?
            .remove(&key);
        self.pending_cancel
            .lock()
            .map_err(|_| internal("cancel lock poisoned"))?
            .remove(&key);
        let cancelled = running.cancelled.load(Ordering::Relaxed);
        let code = if cancelled {
            Some(130)
        } else {
            status.and_then(|s| s.code())
        };
        let note = if cancelled {
            "[cancelled]".into()
        } else if timed_out {
            format!("[stopped after {} s]", timeout.as_secs())
        } else {
            format!(
                "[exit {}]",
                code.map_or_else(|| "unknown".into(), |c| c.to_string())
            )
        };
        Ok(
            json!({ "code": code, "output": limit_output(format!("{stdout}{stderr}")), "note": note, "timedOut": timed_out }),
        )
    }

    fn cancel(&self, client: &str, body: &[u8]) -> Result<Value, (u16, String)> {
        // Authorization is still required, so a revoked grant cannot leave a process running.
        let _ = self.grant(client)?;
        let request: CancelRequest = parse(body)?;
        let key = format!("{client}:{}", request.id);
        let found = self
            .running
            .lock()
            .map_err(|_| internal("process lock poisoned"))?
            .contains_key(&key);
        if found {
            self.stop(&key);
        } else {
            let mut pending = self
                .pending_cancel
                .lock()
                .map_err(|_| internal("cancel lock poisoned"))?;
            if pending.len() >= 1024 {
                pending.clear();
            }
            pending.insert(key);
        }
        Ok(json!({ "cancelled": true }))
    }

    fn stop(&self, key: &str) {
        let running = self.running.lock().ok().and_then(|r| r.get(key).cloned());
        if let Some(running) = running {
            running.cancelled.store(true, Ordering::Relaxed);
            terminate(&running);
        }
    }

    /// Stopping or quitting Relay ends every grant and every process it started.
    pub fn revoke_all(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
        if let Ok(mut inner) = self.inner.lock() {
            inner.grants.clear();
        }
        let ids = self
            .running
            .lock()
            .map(|running| running.keys().cloned().collect::<Vec<_>>())
            .unwrap_or_default();
        for id in ids {
            self.stop(&id);
        }
    }

    /// A native yes or no from this app, for a choice a page mustn't make by itself (src/agents.rs
    /// asks before a new agent token). One prompt at a time, like the workspace's.
    pub fn confirm(
        &self,
        title: &str,
        message: String,
        allow: &str,
    ) -> Result<bool, (u16, String)> {
        let _one = self
            .setup
            .lock()
            .map_err(|_| internal("setup lock poisoned"))?;
        let app = self
            .inner
            .lock()
            .map_err(|_| internal("host lock poisoned"))?
            .app
            .clone()
            .ok_or((503, "The desktop app is still starting.".into()))?;
        Ok(app
            .dialog()
            .message(message)
            .title(title)
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(
                allow.into(),
                "Cancel".into(),
            ))
            .blocking_show())
    }

    /// One signed loopback request. The route is already authenticated and runs on its own thread,
    /// so a folder picker or command doesn't stop /health or /host/cancel from being answered.
    pub fn handle(&self, client: &str, path: &str, body: &[u8]) -> Result<Value, (u16, String)> {
        match path {
            "/host/setup" => self.authorize(client),
            "/host/revoke" => self.revoke(client),
            "/host/list" => self.list(client, body),
            "/host/read" => self.read(client, body),
            "/host/write" => self.write(client, body),
            "/host/run" => self.run(client, body),
            "/host/cancel" => self.cancel(client, body),
            _ => Err((404, "not found".into())),
        }
    }
}

fn bad(message: impl Into<String>) -> (u16, String) {
    (400, message.into())
}
fn internal(message: &str) -> (u16, String) {
    (500, message.into())
}
fn parse<T: for<'a> Deserialize<'a>>(body: &[u8]) -> Result<T, (u16, String)> {
    serde_json::from_slice(body).map_err(|_| bad("invalid request"))
}

fn relative(path: &str) -> Result<PathBuf, (u16, String)> {
    if path.contains('\0') {
        return Err(bad("Invalid path."));
    }
    let mut out = PathBuf::new();
    for part in Path::new(path).components() {
        match part {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return Err((403, "Paths stay inside the workspace.".into())),
        }
    }
    Ok(out)
}

fn existing(root: &Path, path: &str) -> Result<PathBuf, (u16, String)> {
    let candidate = root.join(relative(path)?);
    let canonical = std::fs::canonicalize(candidate).map_err(|e| bad(e.to_string()))?;
    if !canonical.starts_with(root) {
        return Err((403, "Paths stay inside the workspace.".into()));
    }
    Ok(canonical)
}

fn check_ancestor(root: &Path, mut path: &Path) -> Result<(), (u16, String)> {
    while !path.exists() {
        path = path.parent().ok_or_else(|| bad("Invalid path."))?;
    }
    let ancestor = std::fs::canonicalize(path).map_err(|e| bad(e.to_string()))?;
    if !ancestor.starts_with(root) {
        return Err((403, "Paths stay inside the workspace.".into()));
    }
    Ok(())
}

fn skipped_dir(name: &str) -> bool {
    matches!(
        name,
        ".git" | "node_modules" | ".next" | "dist" | "target" | ".turbo"
    )
}
fn secret_file(name: &str) -> bool {
    (name.starts_with(".env") || name == ".env")
        && (name == ".env.local"
            || name
                .strip_prefix(".env")
                .is_some_and(|s| s.ends_with(".local")))
}

fn read_capped<R: Read>(mut reader: R) -> String {
    let mut kept = Vec::new();
    let mut buffer = [0u8; 16 * 1024];
    loop {
        match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => {
                if kept.len() < MAX_OUTPUT {
                    kept.extend_from_slice(&buffer[..n.min(MAX_OUTPUT - kept.len())]);
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&kept).into_owned()
}

fn limit_output(mut output: String) -> String {
    if output.len() <= 20_000 {
        return output;
    }
    let mut head = 4000;
    while !output.is_char_boundary(head) {
        head += 1;
    }
    let mut tail = output.len() - 16_000;
    while !output.is_char_boundary(tail) {
        tail += 1;
    }
    output.replace_range(head..tail, "…\n");
    output
}

fn shell(command: &str) -> Command {
    #[cfg(windows)]
    let shell = {
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-Command", command]);
        c
    };
    #[cfg(not(windows))]
    let shell = {
        let mut c = Command::new("sh");
        c.args(["-lc", command]);
        // A process group lets Stop cancel children started by the shell too.
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt as _;
            c.process_group(0);
        }
        c
    };
    shell
}

fn terminate(running: &Running) {
    let Ok(mut child) = running.child.lock() else {
        return;
    };
    #[cfg(unix)]
    {
        // The shell leads its own process group (shell above). Kill the whole group, not just
        // the shell, so Stop cannot leave builds or servers running behind it.
        unsafe {
            libc::kill(-(child.id() as i32), libc::SIGKILL);
        }
    }
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill.exe")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state() -> (HostState, PathBuf) {
        let root =
            std::env::temp_dir().join(format!("noveo-host-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&root).unwrap();
        let root = std::fs::canonicalize(root).unwrap();
        let state = HostState::default();
        state
            .inner
            .lock()
            .unwrap()
            .grants
            .insert("test".into(), Grant { root: root.clone() });
        (state, root)
    }

    #[test]
    fn paths_cannot_leave_the_workspace() {
        let (state, root) = state();
        std::fs::write(root.join("ok.txt"), "inside").unwrap();
        assert!(state.read("test", br#"{"path":"ok.txt"}"#).is_ok());
        for path in ["../outside", "/etc/passwd", "a/../../outside"] {
            assert!(
                state
                    .read("test", format!(r#"{{"path":"{path}"}}"#).as_bytes())
                    .is_err(),
                "accepted {path}"
            );
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn grants_are_per_browser_and_revocable() {
        let (state, root) = state();
        assert!(state.status("test").granted);
        assert!(!state.status("other").granted);
        assert!(state.read("other", br#"{"path":"."}"#).is_err());
        state.revoke("test").unwrap();
        assert!(!state.status("test").granted);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn writes_atomically_and_lists_without_dependencies_or_secrets() {
        let (state, root) = state();
        state
            .write("test", br#"{"path":"src/new.txt","content":"hello"}"#)
            .unwrap();
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::write(root.join("node_modules/pkg/no.txt"), "no").unwrap();
        std::fs::write(root.join(".env.local"), "secret").unwrap();
        assert_eq!(
            std::fs::read_to_string(root.join("src/new.txt")).unwrap(),
            "hello"
        );
        let listed = state.list("test", b"{}").unwrap();
        assert_eq!(listed["files"], json!(["src/new.txt"]));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn existing_symlinks_cannot_escape() {
        use std::os::unix::fs::symlink;
        let (state, root) = state();
        let outside =
            std::env::temp_dir().join(format!("noveo-outside-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "outside").unwrap();
        symlink(&outside, root.join("link")).unwrap();
        assert!(
            state
                .read("test", br#"{"path":"link/secret.txt"}"#)
                .is_err()
        );
        assert!(
            state
                .write("test", br#"{"path":"link/new.txt","content":"no"}"#)
                .is_err()
        );
        std::fs::remove_dir_all(root).unwrap();
        std::fs::remove_dir_all(outside).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn runs_in_the_workspace_and_cancels() {
        let (state, root) = state();
        let result = state
            .run("test", br#"{"id":"pwd","command":"pwd"}"#)
            .unwrap();
        assert_eq!(result["code"], 0);
        assert!(
            result["output"]
                .as_str()
                .unwrap()
                .contains(root.to_string_lossy().as_ref())
        );
        let running = Arc::new(state);
        let other = running.clone();
        let task = std::thread::spawn(move || {
            other
                .run("test", br#"{"id":"sleep","command":"sleep 30"}"#)
                .unwrap()
        });
        std::thread::sleep(Duration::from_millis(150));
        running.cancel("test", br#"{"id":"sleep"}"#).unwrap();
        let result = task.join().unwrap();
        assert_eq!(result["code"], 130);
        // Cancel can win the race and arrive before /host/run has spawned anything.
        running.cancel("test", br#"{"id":"early"}"#).unwrap();
        let early = running
            .run("test", br#"{"id":"early","command":"sleep 30"}"#)
            .unwrap();
        assert_eq!(early["code"], 130);
        std::fs::remove_dir_all(root).unwrap();
    }
}
