// Memory management, split by scope: Settings → Memory handles global memories; a project's
// details in All projects handles its own. Search, writes and cross-tab updates are local; only
// the explicitly labelled cleanup pass uses the selected model.
import { useEffect, useState, type ReactNode } from "react";
import Brain from "lucide-react/icons/brain";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Sparkles from "lucide-react/icons/sparkles";
import Trash2 from "lucide-react/icons/trash";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { PageHeader, SectionTitle } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MEMORY_CHARS, visibleMemories, type AgentMemory, type MemoryScope } from "@/agentMemory/core";
import { searchMemories } from "@/agentMemory/recall";
import { clearAgentMemories, editMemory, forgetMemory, saveMemory, setMemorySetting, useMemories } from "@/agentMemory/store";
import { getState } from "@/ui/factory";
import { routeOf } from "@/ui/factory/modelRoute";

/** Global memory and its browser-wide switches, in Settings. */
export function MemorySettings() {
  const { state, ready } = useMemories();
  const controls = (
    <div className="space-y-4">
      <Field orientation="horizontal" className="items-center justify-between gap-4">
        <div className="space-y-1">
          <FieldLabel htmlFor="memory-enabled">Use memory</FieldLabel>
          <FieldDescription>Recall useful details and let the agent save new ones.</FieldDescription>
        </div>
        <Switch id="memory-enabled" checked={state.enabled} disabled={!ready} onCheckedChange={(enabled) => void setMemorySetting({ enabled }).catch((e) => toast.error(e.message))} />
      </Field>
      <Field orientation="horizontal" className="items-center justify-between gap-4">
        <div className="space-y-1">
          <FieldLabel htmlFor="memory-dream">Tidy automatically</FieldLabel>
          <FieldDescription>Merge overlaps after three new memories. Uses your selected model.</FieldDescription>
        </div>
        <Switch id="memory-dream" checked={state.autoDream} disabled={!ready || !state.enabled} onCheckedChange={(autoDream) => void setMemorySetting({ autoDream }).catch((e) => toast.error(e.message))} />
      </Field>
    </div>
  );
  return <MemoryManager projectId="default" scope="global" controls={controls} />;
}

/** One project's memories, inside its details in All projects. */
export function ProjectMemories({ projectId }: { projectId: string }) {
  return <MemoryManager projectId={projectId} scope="project" />;
}

