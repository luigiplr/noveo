// Settings → Connections: the visitor's own MCP servers (src/mcp/userServers.ts). Each has an
// address and, if it needs one, a token or a sign-in; a switch turns it on for the agent.
// Everything is saved in this browser only.
import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, CircleAlert, Eye, EyeOff, Loader2, LogIn, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/ui/utils";
import {
  addServer, checkUrl, loadServers, onServersChange, removeServer, signedIn, signIn, signOut, testServer, updateServer,
  type UserServer,
} from "@/mcp/userServers";

type Auth = UserServer["auth"];
const AUTHS: { id: Auth; label: string }[] = [
  { id: "none", label: "None" },
  { id: "bearer", label: "Token" },
  { id: "oauth", label: "Sign in" },
];

// The list as React reads it: a copy kept here, refreshed on every change.
let cache: UserServer[] = [];
let version = 0;
const subs = new Set<() => void>();
const refresh = () => loadServers().then((l) => { cache = l; version++; for (const f of subs) f(); });
onServersChange(() => void refresh());
function useServers(): UserServer[] {
  useSyncExternalStore((l) => (subs.add(l), () => void subs.delete(l)), () => version);
  useEffect(() => { void refresh(); }, []);
  return cache;
}

export function ConnectionsSettings({ embedded = false }: { embedded?: boolean }) {
  const servers = useServers();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          {!embedded && <h2 className="text-[15px] font-medium tracking-tight">Connections</h2>}
          <p className="text-xs text-muted-foreground">Services the agent can use, like your issue tracker or docs. Saved in this browser.</p>
        </div>
        {!adding && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add
          </Button>
        )}
      </div>
      {adding && <AddForm onDone={() => setAdding(false)} />}
      {servers.length ? (
        <ul className="divide-y rounded-lg border">
          {servers.map((s) => <Row key={s.id} s={s} />)}
        </ul>
      ) : (
        !adding && <p className="rounded-lg border border-dashed px-4 py-6 text-center text-[13px] text-muted-foreground">No connections yet.</p>
      )}
    </div>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [auth, setAuth] = useState<Auth>("none");
  const [token, setToken] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const urlError = url.trim() ? checkUrl(url) : null;

  const add = async () => {
    const bad = checkUrl(url);
    if (bad) { setError(bad); return; }
    setBusy(true);
    setError(null);
    try {
      const s = await addServer({ name, url, auth, enabled: true, ...(auth === "bearer" ? { bearer: token.trim() } : {}) });
      // A sign-in needs the popup, opened inside this click: it starts at once.
      if (auth === "oauth") await signIn(s.id);
      else {
        const r = await testServer(s).catch((e) => { throw new Error(`Added, but it didn't answer: ${(e as Error).message}`); });
        toast(`${s.name} is connected, with ${r.tools.length} tool${r.tools.length === 1 ? "" : "s"}.`);
      }
      onDone();
    } catch (e) {
      setError((e as Error).message);
      if ((e as Error).message.startsWith("Added")) onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3.5 rounded-lg border bg-surface p-4">
      <div className="grid gap-3.5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mcp-name" className="text-[13px]">Name</Label>
          <Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Linear" autoComplete="off" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mcp-url" className="text-[13px]">Address</Label>
          <Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" autoComplete="off" spellCheck={false} aria-invalid={!!urlError} className="font-mono text-[13px]" />
        </div>
      </div>
      <div className="space-y-1.5">
        <Label className="text-[13px]">Access</Label>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
          {AUTHS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setAuth(a.id)}
              className={cn("h-8 rounded-md px-2 text-[13px] transition-colors", auth === a.id ? "bg-background text-foreground shadow-xs dark:bg-input/40" : "text-muted-foreground hover:text-foreground")}
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>
      {auth === "bearer" && (
        <div className="space-y-1.5">
          <Label htmlFor="mcp-token" className="text-[13px]">Token</Label>
          <div className="relative">
            <Input id="mcp-token" type={show ? "text" : "password"} value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false} className="pr-9 font-mono text-[13px]" />
            <button type="button" onClick={() => setShow((v) => !v)} className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={show ? "Hide token" : "Show token"}>
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>
      )}
      {(error || urlError) && <p className="flex items-center gap-1.5 text-xs text-destructive"><CircleAlert className="size-3 shrink-0" />{error ?? urlError}</p>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone} disabled={busy}>Cancel</Button>
        <Button size="sm" onClick={() => void add()} disabled={busy || !url.trim() || !!urlError || (auth === "bearer" && !token.trim())}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          {auth === "oauth" ? "Add and sign in" : "Add"}
        </Button>
      </div>
    </div>
  );
}

function Row({ s }: { s: UserServer }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "busy" } | { kind: "ok"; tools: number } | { kind: "error"; text: string }>({ kind: "idle" });
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => { if (s.auth === "oauth") void signedIn(s.id).then(setAuthed); }, [s.id, s.auth, s.oauth]);
  let host = s.url;
  try { host = new URL(s.url).host; } catch {}

  const test = async () => {
    setState({ kind: "busy" });
    try { setState({ kind: "ok", tools: (await testServer(s)).tools.length }); }
    catch (e) { setState({ kind: "error", text: (e as Error).message }); }
  };
  const login = async () => {
    setState({ kind: "busy" });
    try { await signIn(s.id); setAuthed(true); setState({ kind: "idle" }); }
    catch (e) { setState({ kind: "error", text: (e as Error).message }); }
  };

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium">{s.name}</p>
        <p className="truncate font-mono text-[11.5px] text-muted-foreground">{host}</p>
        {state.kind === "ok" && <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"><Check className="size-3 text-ok" />{state.tools} tool{state.tools === 1 ? "" : "s"}</p>}
        {state.kind === "error" && <p className="mt-0.5 line-clamp-2 text-xs text-destructive">{state.text}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {s.auth === "oauth" && authed === false && (
          <Button size="sm" variant="outline" className="h-7" onClick={() => void login()} disabled={state.kind === "busy"}><LogIn className="size-3.5" /> Sign in</Button>
        )}
        {s.auth === "oauth" && authed && (
          <Button size="sm" variant="ghost" className="h-7 text-muted-foreground" onClick={() => void signOut(s.id).then(() => setAuthed(false))}>Sign out</Button>
        )}
        <Button size="sm" variant="ghost" className="h-7 text-muted-foreground" onClick={() => void test()} disabled={state.kind === "busy"}>
          {state.kind === "busy" ? <Loader2 className="size-3.5 animate-spin" /> : "Check"}
        </Button>
        <Switch checked={s.enabled} onCheckedChange={(on) => void updateServer(s.id, { enabled: on })} aria-label={`Use ${s.name}`} />
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => void removeServer(s.id)} aria-label={`Remove ${s.name}`}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </li>
  );
}
