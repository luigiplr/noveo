// Settings → Connections: the visitor's own MCP servers (src/mcp/userServers.ts). Each has an
// address and, if it needs one, a token or a sign-in; a switch turns it on for the agent.
// Everything is saved in this browser only. Docs servers that fit the open project's kind
// (src/targets.ts) are suggested above the list until they're added; the ones that need no
// account are added on their own when a project of that kind first chats (src/mcp/kindConnections.ts).
import { useEffect, useState, useSyncExternalStore } from "react";
import Check from "lucide-react/icons/check";
import LogIn from "lucide-react/icons/log-in";
import Plus from "lucide-react/icons/plus";
import Trash2 from "lucide-react/icons/trash";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { SecretInput } from "@/components/ui/secret-input";
import { Segmented } from "@/components/ui/segmented";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { PageHeader } from "@/components/ui/page-header";
import {
  addServer, checkUrl, loadServers, onServersChange, removeServer, signedIn, signIn, signOut, testServer, updateServer,
  type UserServer,
} from "@/mcp/userServers";
import { Spinner } from "@/components/ui/spinner";
import { useFactory } from "@/ui/factory";
import { targetOf, type SuggestedConnection } from "@/targets";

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
      <PageHeader
        title={embedded ? undefined : "Connections"}
        description="Services the agent can use, like your issue tracker or docs. Saved in this browser."
        actions={!adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> Add
          </Button>
        )}
      />
      {adding && <AddForm onDone={() => setAdding(false)} />}
      <Suggested servers={servers} />
      {servers.length ? (
        <ul className="divide-y rounded-lg border">
          {servers.map((s) => <Row key={s.id} s={s} />)}
        </ul>
      ) : (
        !adding && <Empty className="border"><EmptyDescription>No connections yet.</EmptyDescription></Empty>
      )}
    </div>
  );
}

/** The open project's kind's docs servers that aren't added yet. */
function Suggested({ servers }: { servers: UserServer[] }) {
  const kind = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind);
  const added = new Set(servers.map((s) => s.url.replace(/\/+$/, "")));
  const list = targetOf(kind).connections.filter((c) => !added.has(c.url));
  if (!list.length) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-2xs font-medium tracking-wide text-muted-foreground uppercase">Suggested</h3>
      <ul className="divide-y rounded-lg border">
        {list.map((c) => <SuggestedRow key={c.url} c={c} />)}
      </ul>
    </div>
  );
}

function SuggestedRow({ c }: { c: SuggestedConnection }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await addServer({ name: c.name, url: c.url, auth: c.auth, enabled: true });
      // A sign-in needs the popup, opened inside this click.
      if (c.auth === "oauth") await signIn(s.id);
      else {
        const r = await testServer(s).catch((e) => { throw new Error(`Added, but it didn't answer: ${(e as Error).message}`); });
        toast.success(`${s.name} is connected, with ${r.tools.length} tool${r.tools.length === 1 ? "" : "s"}`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-ui font-medium">{c.name}</p>
        <p className="truncate text-xs text-muted-foreground">{c.hint}</p>
        {error && <p className="mt-0.5 line-clamp-2 text-xs text-destructive">{error}</p>}
      </div>
      <Button size="sm" variant="outline" className="h-7" onClick={() => void add()} disabled={busy}>
        {busy ? <Spinner /> : c.auth === "oauth" ? <LogIn className="size-3.5" /> : <Plus className="size-3.5" />}
        {c.auth === "oauth" ? "Add and sign in" : "Add"}
      </Button>
    </li>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [auth, setAuth] = useState<Auth>("none");
  const [token, setToken] = useState("");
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
        toast.success(`${s.name} is connected, with ${r.tools.length} tool${r.tools.length === 1 ? "" : "s"}`);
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
        <Field>
          <FieldLabel htmlFor="mcp-name">Name</FieldLabel>
          <Input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Linear" autoComplete="off" />
        </Field>
        <Field>
          <FieldLabel htmlFor="mcp-url">Address</FieldLabel>
          <Input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" autoComplete="off" spellCheck={false} aria-invalid={!!urlError} className="font-mono text-ui" />
        </Field>
      </div>
      <Field>
        <FieldLabel>Access</FieldLabel>
        <Segmented aria-label="Access" value={auth} onValueChange={setAuth} options={AUTHS.map((a) => ({ value: a.id, label: a.label }))} />
      </Field>
      {auth === "bearer" && (
        <Field>
          <FieldLabel htmlFor="mcp-token">Token</FieldLabel>
          <SecretInput id="mcp-token" noun="token" value={token} onChange={(e) => setToken(e.target.value)} />
        </Field>
      )}
      {(error || urlError) && <FieldError>{error ?? urlError}</FieldError>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDone} disabled={busy}>Cancel</Button>
        <Button size="sm" onClick={() => void add()} disabled={busy || !url.trim() || !!urlError || (auth === "bearer" && !token.trim())}>
          {busy && <Spinner />}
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
        <p className="truncate text-ui font-medium">{s.name}</p>
        <p className="truncate font-mono text-2xs text-muted-foreground">{host}</p>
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
          {state.kind === "busy" ? <Spinner /> : "Check"}
        </Button>
        <Switch checked={s.enabled} onCheckedChange={(on) => void updateServer(s.id, { enabled: on })} aria-label={`Use ${s.name}`} />
        <Button size="icon" variant="ghost" className="size-7 text-muted-foreground hover:text-destructive" onClick={() => void removeServer(s.id)} aria-label={`Remove ${s.name}`}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
    </li>
  );
}