function MemoryManager({ projectId, scope, controls }: { projectId: string; scope: MemoryScope; controls?: ReactNode }) {
  const { state, ready } = useMemories();
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [tidying, setTidying] = useState(false);
  const searchKey = `${state.revision}\0${projectId}\0${scope}\0${query}`;
  const [searchResult, setSearchResult] = useState<{ key: string; items: AgentMemory[] } | null>(null);

  useEffect(() => {
    if (!ready || !query.trim()) return;
    let live = true;
    void searchMemories(projectId, query, scope, 100).then(
      (items) => { if (live) setSearchResult({ key: searchKey, items }); },
      (e: unknown) => { if (live) toast.error(e instanceof Error ? e.message : "Memory search failed"); },
    );
    return () => { live = false; };
  }, [ready, searchKey]); // eslint-disable-line react-hooks/exhaustive-deps -- searchKey captures every search input

  const recent = visibleMemories(state, projectId, scope).sort((a, b) => b.updatedAt - a.updatedAt);
  const shown = query.trim() ? (searchResult?.key === searchKey ? searchResult.items : null) : recent;
  const global = scope === "global";

  async function add() {
    const text = draft;
    if (!text.trim()) return;
    setDraft(""); // the next entry can start while this snapshot commits
    setSaving(true);
    try {
      await saveMemory({ text, scope, projectId });
      toast.success("Memory saved");
    } catch (e) { setDraft(text); toast.error((e as Error).message); } finally { setSaving(false); }
  }

  async function tidy() {
    const settings = getState().settings;
    const route = routeOf(settings);
    if (!route) { toast.error("Choose a model before tidying memories"); return; }
    setTidying(true);
    try {
      const [{ dreamMemories }, { askSmall }] = await Promise.all([import("@/agentMemory/dream"), import("@/agent")]);
      const result = await dreamMemories(projectId, (instructions, prompt) => askSmall(route, settings.model.trim(), instructions, prompt), false, scope);
      toast(result.merged ? `Tidied ${result.merged} ${result.merged === 1 ? "group" : "groups"} of memories.` : "No overlapping memories found.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't tidy memories"); } finally { setTidying(false); }
  }

  return (
    <div data-ph-mask className="space-y-5">
      <PageHeader
        title={global ? "Memory" : "Project memory"}
        description={global ? "Details the agent can use in every project. Kept in this browser and shared with your other tabs." : "Details the agent can use in this project. Kept in this browser and shared with your other tabs."}
        actions={<Button variant="outline" size="sm" className="h-8 gap-1.5" disabled={!ready || tidying || recent.length < 2} onClick={() => void tidy()}>{tidying ? <Spinner /> : <Sparkles className="size-3.5" />} Tidy now</Button>}
      />

      {controls}

      <form className="space-y-3 border-t pt-5" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <SectionTitle>Add a memory</SectionTitle>
        <Field>
          <FieldLabel htmlFor={`new-memory-${scope}`}>Worth remembering</FieldLabel>
          <Textarea id={`new-memory-${scope}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_MEMORY_CHARS} rows={3} placeholder="I prefer pnpm and dark interfaces." className="resize-y text-ui leading-relaxed" />
          <FieldDescription>A preference, decision, or detail that will still matter later.</FieldDescription>
        </Field>
        <div className="flex justify-end">
          <Button type="submit" size="sm" className="h-8 gap-1.5" disabled={saving || !draft.trim()}>{saving ? <Spinner /> : <Plus className="size-3.5" />} Add memory</Button>
        </div>
      </form>

      <div className="space-y-3 border-t pt-5">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle>Saved memories <span className="font-normal text-muted-foreground">{recent.length}</span></SectionTitle>
          {recent.length > 0 && <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-destructive hover:text-destructive" onClick={() => setClearOpen(true)}>Clear</Button>}
        </div>
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={global ? "Search global memories" : "Search project memories"} aria-label="Search memories" className="h-8 text-ui" />

        {!ready || shown === null ? (
          <div className="space-y-2"><Skeleton className="h-20 rounded-lg" /><Skeleton className="h-20 rounded-lg" /></div>
        ) : shown.length ? (
          <ItemGroup className="gap-2">
            {shown.map((memory) => <MemoryRow key={memory.id} memory={memory} projectId={projectId} />)}
          </ItemGroup>
        ) : (
          <Empty className="border py-8">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Brain /></EmptyMedia>
              <EmptyTitle className="text-title">{query ? "No matches" : "Nothing remembered yet"}</EmptyTitle>
              <EmptyDescription>{query ? "Try fewer or different words." : "Add one here, or ask the agent to remember something."}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
      </div>

      <Dialog open={clearOpen} onOpenChange={setClearOpen}>
        <DialogContent size="sm" nested showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Clear {global ? "global" : "project"} memories?</DialogTitle>
            <DialogDescription>{global ? "Memories shared by every project" : "This project's memories"} will be deleted. This can't be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setClearOpen(false)}>Keep</Button>
            <Button variant="destructive" onClick={() => { void clearAgentMemories(projectId, scope).then(() => { setClearOpen(false); toast.success("Memories cleared"); }).catch((e) => toast.error(e.message)); }}>Clear memories</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MemoryRow({ memory, projectId }: { memory: AgentMemory; projectId: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memory.text);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try { await editMemory(memory.id, draft, projectId); setEditing(false); toast.success("Memory updated"); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  if (editing) return (
    <Item variant="outline" size="sm" className="items-end">
      <ItemContent>
        <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_MEMORY_CHARS} rows={3} aria-label="Edit memory" className="resize-y text-ui leading-relaxed" autoFocus />
      </ItemContent>
      <ItemActions>
        <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => { setEditing(false); setDraft(memory.text); }}>Cancel</Button>
        <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy || !draft.trim()} onClick={() => void save()}>{busy && <Spinner />} Save</Button>
      </ItemActions>
    </Item>
  );

  return (
    <Item variant="outline" size="sm" className="group items-start gap-3">
      <ItemContent className="min-w-0">
        <ItemTitle className="w-full whitespace-pre-wrap font-normal">{memory.text}</ItemTitle>
        <div className="flex items-center gap-2 text-2xs text-muted-foreground">
          <Badge variant={memory.scope === "global" ? "secondary" : "outline"}>{memory.scope === "global" ? "All projects" : "This project"}</Badge>
          <span>{new Date(memory.updatedAt).toLocaleDateString()}</span>
        </div>
      </ItemContent>
      <ItemActions className="gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:opacity-100">
        <Button variant="ghost" size="icon" className="size-7" title="Edit memory" aria-label="Edit memory" onClick={() => { setDraft(memory.text); setEditing(true); }}><Pencil /></Button>
        <Button variant="ghost" size="icon" className="size-7 text-destructive hover:text-destructive" title="Delete memory" aria-label="Delete memory" onClick={() => { void forgetMemory(memory.id, projectId).then(() => toast.success("Memory deleted")).catch((e) => toast.error(e.message)); }}><Trash2 /></Button>
      </ItemActions>
    </Item>
  );
}
