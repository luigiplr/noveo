// The Chat pane: assistant-ui's thread primitives over the factory's agent (chat/runtime.ts),
// styled with the app's tokens. Streaming markdown with highlighted code, tool calls as
// compact rows, copy, retry and edit of the last turn, image attachments, jump to latest.
import { PickChip, SentPickChip } from "./PickChip";
import { PICK_FILE, PICK_IMAGE } from "@/ui/selection";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FC, type PropsWithChildren } from "react";
import {
  ActionBarPrimitive,
  AssistantRuntimeProvider,
  AttachmentPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  ThreadPrimitive,
  useAui,
  useAuiState,
  type DataMessagePartProps,
  type ImageMessagePartProps,
} from "@assistant-ui/react";
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowUp from "lucide-react/icons/arrow-up";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import CornerDownRight from "lucide-react/icons/corner-down-right";
import FileText from "lucide-react/icons/file-text";
import Pencil from "lucide-react/icons/pencil";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import Square from "lucide-react/icons/square";
import X from "lucide-react/icons/x";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getState, send, useFactory } from "@/ui/factory";
import { FRAMEWORKS, isFrameworkKind } from "@/frameworks";

/** What the open project is built as, for the empty chat's one line. */
const builtAs = (kind?: string) => kind === "wordpress" ? "It's built as WordPress code" : isFrameworkKind(kind) ? `It's built with ${FRAMEWORKS[kind].label}` : "It's built as a Next.js app";
import { ErrorBanner, SetupCard, setupOf, useSetup } from "./chat/Setup";
import { QuestionCard } from "./chat/Question";
import { TodoCard } from "./chat/TodoCard";
import { SecretRequestCard } from "./plugins/SecretRequestCard";
import { PublishRequestCard } from "./deploy/PublishRequestCard";
import { cn } from "@/ui/utils";
import { MarkdownText } from "./chat/Markdown";
import { attachRefusals, useFactoryRuntime, type MetaData, type PlanData } from "./chat/runtime";
import type { RefusedPrompt } from "./chat/prompt";
import { BtwAsides, useBtw } from "./chat/Btw";
import { EditQueued, QueuedMessages } from "./chat/Queued";
import { PlanCard } from "./chat/PlanCard";
import { Thought } from "./chat/Thought";
import { Particles } from "./chat/Particles";
import { useTurnStatus } from "@/ui/turnStatus";
import { MODE, ModePicker } from "./chat/ModePicker";
import { HarnessDownload } from "./harness/HarnessDownload";
import { AddMenu } from "./chat/AddMenu";
import { useChatMode } from "@/ui/planMode";
import { AskedBy, RoomTurn, TypingNote, noteTyping, roomPlaceholder } from "./collab/ChatBits";
import { useCollab } from "@/collab/session";
import { ModelPicker, ProjectPicker, SlashCost, SlashHelp, SlashMenu, SlashProvider } from "./chat/Slash";
import { formatSecs, useSeconds } from "./useElapsed";
import { ChatSkeleton } from "./LoadingSkeleton";
import { ChatScene } from "./chat/ChatScene";
import { FromPictureButton, MatchDesignChip } from "./chat/FromPicture";
import { FigmaChip } from "./chat/FigmaChip";
import { ExampleCards } from "./chat/ExampleCards";
import { restoreCheckpoint } from "./HistoryPanel";
import { StepGroup, ToolRow, groupSteps } from "./chat/ToolCalls";

const Settings = createContext<() => void>(() => {});
const Hint = createContext<string | null>(null);
const SetHint = createContext<(h: string | null) => void>(() => {});
/** Attachments of a prompt waiting for a model, in words ("1 image, 2 files"). */
const Waiting = createContext<string>("");

