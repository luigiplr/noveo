import { createElement, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ChevronRight from "lucide-react/icons/chevron-right";
import File from "lucide-react/icons/file";
import FileCode2 from "lucide-react/icons/file-code-corner";
import FileJson from "lucide-react/icons/file-braces";
import FilePlus2 from "lucide-react/icons/file-plus-corner";
import Folder from "lucide-react/icons/folder";
import FolderOpen from "lucide-react/icons/folder-open";
import Trash2 from "lucide-react/icons/trash";
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { exec, writeFile } from "@/linux";
import { fileChanged, filesForView, prefs, useFactory } from "@/ui/factory";
import { cn } from "@/ui/utils";
import type { EditorApi } from "./CodeEditor";
import { FileDots } from "./collab/People";
import { useFolderDrop } from "./FolderDrop";
import { NO_AUTOFILL } from "@/components/ui/input";
import { VersionsPane } from "./VersionsPane";
import { setEditorSide, useEditorSide, useHistoryRows } from "@/ui/checkpoints";
import { Spinner } from "@/components/ui/spinner";
import { StatusDot } from "@/components/ui/status-dot";

// Monaco is a few MB: it loads when the Files tab first opens, not with the page.
const CodeEditor = lazy(() => import("./CodeEditor"));

type Node = { name: string; path: string; children?: Node[] };

function tree(paths: string[]): Node[] {
  const root: Node = { name: "", path: "", children: [] };
  for (const p of paths) {
    let at = root;
    const parts = p.split("/");
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (i === parts.length - 1) at.children!.push({ name: part, path });
      else {
        let dir = at.children!.find((c) => c.children && c.name === part);
        if (!dir) at.children!.push((dir = { name: part, path, children: [] }));
        at = dir;
      }
    });
  }
  const sort = (n: Node[]): Node[] =>
    n.sort((a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)).map((x) => (x.children ? { ...x, children: sort(x.children) } : x));
  return sort(root.children!);
}

const iconFor = (name: string) => (/\.(jsx?|tsx?|mjs|css)$/.test(name) ? FileCode2 : name.endsWith(".json") ? FileJson : File);
const base = (p: string) => p.split("/").pop() ?? p;

