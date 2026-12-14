// What the app tells the user when they're away (src/ui/notify.ts): a turn finished, needs
// them, or stopped on an error; the build broke; a deploy went live or failed; Linux didn't
// start. Also where the "Notify me when it's done?" offer comes from (a turn past 20 s, a
// deploy). Mounted once in App; it renders notify()'s own sonner stack (sonner pauses its timers while the tab is hidden).
import { useEffect, useRef } from "react";
import { Toaster } from "@/components/ui/sonner";
import { useDeployRun } from "@/deploy/state";
import { targetOf } from "@/deploy/targets";
import { getState, useFactory, type ChatItem } from "@/ui/factory";
import { agentPingedAt, askToNotify, dialogOpen, notify, TOASTER_ID } from "@/ui/notify";

const ASK_AFTER_MS = 20_000;
const firstLine = (s: string, max = 140) => {
  const l = s.trim().split("\n").find((x) => x.trim())?.trim() ?? "";
  return l.length > max ? l.slice(0, max - 1) + "…" : l;
};
const firstSentence = (s: string) => firstLine(s.replace(/\s+/g, " ").match(/^.*?[.!?](\s|$)/)?.[0] ?? s);
const base = (p: string) => p.split("/").pop() || p;

/** A finished turn in one line: why it stopped, or what it changed. */
function turnOutcome(chat: ChatItem[], startedAt: number | null): Parameters<typeof notify>[0] | null {
  const at = chat.findLastIndex((c) => c.kind === "user");
  const turn = chat.slice(at + 1);
  const metas = turn.filter((c): c is Extract<ChatItem, { kind: "meta" }> => c.kind === "meta");
  // The user pressed Stop: they're here.
  if (metas[0] && /^(abort|cancel)/i.test(metas[0].text)) return null;
  const secs = startedAt ? Math.round((Date.now() - startedAt) / 1000) : null;
  const error = metas.filter((m) => m.tone === "error").at(-1);
  if (error) return { title: "fx stopped on an error", body: firstLine(error.text.replace(/^error:\s*/i, "")), kind: "error", tag: "turn" };
  const said = turn.filter((c): c is Extract<ChatItem, { kind: "agent" }> => c.kind === "agent").at(-1)?.text.trim() ?? "";
  if (said.endsWith("?")) {
    const q = said.split(/(?<=[.!])\s+/).at(-1) ?? said;
    return { title: "fx needs your input", body: firstLine(q), kind: "question", tag: "turn" };
  }
  const files = [...new Set(turn.flatMap((c) => (c.kind === "tool" && (c.name === "write_file" || c.name === "edit_file") && c.input?.path ? [base(String(c.input.path))] : [])))];
  const changed = files.length ? `Changed ${files.slice(0, 2).join(", ")}${files.length > 2 ? ` and ${files.length - 2} more` : ""}.` : "";
  return { title: secs ? `Done in ${secs} s` : "Done", body: said ? firstSentence(said) : changed || "No files changed.", kind: "done", tag: "turn" };
}

function useTurnEvents() {
  const busy = useFactory((s) => s.busy);
  const started = useFactory((s) => s.turnStartedAt);
  // Kept while the turn runs: once it's over, the store's start is gone.
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    if (busy && started && startedAt.current === null) startedAt.current = started;
  }, [busy, started]);
  useEffect(() => {
    if (busy) {
      startedAt.current ??= Date.now();
      const t = setTimeout(() => askToNotify("turn"), ASK_AFTER_MS);
      return () => clearTimeout(t);
    }
    const t0 = startedAt.current;
    if (t0 === null) return;
    startedAt.current = null;
    if (agentPingedAt() >= t0) return; // notify_user already told them
    const o = turnOutcome(getState().chat, t0);
    if (o) void notify({ ...o, whenVisible: "skip" });
  }, [busy]);
}

function useBuildEvents() {
  const buildError = useFactory((s) => s.buildError);
  useEffect(() => {
    const s = getState();
    // While the agent works, a broken build is a step on the way; it checks and fixes it.
    if (!buildError || s.busy || s.phase !== "ready") return;
    void notify({ title: "The build broke", body: firstLine(buildError), kind: "error", tag: "build", whenVisible: "skip" });
  }, [buildError]);

  const phase = useFactory((s) => s.phase);
  useEffect(() => {
    if (phase === "error") void notify({ title: "Linux didn't start", body: firstLine(getState().error ?? ""), kind: "error", tag: "linux", whenVisible: "skip" });
  }, [phase]);
}

function useDeployEvents() {
  const status = useDeployRun((s) => s.status);
  const run = useDeployRun((s) => s);
  const prev = useRef(status);
  useEffect(() => {
    const was = prev.current;
    prev.current = status;
    // Keep in sync runs quietly: only a failed one is news.
    if (status === "running" && was !== "running") return run.auto ? undefined : askToNotify("deploy");
    if (was !== "running" || !run.provider || run.provider === "zip") return;
    const label = targetOf(run.provider).label;
    if (run.auto && status === "error" && run.error && run.error.message !== "Cancelled.") {
      void notify({ title: `Sync to ${label} failed`, body: firstLine(run.error.message), kind: "error", tag: "deploy", watching: dialogOpen });
    } else if (run.auto) {
      return;
    } else if (status === "done" && run.result) {
      const url = run.result.url;
      void notify({ title: `Live on ${label}`, body: url.replace(/^https?:\/\//, ""), kind: "done", tag: "deploy", action: { url, label: "Open" }, watching: dialogOpen });
    } else if (status === "error" && run.error && run.error.message !== "Cancelled.") {
      void notify({ title: `${label} deploy failed`, body: firstLine(run.error.message), kind: "error", tag: "deploy", watching: dialogOpen });
    }
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function Notifications() {
  useTurnEvents();
  useBuildEvents();
  useDeployEvents();
  return <Toaster id={TOASTER_ID} position="top-right" offset={{ top: 56 }} visibleToasts={4} />;
}