export function ChatPane({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [hint, setHint] = useState<string | null>(null);
  // A prompt sent before a model is set up waits in the composer and goes once one is.
  // Kept whole, attachments too; the composer gets the text back meanwhile.
  const [pending, setPending] = useState<RefusedPrompt | null>(null);
  const { runtime, queue } = useFactoryRuntime((why, p) => {
    if (setupOf(getState().settings)) setPending(p);
    else setHint(why);
  });
  const setup = useSetup();
  useEffect(() => {
    if (setup || !pending) return;
    // oxlint-disable-next-line react/set-state-in-effect -- sending the waiting prompt, once a model is set up, takes it out of waiting
    setPending(null);
    // What is in the composer now is the prompt (edited or not); the attachments are the ones it had.
    const text = runtime.thread.composer.getState().text.trim();
    if (!text && !pending.images?.length && !pending.files?.length) return;
    runtime.thread.composer.setText("");
    void send(text, pending.images ?? [], pending.files ?? []);
  }, [setup, pending, runtime]);
  const chat = useFactory((s) => s.chat);
  // The conversation moved on: the hint goes.
  const [chatLength, setChatLength] = useState(chat.length);
  if (chatLength !== chat.length) {
    setChatLength(chat.length);
    if (chat.length) setHint(null);
  }
  useEffect(() => {
    attachRefusals.add(setHint);
    return () => { attachRefusals.delete(setHint); };
  }, []);

  const editQueued = useCallback((id: string) => {
    queue.edit(id, runtime.thread.composer);
    document.querySelector<HTMLTextAreaElement>(".chat-input")?.focus();
  }, [queue, runtime]);

  const ready = useFactory((s) => s.chatReady);
  // The loading scene stays a moment after the conversation arrives, fading out over it.
  const [loading, setLoading] = useState(!ready);
  if (!ready && !loading) setLoading(true);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setLoading(false), 320);
    return () => clearTimeout(t);
  }, [ready]);
  return (
    // data-ph-block: the chat never reaches a usage recording, even masked (src/usage.ts).
    <div className="relative h-full" data-ph-block>
      {ready && <AssistantRuntimeProvider runtime={runtime}>
      <Settings.Provider value={onOpenSettings}>
        <Hint.Provider value={hint}>
          <SetHint.Provider value={setHint}>
            <Waiting.Provider value={waitingOf(pending)}>
              <EditQueued.Provider value={editQueued}>
                <Thread />
              </EditQueued.Provider>
            </Waiting.Provider>
          </SetHint.Provider>
        </Hint.Provider>
      </Settings.Provider>
    </AssistantRuntimeProvider>}
      {loading && <div className="pointer-events-none absolute inset-0"><ChatSkeleton leaving={ready} /></div>}
    </div>
  );
}

function Thread() {
  return (
    <ThreadPrimitive.Root className="chat flex h-full min-h-0 flex-col animate-in fade-in slide-in-from-bottom-1 duration-300 ease-out motion-reduce:animate-none">
      <ThreadPrimitive.Viewport
        autoScroll
        scrollToBottomOnInitialize
        scrollToBottomOnRunStart
        className="relative flex min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-gutter:stable]"
      >
        <AuiIf condition={(s) => s.thread.isEmpty}>
          <Empty />
        </AuiIf>
        <div className="mx-auto flex w-full max-w-[44rem] flex-col gap-7 px-5 pt-6 pb-4 empty:hidden">
          <ThreadPrimitive.Messages>{renderMessage}</ThreadPrimitive.Messages>
        </div>
        <ThreadPrimitive.ViewportFooter className="sticky bottom-0 mt-auto bg-gradient-to-t from-background from-70% to-transparent pt-3">
          <div className="mx-auto w-full max-w-[44rem] px-3 pb-3">
            <div className="relative">
              <JumpToLatest />
            </div>
            <Composer />
          </div>
        </ThreadPrimitive.ViewportFooter>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  );
}

