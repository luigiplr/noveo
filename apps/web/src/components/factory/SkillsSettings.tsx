// Settings → Skills: the guides the agent can read (src/skillsCatalog.ts). Each one has a
// switch; added ones can be removed. More come from a GitHub link, a folder or .zip, or a
// small form (src/skillsImport.ts), with a look at the licence before they're added.
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import ArrowLeft from "lucide-react/icons/arrow-left";
import ArrowUpRight from "lucide-react/icons/arrow-up-right";
import ChevronDown from "lucide-react/icons/chevron-down";
import FileArchive from "lucide-react/icons/file-archive";
import FilePen from "lucide-react/icons/file-pen";
import FileText from "lucide-react/icons/file-text";
import FolderUp from "lucide-react/icons/folder-up";
import Trash2 from "lucide-react/icons/trash";
import TriangleAlert from "lucide-react/icons/triangle-exclamation-point";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { TextLink } from "@/components/ui/text-link";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  addUserSkill, listSkills, onSkillsChange, removeUserSkill, setSkillEnabled, skillText, skillsVersion, userSkillExists,
  type Skill, type UserSkill,
} from "@/skillsCatalog";
import type { Draft } from "@/skillsImport";
import { cn } from "@/ui/utils";
import { ProviderIcon } from "./ProviderIcon";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";

const CodeEditor = lazy(() => import("./CodeEditor"));
const loadImport = () => import("@/skillsImport");

type View =
  | { kind: "list" }
  | { kind: "github" }
  | { kind: "new" }
  | { kind: "preview"; draft: Draft; from: "github" | "upload" | "new" }
  | { kind: "read"; id: string };

function useSkills(): Skill[] {
  useSyncExternalStore(onSkillsChange, skillsVersion);
  return listSkills();
}

export function SkillsSettings({ embedded = false }: { embedded?: boolean }) {
  const [view, setView] = useState<View>({ kind: "list" });
  const back = () => setView({ kind: "list" });
  if (view.kind === "github") return <FromGithub onBack={back} onDraft={(draft) => setView({ kind: "preview", draft, from: "github" })} />;
  if (view.kind === "new") return <NewSkill onBack={back} onDone={back} />;
  if (view.kind === "preview") return <Preview draft={view.draft} from={view.from} onBack={back} onDone={back} />;
  if (view.kind === "read") return <Reader id={view.id} onBack={back} />;
  return <List onView={setView} embedded={embedded} />;
}

function Title({ children, note, onBack }: { children: React.ReactNode; note?: string; onBack?: () => void }) {
  return (
    <div className="flex items-start gap-2">
      {onBack && (
        <Button variant="ghost" size="icon" className="-ml-2 size-8 shrink-0" onClick={onBack} aria-label="Back to skills">
          <ArrowLeft className="size-4" />
        </Button>
      )}
      <div className="min-w-0 space-y-1">
        <h2 className={cn("text-title font-medium tracking-tight", onBack && "pt-1")}>{children}</h2>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
    </div>
  );
}