/** The app's files in VS Code's editor: the live disk (editable), or a saved version (read-only). */
export function FilesPane({ active: shown }: { active: boolean }) {
  // The sidebar shows the files or the project's versions (VersionsPane).
  const side = useEditorSide();
  const active = shown && side === "files";
  const rev = useFactory((s) => s.filesRev);
  const viewing = useFactory((s) => s.viewing);
  const viewingTitle = useHistoryRows().find((r) => r.n === viewing)?.title;
  const linuxReady = useFactory((s) => s.linuxReady);
  const busy = useFactory((s) => s.busy);
  const readOnly = viewing !== null;
  const projectRev = useFactory((s) => s.projectRev);
  const projectId = useFactory((s) => s.projectId);
  const drop = useFolderDrop();

  const [files, setFiles] = useState<string[] | null>(null);
  const [tabs, setTabs] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [initial, setInitial] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());
  const [conflicts, setConflicts] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Set<string>>(() => new Set(["app"]));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const disk = useRef<Record<string, string>>({});
  const opened = useRef(false);
  const api = useRef<EditorApi | null>(null);
  const reader = useRef<(p: string) => Promise<string | null>>(async () => null);
  // The latest, for sync and the handlers.
  const dirtyRef = useRef(dirty);
  const tabsRef = useRef(tabs);
  useLayoutEffect(() => {
    dirtyRef.current = dirty;
    tabsRef.current = tabs;
  });

  const markDirty = (path: string, on: boolean) =>
    setDirty((d) => {
      if (d.has(path) === on) return d;
      const n = new Set(d);
      if (on) n.add(path); else n.delete(path);
      return n;
    });

  /** Reads the file list and the open files again; edits nobody saved are never overwritten. */
  const sync = useCallback(async () => {
    const f = await filesForView();
    reader.current = f.read;
    // The same list keeps its array, so the tree is not rebuilt and re-rendered every poll.
    setFiles((old) => (old && old.length === f.list.length && old.every((p, i) => p === f.list[i]) ? old : f.list));
    for (const path of tabsRef.current) {
      const text = await f.read(path);
      if (text === null || text === disk.current[path]) continue;
      if (dirtyRef.current.has(path)) {
        setConflicts((c) => (c[path] === text ? c : { ...c, [path]: text }));
      } else {
        disk.current[path] = text;
        api.current?.setText(path, text);
      }
    }
  }, []);

  // On first view, after every agent write, on a version switch, and every 2 s while visible.
  // The first load also runs with Versions in the sidebar: until it has, the pane shows only a
  // spinner, with no way to get to Files.
  const firstLoad = shown && files === null;
  useEffect(() => {
    if (!(active || firstLoad) || !linuxReady) return;
    // oxlint-disable-next-line react/set-state-in-effect -- sync sets state only after its first await
    void sync();
  }, [active, firstLoad, linuxReady, rev, viewing, sync]);
  useEffect(() => {
    if (!active || !linuxReady || readOnly) return;
    const t = setInterval(() => void sync(), busy ? 1000 : 2500);
    return () => clearInterval(t);
  }, [active, linuxReady, readOnly, busy, sync]);

  // A version or project switch shows other files: start over.
  useEffect(() => {
    opened.current = false;
    for (const p of tabsRef.current) api.current?.dispose(p);
    disk.current = {};
    // oxlint-disable-next-line react/set-state-in-effect -- starts over along with the editor models it disposes
    setTabs([]);
    setCurrent(null);
    setInitial({});
    setDirty(new Set());
    setConflicts({});
  }, [viewing, projectRev]);

  async function openFile(path: string) {
    setError(null);
    if (!tabsRef.current.includes(path)) {
      const text = (await reader.current(path)) ?? "";
      disk.current[path] = text;
      tabsRef.current = [...tabsRef.current, path];
      setInitial((i) => ({ ...i, [path]: text }));
      setTabs((t) => (t.includes(path) ? t : [...t, path]));
    }
    setCurrent(path);
  }

  // The open tabs come back after a reload (per project); otherwise app/page.jsx.
  const saveKey = `files.${projectId ?? "default"}`;
  useEffect(() => {
    if (opened.current || !files?.length || readOnly) return;
    opened.current = true;
    const saved = prefs.get<{ tabs: string[]; current: string | null }>(saveKey, { tabs: [], current: null });
    const keep = saved.tabs.filter((t) => files.includes(t));
    void (async () => {
      for (const t of keep) await openFile(t);
      const first = saved.current && keep.includes(saved.current) ? saved.current : keep[0] ?? (files.includes("app/page.jsx") ? "app/page.jsx" : files[0]!);
      await openFile(first);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);
  useEffect(() => {
    if (opened.current && !readOnly) prefs.set(saveKey, { tabs, current });
  }, [tabs, current, saveKey, readOnly]);

  function closeTab(path: string) {
    api.current?.dispose(path);
    delete disk.current[path];
    markDirty(path, false);
    setConflicts(({ [path]: _, ...rest }) => rest);
    setTabs((t) => {
      const n = t.filter((x) => x !== path);
      if (current === path) setCurrent(n[Math.max(0, t.indexOf(path) - 1)] ?? null);
      return n;
    });
  }

  async function save(path: string) {
    if (readOnly) return;
    const text = api.current?.getText(path);
    if (text == null) return;
    try {
      await writeFile(path, text);
      disk.current[path] = text;
      void import("@/plugins/hooks").then((h) => h.notifyHook("file:saved", { path }));
      markDirty(path, false);
      setConflicts(({ [path]: _, ...rest }) => rest);
      fileChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function takeDisk(path: string) {
    const text = conflicts[path];
    if (text === undefined) return;
    disk.current[path] = text;
    api.current?.setText(path, text);
    markDirty(path, false);
    setConflicts(({ [path]: _, ...rest }) => rest);
  }

  async function createFile(path: string) {
    path = path.trim().replace(/^\/+/, "");
    setCreating(false);
    if (!path || path.includes("..")) return;
    if (!files?.includes(path)) await writeFile(path, "");
    fileChanged();
    await sync();
    setOpen((o) => new Set([...o, ...path.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))]));
    await openFile(path);
  }

  async function removeFile(path: string) {
    await exec(`rm -f -- '${path.replace(/'/g, "'\\''")}'`, 10_000);
    closeTab(path);
    fileChanged();
    await sync();
  }

  const nodes = useMemo(() => tree(files ?? []), [files]);

  if (!linuxReady || files === null)
    return (
      <div className="grid h-full place-items-center text-xs text-muted-foreground">
        <span className="flex items-center gap-2"><Spinner /> {linuxReady ? "Loading files" : "Waiting for Linux"}</span>
      </div>
    );

  const switcher = <SideSwitch value={side} onChange={setEditorSide} />;
  if (side === "versions") return <VersionsPane active={shown} switcher={switcher} unsaved={dirty.size} />;

  const conflict = current ? conflicts[current] : undefined;
  return (
    <div className="relative flex h-full min-h-0" {...drop.props}>
      {drop.overlay}
      <div className="flex w-56 shrink-0 flex-col border-r">
        <div className="flex h-8 items-center gap-1 pr-1.5 pl-2">
          {switcher}
          {readOnly && <span className="ml-auto truncate pr-1 text-2xs text-muted-foreground">{viewingTitle}</span>}
          {!readOnly && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-xs" onClick={() => setCreating(true)} className="ml-auto text-muted-foreground hover:text-foreground" aria-label="New file">
                  <FilePlus2 className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>New file</TooltipContent>
            </Tooltip>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {creating && <NewFileRow onDone={createFile} onCancel={() => setCreating(false)} />}
          {nodes.map((n) => (
            <TreeNode key={n.path} node={n} depth={0} open={open} setOpen={setOpen} selected={current} dirty={dirty} onSelect={openFile} onDelete={readOnly ? undefined : removeFile} />
          ))}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        {tabs.length > 0 && (
          <div className="flex h-8 shrink-0 items-stretch overflow-x-auto border-b [scrollbar-width:none]">
            {tabs.map((t) => (
              <div
                key={t}
                title={t}
                className={cn(
                  "group flex shrink-0 cursor-default items-center gap-1.5 border-r pr-1.5 text-xs",
                  t === current ? "bg-term text-foreground shadow-[inset_0_-1px_0_var(--term-bg)]" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <button type="button"
                  onClick={() => setCurrent(t)}
                  onAuxClick={(e) => e.button === 1 && closeTab(t)}
                  aria-current={t === current ? "page" : undefined}
                  className="flex cursor-default items-center self-stretch pl-3 font-mono text-2xs"
                >
                  {base(t)}
                </button>
                <button type="button"
                  onClick={(e) => { e.stopPropagation(); closeTab(t); }}
                  className="grid size-4 place-items-center rounded hover:bg-accent"
                  aria-label={`Close ${t}`}
                >
                  {dirty.has(t) ? (
                    <span className="size-2 rounded-full bg-foreground/60 group-hover:hidden" />
                  ) : null}
                  <X className={cn("size-3", dirty.has(t) ? "hidden group-hover:block" : "opacity-0 group-hover:opacity-70", t === current && !dirty.has(t) && "opacity-60")} />
                </button>
              </div>
            ))}
            <div className="ml-auto flex shrink-0 items-center gap-2 px-3 font-mono text-2xs text-muted-foreground">
              {current && dirty.has(current) && !readOnly && <span>⌘S to save</span>}
              {current && <span className="max-w-64 truncate">{current}</span>}
            </div>
          </div>
        )}

        {conflict !== undefined && current && (
          <div className="flex items-center gap-3 border-b bg-warn/10 px-4 py-2 text-xs">
            <span className="min-w-0 flex-1"><span className="font-medium">{base(current)} changed on disk</span> <span className="text-muted-foreground">while you were editing.</span></span>
            <Button size="sm" variant="outline" className="h-6 px-2 text-xs" onClick={() => takeDisk(current)}>Use disk version</Button>
            <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => void save(current)}>Keep mine</Button>
          </div>
        )}
        {error && <div className="border-b bg-destructive/5 px-4 py-2 text-xs text-destructive">{error}</div>}

        <div className="relative min-h-0 flex-1 bg-term">
          {current ? (
            <Suspense fallback={<EditorLoading />}>
              <CodeEditor
                path={current}
                text={initial[current] ?? ""}
                readOnly={readOnly}
                onReady={(a) => { api.current = a; }}
                onChange={(p, value) => markDirty(p, value !== disk.current[p])}
                onSave={(p) => void save(p)}
              />
            </Suspense>
          ) : (
            <div className="grid h-full place-items-center text-xs text-muted-foreground">Pick a file.</div>
          )}
        </div>
      </div>
    </div>
  );
}

type Side = "files" | "versions";

function SideSwitch({ value, onChange }: { value: Side; onChange: (s: Side) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="tablist">
      {(["files", "versions"] as const).map((s) => (
        <button type="button"
          key={s}
          role="tab"
          aria-selected={value === s}
          onClick={() => onChange(s)}
          className={cn("h-6 rounded px-2 text-xs", value === s ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {s === "files" ? "Files" : "Versions"}
        </button>
      ))}
    </div>
  );
}

function EditorLoading() {
  return (
    <div className="grid h-full place-items-center text-xs text-muted-foreground">
      <span className="flex items-center gap-2"><Spinner /> Loading editor</span>
    </div>
  );
}

function NewFileRow({ onDone, onCancel }: { onDone: (p: string) => void; onCancel: () => void }) {
  return (
    <div className="px-2 py-1">
      <input
        {...NO_AUTOFILL}
        autoFocus
        placeholder="app/about/page.jsx"
        spellCheck={false}
        onKeyDown={(e) => {
          if (e.key === "Enter") onDone(e.currentTarget.value);
          if (e.key === "Escape") onCancel();
        }}
        onBlur={(e) => (e.currentTarget.value ? onDone(e.currentTarget.value) : onCancel())}
        className="h-6 w-full rounded border bg-background px-1.5 font-mono text-2xs outline-none focus:border-ring"
      />
    </div>
  );
}

function TreeNode({ node, depth, open, setOpen, selected, dirty, onSelect, onDelete }: {
  node: Node; depth: number; open: Set<string>; setOpen: (s: Set<string>) => void; selected: string | null; dirty: Set<string>;
  onSelect: (p: string) => void; onDelete?: (p: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (node.children) {
    const isOpen = open.has(node.path);
    const Icon = isOpen ? FolderOpen : Folder;
    return (
      <>
        <button type="button"
          style={{ paddingLeft: 8 + depth * 12 }}
          onClick={() => { const n = new Set(open); if (isOpen) n.delete(node.path); else n.add(node.path); setOpen(n); }}
          className="flex w-full items-center gap-1.5 py-[3px] pr-2 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ChevronRight className={cn("size-3 shrink-0 transition-transform", isOpen && "rotate-90")} />
          <Icon className="size-3.5 shrink-0" />
          <span className="truncate">{node.name}</span>
        </button>
        {isOpen && node.children.map((c) => (
          <TreeNode key={c.path} node={c} depth={depth + 1} open={open} setOpen={setOpen} selected={selected} dirty={dirty} onSelect={onSelect} onDelete={onDelete} />
        ))}
      </>
    );
  }
  return (
    <div
      onMouseLeave={() => setConfirm(false)}
      className={cn(
        "group flex w-full cursor-default items-center gap-1.5 pr-1.5 text-xs hover:bg-accent",
        selected === node.path ? "bg-accent text-foreground" : "text-muted-foreground",
      )}
    >
      <button type="button"
        style={{ paddingLeft: 8 + depth * 12 + 18 }}
        onClick={() => onSelect(node.path)}
        aria-current={selected === node.path ? "true" : undefined}
        className="flex min-w-0 flex-1 cursor-default items-center gap-1.5 py-[3px] text-left"
      >
        {createElement(iconFor(node.name), { className: "size-3.5 shrink-0" })}
        <span className="min-w-0 flex-1 truncate">{node.name}</span>
      </button>
      {dirty.has(node.path) && <StatusDot tone="dirty" />}
      <FileDots path={node.path} />
      {onDelete && (
        <button type="button"
          onClick={(e) => { e.stopPropagation(); if (confirm) onDelete(node.path); else setConfirm(true); }}
          className={cn("shrink-0 rounded px-1 text-2xs hover:bg-background", confirm ? "text-destructive" : "hidden text-muted-foreground group-hover:block")}
          aria-label={confirm ? `Confirm deleting ${node.path}` : `Delete ${node.path}`}
        >
          {confirm ? "Delete?" : <Trash2 className="size-3" />}
        </button>
      )}
    </div>
  );
}