function JumpToLatest() {
  return (
    <ThreadPrimitive.ScrollToBottom asChild>
      <button
        type="button"
        aria-label="Jump to latest"
        className="absolute -top-12 left-1/2 z-10 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border bg-background/95 px-3 text-xs text-muted-foreground shadow-sm backdrop-blur transition hover:text-foreground disabled:pointer-events-none disabled:opacity-0"
      >
        <ArrowDown className="size-3.5" /> Latest
      </button>
    </ThreadPrimitive.ScrollToBottom>
  );
}

function Empty() {
  // No model yet: the setup card below is the one thing to do, so nothing here competes with it.
  const setup = useSetup();
  const kind = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind);
  const box = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<[number, number, number] | null>(null);
  useEffect(() => {
    const el = box.current;
    if (el) setMark([el.clientWidth / 2, el.clientHeight * 0.5, 22]);
  }, []);
  return (
    <div className="relative mx-auto flex w-full max-w-[44rem] flex-1 flex-col justify-end px-6 pb-4">
      {/* The mark breathing over a still field, above the text and faded out before it. */}
      <div ref={box} className="pointer-events-none absolute inset-x-0 top-0 bottom-40 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        {mark && <ChatScene mode="empty" delay={400} mark={mark} className="inset-0" />}
      </div>
      {!setup && <>
      <h2 className="text-heading font-medium tracking-tight">Describe a small app</h2>
      <p className="mt-1.5 text-ui leading-relaxed text-muted-foreground">
        {builtAs(kind)} and shows up on the right.
      </p>
      <ExampleCards kind={kind} />
      <FromPictureButton />
      </>}
    </div>
  );
}

// --- the composer ------------------------------------------------------------------------

function waitingOf(p: RefusedPrompt | null): string {
  if (!p) return "";
  const n = (k: number, w: string) => (k ? [`${k} ${w}${k > 1 ? "s" : ""}`] : []);
  return [...n(p.images?.length ?? 0, "image"), ...n(p.files?.length ?? 0, "file")].join(", ");
}

/** Pastes this long become a "Pasted text" attachment instead of filling the box. */
const LONG_PASTE = { lines: 25, chars: 2500 };