// --- the list ----------------------------------------------------------------------------------
function List({ onView, embedded }: { onView: (v: View) => void; embedded: boolean }) {
  const all = useSkills();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const skills = q ? all.filter((s) => `${s.name} ${s.description}`.toLowerCase().includes(q)) : all;
  const builtIn = skills.filter((s) => s.builtIn);
  const added = skills.filter((s) => !s.builtIn && s.source.kind !== "mcp");
  const fromPlugins = skills.filter((s) => s.source.kind === "mcp" && s.source.via === "extension");
  const fromConnections = skills.filter((s) => s.source.kind === "mcp" && s.source.via !== "extension");
  const on = all.filter((s) => s.enabled).length;

  async function upload(folder: boolean) {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: folder, accept: folder ? undefined : ".zip,.md" });
    if (folder) input.setAttribute("webkitdirectory", "");
    input.onchange = async () => {
      if (!input.files?.length) return;
      setError(null);
      setBusy(true);
      try {
        const draft = await (await loadImport()).fromFiles(input.files);
        onView({ kind: "preview", draft, from: "upload" });
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    };
    input.click();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {embedded ? (
          <p className="text-xs text-muted-foreground">Guides it reads when they fit the task. {on} of {all.length} on.</p>
        ) : <Title note="Guides the agent can read. Turn off what you don't want.">Skills</Title>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={busy}>
              {busy ? <Spinner /> : null}
              Add skill <ChevronDown className="size-3.5 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={() => onView({ kind: "github" })}><ProviderIcon id="github" className="size-3.5" /> From GitHub</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void upload(true)}><FolderUp className="size-4" /> Upload a folder</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void upload(false)}><FileArchive className="size-4" /> Upload a .zip or SKILL.md</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onView({ kind: "new" })}><FilePen className="size-4" /> Write a new one</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {error && <Problem text={error} />}
      {all.length > 6 && (
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a skill" aria-label="Find a skill" className="h-8 text-ui" />
      )}
      {q && !skills.length && <p className="py-6 text-center text-xs text-muted-foreground">No skill matches “{query.trim()}”.</p>}
      {builtIn.length > 0 && <Group label="Built in" skills={builtIn} onRead={(id) => onView({ kind: "read", id })} />}
      {q ? added.length > 0 && <Group label="Added" skills={added} onRead={(id) => onView({ kind: "read", id })} /> : added.length > 0 ? (
        <Group label="Added" skills={added} onRead={(id) => onView({ kind: "read", id })} />
      ) : (
        <div className="space-y-2">
          <p className="text-2xs font-medium text-muted-foreground">Added</p>
          <Empty className="border"><EmptyDescription>None yet. Add one from GitHub, upload one, or write your own.</EmptyDescription></Empty>
        </div>
      )}
      {fromPlugins.length > 0 && <Group label="From plugins" skills={fromPlugins} onRead={(id) => onView({ kind: "read", id })} />}
      {fromConnections.length > 0 && <Group label="From connections" skills={fromConnections} onRead={(id) => onView({ kind: "read", id })} />}
    </div>
  );
}

function Group({ label, skills, onRead }: { label: string; skills: Skill[]; onRead: (id: string) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-2xs font-medium text-muted-foreground">{label}</p>
      <ul className="divide-y rounded-lg border">
        {skills.map((s) => <Row key={s.id} skill={s} onRead={() => onRead(s.id)} />)}
      </ul>
    </div>
  );
}

function sourceOf(s: Skill): { label: string; url?: string } {
  switch (s.source.kind) {
    case "builtin": return { label: s.source.label, url: s.source.url };
    case "github": return { label: s.source.repo, url: s.source.url };
    case "upload": return { label: s.source.file };
    case "made": return { label: "Written here" };
    case "mcp": return { label: s.source.label };
  }
}

function Row({ skill: s, onRead }: { skill: Skill; onRead: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const src = sourceOf(s);
  const switchId = `skill-${s.id.replace("/", "-")}`;
  return (
    <li className={cn("flex items-center gap-3 px-3 py-2 transition-opacity", !s.enabled && "opacity-55")} data-skill={s.id}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-2">
          <button type="button" onClick={onRead} className="min-w-0 shrink-0 truncate text-left text-ui font-medium hover:underline hover:decoration-border hover:underline-offset-2">
            {s.name}
          </button>
          <p className="hidden min-w-0 items-center gap-x-1.5 truncate text-2xs text-muted-foreground sm:flex">
          {src.url ? (
            <a href={src.url} target="_blank" rel="noopener" className="inline-flex min-w-0 items-center gap-0.5 hover:text-foreground">
              <span className="truncate">{src.label}</span><ArrowUpRight className="size-3 shrink-0" />
            </a>
          ) : <span className="truncate">{src.label}</span>}
          <span aria-hidden>·</span>
          <span className="truncate">{s.license ?? "No licence stated"}</span>
          </p>
        </div>
        <p className="truncate text-xs text-muted-foreground" title={s.description}>{s.description || "No description."}</p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        {confirm ? (
          <>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setConfirm(false)}>Keep</Button>
            <Button variant="destructive" size="sm" className="h-7 px-2 text-xs" onClick={() => void removeUserSkill(s.name).then(() => toast.success(`Removed ${s.name}`))}>Remove</Button>
          </>
        ) : (
          <>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" onClick={onRead} aria-label={`Read ${s.name}`}>
              <FileText className="size-3.5" />
            </Button>
            {!s.builtIn && s.source.kind !== "mcp" && (
              <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" onClick={() => setConfirm(true)} aria-label={`Remove ${s.name}`}>
                <Trash2 className="size-3.5" />
              </Button>
            )}
            <Switch id={switchId} className="ml-1.5" checked={s.enabled} onCheckedChange={(on) => void setSkillEnabled(s.id, on)} aria-label={`${s.name} on`} />
          </>
        )}
      </div>
    </li>
  );
}