function Composer() {
  const hint = useContext(Hint);
  const setHint = useContext(SetHint);
  const waiting = useContext(Waiting);
  const openSettings = useContext(Settings);
  const aui = useAui();
  const btw = useBtw();
  const setup = useSetup();
  const running = useAuiState((s) => s.thread.isRunning);
  const mode = useChatMode();
  const waitTurn = useCollab(roomPlaceholder);
  return (
    <SlashProvider>
      {setup && <SetupCard setup={setup} waiting={waiting} onOpenSettings={openSettings} />}
      <QuestionCard />
      <SecretRequestCard />
      <PublishRequestCard />
      <BtwAsides asides={btw.asides} dismiss={btw.dismiss} />
      <RoomTurn />
      <TodoCard running={running} />
      <QueuedMessages />
      <SlashHelp />
      <SlashCost />
      <HarnessDownload />
      <ComposerPrimitive.TriggerPopoverRoot>
      <ComposerPrimitive.Root className="relative w-full">
        <SlashMenu onOpenSettings={openSettings} />
        <ProjectPicker />
        <ComposerPrimitive.AttachmentDropzone asChild>
          <div data-mode={mode} className="rounded-2xl border bg-background shadow-xs transition-[border-color,box-shadow] data-[mode=plan]:border-primary/40 focus-within:border-ring/60 focus-within:ring-[3px] focus-within:ring-ring/15 data-[dragging=true]:border-dashed data-[dragging=true]:border-ring">
            <div className="flex flex-wrap gap-2 px-3 pt-3 empty:hidden">
              <PickChip />
              <ComposerPrimitive.Attachments>{() => <ComposerAttachment />}</ComposerPrimitive.Attachments>
              <MatchDesignChip />
              <FigmaChip />
            </div>
            <ComposerPrimitive.Input
              className="chat-input block max-h-52 min-h-[2.75rem] w-full resize-none bg-transparent px-3.5 pt-3 pb-1 text-sm leading-6 outline-none placeholder:text-muted-foreground/70"
              rows={1}
              autoFocus
              submitMode="enter"
              addAttachmentOnPaste
              placeholder={waitTurn ?? (running ? "Steer this turn" : MODE[mode].placeholder)}
              aria-label="Message"
              onInput={noteTyping}
              onKeyDown={(e) => {
                // /btw asks on the side, even while a turn runs; it never becomes a turn.
                const text = e.currentTarget.value;
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || !/^\/btw\s+\S/.test(text)) return;
                e.preventDefault();
                e.stopPropagation();
                // No model yet: the setup card above says what to do, and the question stays.
                if (setup) return;
                btw.ask(text.replace(/^\/btw\s+/, ""));
                aui.composer.setText("");
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text/plain");
                const lines = text.split("\n").length;
                if (e.clipboardData.files.length || (lines < LONG_PASTE.lines && text.length < LONG_PASTE.chars)) return;
                e.preventDefault();
                void aui.composer.addAttachment(new File([text], `Pasted text · ${lines} lines`, { type: "text/plain" }));
              }}
            />
            <div className="flex items-center gap-1 px-2 pb-2">
              <AddMenu />
              {/* The harness is swapped from the pane's first tab (App.tsx); this is its model. */}
              <ModelPicker onOpenSettings={openSettings} />
              <ModePicker />
              <span className="ml-auto" />
              <TypingNote />
              <AuiIf condition={(s) => s.thread.isRunning && !s.composer.isEmpty}>
                <Tip label="Send after this turn">
                  <Button type="button" size="icon" variant="ghost" className="size-7 rounded-lg" aria-label="Queue" onClick={() => aui.composer.send({ steer: false })}>
                    <CornerDownRight className="size-4" />
                  </Button>
                </Tip>
                <Tip label="Steer this turn now">
                  <ComposerPrimitive.Send asChild>
                    <Button type="button" size="icon" variant="outline" className="size-7 rounded-lg" aria-label="Steer">
                      <ArrowUp className="size-4" />
                    </Button>
                  </ComposerPrimitive.Send>
                </Tip>
              </AuiIf>
              <AuiIf condition={(s) => !s.thread.isRunning}>
                <ComposerPrimitive.Send asChild>
                  <Button type="button" size="icon" className="size-7 rounded-lg" aria-label="Send">
                    <ArrowUp className="size-4" />
                  </Button>
                </ComposerPrimitive.Send>
              </AuiIf>
              <AuiIf condition={(s) => s.thread.isRunning}>
                <ComposerPrimitive.Cancel asChild>
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 rounded-lg px-2.5 text-xs">
                    <Square className="size-3 fill-current" /> Stop
                  </Button>
                </ComposerPrimitive.Cancel>
              </AuiIf>
            </div>
          </div>
        </ComposerPrimitive.AttachmentDropzone>
      </ComposerPrimitive.Root>
      </ComposerPrimitive.TriggerPopoverRoot>
      {hint && <ErrorBanner className="mt-2" text={hint} retry={false} onOpenSettings={openSettings} onDismiss={() => setHint(null)} />}
    </SlashProvider>
  );
}

function ComposerAttachment() {
  const doc = useAuiState((s) => (s.attachment.type === "image" ? null : s.attachment.name));
  if (doc !== null) return <FileChip name={doc} removable />;
  return <ImageAttachment />;
}

/** A text file or a long paste, as a chip. */
function FileChip({ name, lines, removable }: { name: string; lines?: number; removable?: boolean }) {
  const pasted = name.startsWith("Pasted text");
  const body = (
    <>
      <FileText className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0">
        <span className="block truncate text-xs font-medium">{pasted ? "Pasted text" : name}</span>
        <span className="block text-2xs text-muted-foreground">{pasted ? name.replace(/^Pasted text · /, "") : lines ? `${lines} lines` : "File"}</span>
      </span>
    </>
  );
  if (!removable) return <div className="flex h-12 max-w-[14rem] items-center gap-2 rounded-xl border bg-background px-3">{body}</div>;
  return (
    <AttachmentPrimitive.Root className="group relative flex h-14 max-w-[14rem] items-center gap-2 rounded-lg border bg-muted/40 px-3">
      {body}
      <AttachmentPrimitive.Remove asChild>
        <button type="button" aria-label={`Remove ${name}`} className="absolute top-0.5 right-0.5 grid size-5 place-items-center rounded-full bg-background/90 text-foreground opacity-0 shadow-sm transition group-hover:opacity-100 focus-visible:opacity-100">
          <X className="size-3" />
        </button>
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  );
}

const UserFiles: FC<DataMessagePartProps<{ name: string; lines: number }[]>> = ({ data }) => (
  <div className="flex flex-wrap justify-end gap-2">
    {(data as { name: string; lines: number }[]).map((f: { name: string; lines: number }, i: number) =>
      // The element picked in the preview: its chip, as it was in the composer.
      f.name.startsWith(PICK_FILE) ? <SentPickChip key={i} label={f.name.slice(PICK_FILE.length)} /> : <FileChip key={i} name={f.name} lines={f.lines} />)}
  </div>
);

function ImageAttachment() {
  const src = useAuiState((s) => {
    const img = s.attachment.content?.find((c) => c.type === "image");
    return img && img.type === "image" ? img.image : null;
  });
  const file = useAuiState((s) => (s.attachment as { file?: File }).file ?? null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (src || !file) return;
    const u = URL.createObjectURL(file);
    // oxlint-disable-next-line react/set-state-in-effect -- the object URL lives as long as this effect, which revokes it
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [src, file]);
  const shown = src ?? url;
  return (
    <AttachmentPrimitive.Root className="group relative size-14 overflow-hidden rounded-lg border bg-muted">
      {shown && <img src={shown} alt="" className="size-full object-cover" />}
      <AttachmentPrimitive.Remove asChild>
        <button type="button" aria-label="Remove image" className="absolute top-0.5 right-0.5 grid size-5 place-items-center rounded-full bg-background/90 text-foreground opacity-0 shadow-sm transition group-hover:opacity-100 focus-visible:opacity-100">
          <X className="size-3" />
        </button>
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  );
}