// --- reading one -------------------------------------------------------------------------------
function Reader({ id, onBack }: { id: string; onBack: () => void }) {
  const s = listSkills().find((x) => x.id === id);
  // A server's skill is read through its server (src/mcp/skillHub.ts); Noveo's are at hand.
  const served = s?.source.kind === "mcp";
  const [fetched, setFetched] = useState<string | null>(null);
  useEffect(() => {
    if (!served || !s) return;
    let live = true;
    void import("@/mcp/skillHub").then((m) => m.readSkill(s.uri)).then((t) => live && setFetched(t), (e: Error) => live && setFetched(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const text = served ? fetched : (skillText(id) ?? "");
  const spinner = <div className="grid h-full place-items-center"><Spinner className="size-4 text-muted-foreground" /></div>;
  return (
    <div className="space-y-3">
      <Title onBack={onBack} note={served ? s.uri : `~/.factory/skills/${id}/SKILL.md`}>{s?.name ?? id}</Title>
      <div className="h-[min(460px,62vh)] overflow-hidden rounded-lg border">
        {text === null ? spinner : <Suspense fallback={spinner}>
          <CodeEditor
            path={`.factory-skills/${id}/SKILL.md`}
            text={text}
            readOnly
            onChange={() => {}}
            onSave={() => {}}
            onReady={(api) => api.setText(`.factory-skills/${id}/SKILL.md`, text)}
          />
        </Suspense>}
      </div>
    </div>
  );
}

// --- adding ------------------------------------------------------------------------------------
function FromGithub({ onBack, onDraft }: { onBack: () => void; onDraft: (d: Draft) => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go(e: React.SubmitEvent) {
    e.preventDefault();
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      onDraft(await (await loadImport()).fromGithub(url));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={go} className="space-y-5">
      <Title onBack={onBack} note="A folder with a SKILL.md in it, or the SKILL.md itself.">From GitHub</Title>
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="skill-url">Link</FieldLabel>
        <Input
          id="skill-url"
          autoFocus
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://github.com/vercel-labs/agent-skills/tree/main/skills/…"
          spellCheck={false}
          autoComplete="off"
          className="font-mono text-xs"
          aria-invalid={!!error}
        />
        {error ? <FieldError>{error}</FieldError> : <FieldDescription>You'll see its licence before it's added.</FieldDescription>}
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>Cancel</Button>
        <Button type="submit" disabled={busy || !url.trim()}>{busy && <Spinner />}Fetch</Button>
      </div>
    </form>
  );
}

function Preview({ draft, from, onBack, onDone }: { draft: Draft; from: "github" | "upload" | "new"; onBack: () => void; onDone: () => void }) {
  const { skill, license, skipped } = draft;
  const exists = userSkillExists(skill.name);
  const needsOk = from === "github" && !license;
  const [anyway, setAnyway] = useState(false);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const files = Object.keys(skill.files).sort((a, b) => (a === "SKILL.md" ? -1 : b === "SKILL.md" ? 1 : a.localeCompare(b)));
  const blocked = (needsOk && !anyway) || (exists && !replace);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      await addUserSkill({ ...skill, license: license?.name ?? skill.license }, replace);
      toast.success(`Added ${skill.name}`);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Title onBack={onBack}>Add {skill.name}?</Title>
      <dl className="divide-y rounded-lg border text-ui">
        <Fact term="Description">{skill.description}</Fact>
        <Fact term="Licence">
          {license ? (
            <span>{license.name} <span className="text-muted-foreground">· from {license.from}</span></span>
          ) : (
            <span className="text-warn">None found</span>
          )}
        </Fact>
        {skill.source.kind === "github" && (
          <Fact term="Source">
            <TextLink href={skill.source.url} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 break-all">
              {skill.source.repo} at {skill.source.ref}<ArrowUpRight className="size-3 shrink-0" />
            </TextLink>
          </Fact>
        )}
        <Fact term={files.length === 1 ? "File" : `${files.length} files`}>
          <span className="font-mono text-xs break-all text-muted-foreground">{files.slice(0, 8).join(", ")}{files.length > 8 && `, and ${files.length - 8} more`}</span>
        </Fact>
      </dl>
      {skipped.length > 0 && <p className="text-xs text-muted-foreground">Left out {skipped.length} file{skipped.length === 1 ? "" : "s"} that aren't text.</p>}
      {needsOk && (
        <Choice id="skill-anyway" checked={anyway} onChange={setAnyway} warn
          text="This repository has no licence, so you may not have the right to use it."
          label="Add it anyway" />
      )}
      {exists && (
        <Choice id="skill-replace" checked={replace} onChange={setReplace}
          text={`You already have a skill called ${skill.name}.`}
          label="Replace it" />
      )}
      {error && <Problem text={error} />}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onBack}>Cancel</Button>
        <Button onClick={() => void add()} disabled={busy || blocked}>{busy && <Spinner />}Add skill</Button>
      </div>
    </div>
  );
}

function NewSkill({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  async function save(e: React.SubmitEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const skill: UserSkill = (await loadImport()).fromForm(name, description, body);
      if (userSkillExists(skill.name)) throw new Error(`You already have a skill called ${skill.name}.`);
      await addUserSkill(skill);
      toast.success(`Added ${skill.name}`);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save} className="space-y-5">
      <Title onBack={onBack} note="Write what the agent should do, in Markdown.">New skill</Title>
      <Field>
        <FieldLabel htmlFor="skill-name">Name</FieldLabel>
        <Input id="skill-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="brand-voice" spellCheck={false} autoComplete="off" className="font-mono text-xs" />
        <FieldDescription>Lowercase letters, digits and hyphens.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="skill-description">Description</FieldLabel>
        <Input id="skill-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="How we write headlines and buttons. For any copy on a page." autoComplete="off" />
        <FieldDescription>The agent reads this to decide when to open it.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="skill-body">Instructions</FieldLabel>
        <Textarea id="skill-body" ref={bodyRef} value={body} onChange={(e) => setBody(e.target.value)} placeholder={"# Brand voice\n\n- Short sentences.\n- Say what it does, not how it feels."} spellCheck={false} className="max-h-72 min-h-40 font-mono text-xs md:text-xs" />
      </Field>
      {error && <Problem text={error} />}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onBack}>Cancel</Button>
        <Button type="submit" disabled={busy || !name.trim() || !description.trim() || !body.trim()}>{busy && <Spinner />}Add skill</Button>
      </div>
    </form>
  );
}

// --- bits ----------------------------------------------------------------------------------------
function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 px-3 py-2 sm:grid-cols-[7rem_1fr] sm:gap-3">
      <dt className="text-xs text-muted-foreground sm:pt-px">{term}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

function Choice({ id, checked, onChange, text, label, warn }: { id: string; checked: boolean; onChange: (v: boolean) => void; text: string; label: string; warn?: boolean }) {
  return (
    <div className={cn("flex items-start gap-3 rounded-lg border px-3 py-2.5", warn && "border-warn/40 bg-warn/5")}>
      {warn && <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />}
      <p className="min-w-0 flex-1 text-xs">{text}</p>
      <div className="flex shrink-0 items-center gap-2">
        <Label htmlFor={id} className="text-xs">{label}</Label>
        <Switch id={id} checked={checked} onCheckedChange={onChange} />
      </div>
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
      <TriangleAlert className="mt-px size-3.5 shrink-0" /> {text}
    </p>
  );
}