function Tip({ label, children }: PropsWithChildren<{ label: string }>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// --- messages ------------------------------------------------------------------------------

const UserImage: FC<ImageMessagePartProps> = ({ image, filename }) => filename === PICK_IMAGE ? null : (
  <a href={image} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border bg-muted">
    <img src={image} alt={filename ?? "Attached image"} className="max-h-48 max-w-[14rem] object-cover" />
  </a>
);

const UserText: FC<{ text: string }> = ({ text }) => (
  <div className="rounded-2xl bg-secondary px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</div>
);

/** One message by role; an edited one becomes the edit composer. Its own component so each
 * message subscribes to its role and edit state only, not to every streamed change. */
function ChatMessage() {
  const role = useAuiState((s) => s.message.role);
  const editing = useAuiState((s) => s.message.composer.isEditing);
  if (editing) return <EditComposer />;
  if (role === "user") return <UserMessage />;
  if (role === "assistant") return <AssistantMessage />;
  return null;
}
const renderMessage = () => <ChatMessage />;

function UserMessage() {
  const last = useAuiState((s) => s.thread.messages.findLastIndex((m) => m.role === "user") === s.message.index);
  return (
    <MessagePrimitive.Root className="group/user relative flex flex-col items-end pl-10" data-role="user">
      <div className="flex max-w-full flex-col items-end gap-2">
        <AskedBy />
        <MessagePrimitive.Parts components={{ Text: UserText, Image: UserImage, data: { by_name: { files: UserFiles } } }} />
      </div>
      {last && (
        <ActionBarPrimitive.Root hideWhenRunning className="absolute top-full right-0 mt-0.5 flex gap-0.5 text-muted-foreground opacity-0 transition-opacity group-focus-within/user:opacity-100 group-hover/user:opacity-100">
          <CopyButton />
          <Tip label="Edit">
            <ActionBarPrimitive.Edit asChild>
              <IconButton aria-label="Edit"><Pencil /></IconButton>
            </ActionBarPrimitive.Edit>
          </Tip>
        </ActionBarPrimitive.Root>
      )}
    </MessagePrimitive.Root>
  );
}

function EditComposer() {
  return (
    <MessagePrimitive.Root className="flex flex-col items-end pl-10">
      <ComposerPrimitive.Root className="w-full rounded-2xl border bg-background shadow-xs focus-within:border-ring/60 focus-within:ring-[3px] focus-within:ring-ring/15">
        <ComposerPrimitive.Input autoFocus submitMode="enter" className="block max-h-72 min-h-14 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm leading-6 outline-none" aria-label="Edit message" />
        <div className="flex items-center justify-end gap-1.5 px-2 pb-2">
          <ComposerPrimitive.Cancel asChild>
            <Button type="button" variant="ghost" size="sm" className="h-7 rounded-lg px-2.5 text-xs">Cancel</Button>
          </ComposerPrimitive.Cancel>
          <ComposerPrimitive.Send asChild>
            <Button type="button" size="sm" className="h-7 rounded-lg px-2.5 text-xs">Send</Button>
          </ComposerPrimitive.Send>
        </div>
      </ComposerPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage() {
  // What the running turn does now: a reply streaming, or a step (thinking, or a tool) to show.
  const phase = useAuiState((s) => {
    if (s.message.status?.type !== "running") return null;
    const last = s.message.parts.at(-1);
    if (last?.type === "text" && last.status?.type === "running") return "text";
    if (last?.type === "reasoning" && last.status?.type === "running") return "reasoning";
    return last?.type === "tool-call" && last.result === undefined ? "tool" : "thinking";
  });
  return (
    <MessagePrimitive.Root className="group/assistant flex flex-col gap-1" data-role="assistant" data-streaming={phase === "text" || undefined}>
      <div className="flex flex-col gap-3">
        <MessagePrimitive.GroupedParts groupBy={groupSteps} indicator="never">
          {({ part, children }) => {
            switch (part.type) {
              case "group-steps": return <StepGroup indices={part.indices}>{children}</StepGroup>;
              case "text": return <MarkdownText />;
              case "reasoning": return <Thought />;
              case "tool-call": return <ToolRow {...part} />;
              case "data":
                if (part.name === "meta") return <Meta {...part} data={part.data as MetaData} />;
                if (part.name === "plan") return <PlanCard {...part} data={part.data as PlanData} />;
                return null;
              default: return null;
            }
          }}
        </MessagePrimitive.GroupedParts>
        {phase && <Step phase={phase} />}
      </div>
      <ActionBarPrimitive.Root hideWhenRunning autohide="not-last" className="-ml-1.5 flex gap-0.5 text-muted-foreground">
        <CopyButton />
        <AuiIf condition={(s) => s.message.isLast}>
          <Tip label="Retry">
            <ActionBarPrimitive.Reload asChild>
              <IconButton aria-label="Retry"><RotateCcw /></IconButton>
            </ActionBarPrimitive.Reload>
          </Tip>
        </AuiIf>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

/**
 * The running turn's status line, under the reply for the whole turn: a small model's few words on
 * what it's doing (src/ui/turnStatus.ts), else the step that runs now, and how long the turn has run.
 */
function Step({ phase }: { phase: "text" | "reasoning" | "tool" | "thinking" }) {
  const activity = useFactory((s) => s.activity);
  const started = useFactory((s) => s.turnStartedAt);
  // A model request waiting to be tried again (src/modelRetry.ts) says so instead.
  const note = useFactory((s) => s.turnNote);
  const summary = useTurnStatus();
  const secs = useSeconds(started);
  const step = phase === "text" ? "Writing" : phase === "tool" && activity && activity !== "thinking" ? activity[0]!.toUpperCase() + activity.slice(1) : "Thinking";
  // A line still in progress trails off, as Claude's does: "Wiring the timer…".
  const task = summary ?? step;
  const label = note ?? `${task.replace(/[.…]+$/, "")}…`;
  // The clock counts from when the line last changed; a retry note doesn't restart it.
  const [since, setSince] = useState({ task, at: secs });
  if (since.task !== task) setSince({ task, at: secs });
  const taskSecs = Math.max(0, secs - since.at);
  return (
    <div className="flex h-6 min-w-0 items-center gap-2 text-ui" role="status" aria-live="polite">
      <Particles />
      <span className="text-shimmer min-w-0 truncate">{label}</span>
      {secs >= 5 && (
        <span className="shrink-0 text-xs text-muted-foreground/70 tabular-nums">
          {formatSecs(taskSecs)}
          {secs - taskSecs >= 5 && <span className="text-muted-foreground/50"> · {formatSecs(secs)}</span>}
        </span>
      )}
    </div>
  );
}

const IconButton: FC<React.ComponentProps<"button">> = ({ className, ...p }) => (
  <Button
    type="button"
    variant="ghost"
    size="icon-sm"
    className={cn("size-7 hover:text-foreground", className)}
    {...p}
  />
);

function CopyButton() {
  return (
    <Tip label="Copy">
      <ActionBarPrimitive.Copy asChild>
        <IconButton aria-label="Copy">
          <AuiIf condition={(s) => s.message.isCopied}><Check /></AuiIf>
          <AuiIf condition={(s) => !s.message.isCopied}><Copy /></AuiIf>
        </IconButton>
      </ActionBarPrimitive.Copy>
    </Tip>
  );
}

/** A failed turn: a banner with a fix, retry only on the last turn. */
function TurnError({ text }: { text: string }) {
  const [hidden, setHidden] = useState(false);
  const last = useAuiState((s) => s.message.isLast);
  const openSettings = useContext(Settings);
  if (hidden) return null;
  return <ErrorBanner text={text} retry={last} onOpenSettings={openSettings} onDismiss={() => setHidden(true)} />;
}

const Meta: FC<DataMessagePartProps<MetaData>> = ({ data }) =>
  data.tone === "error" ? (
    <>
      <TurnError text={data.text} />
      {data.checkpoint && <div className="flex"><RestoreHere sha={data.checkpoint} /></div>}
    </>
  ) : (
    <div className="flex flex-wrap items-center gap-x-2">
      {data.cost ? (
        <Tip label={data.cost.detail}>
          <div className="w-fit cursor-default text-2xs text-muted-foreground/80 tabular-nums">{data.text}</div>
        </Tip>
      ) : (
        <div className="text-2xs text-muted-foreground/80 tabular-nums">{data.text}</div>
      )}
      {data.checkpoint && <RestoreHere sha={data.checkpoint} />}
    </div>
  );

/** Under a finished turn that changed files: puts them back as they were then. Not on the newest one. */
function RestoreHere({ sha }: { sha: string }) {
  const latest = useFactory((s) => s.versions.at(-1)?.sha === sha);
  const known = useFactory((s) => s.versions.some((v) => v.sha === sha));
  const busy = useFactory((s) => s.busy);
  if (latest || !known) return null;
  return (
    <button type="button" disabled={busy} onClick={() => void restoreCheckpoint(sha)} className="flex items-center gap-1 rounded text-2xs text-muted-foreground/80 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50">
      <RotateCcw className="size-3" />
      Restore to here
    </button>
  );
}
