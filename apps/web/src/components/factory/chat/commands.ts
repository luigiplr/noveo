// The Chat composer's slash commands. The built-in ones are in ChatPane.tsx; other parts of
// the app add theirs with registerSlashCommand (e.g. a /github from the GitHub connection).
import { useSyncExternalStore } from "react";
import type { LucideIcon } from "lucide-react";

/** What a command can do to the pane. */
export type CommandContext = {
  openSettings(): void;
  /** Opens the composer's model or project picker. */
  openPicker(which: "model" | "project"): void;
  showHelp(): void;
  /** What this conversation has cost so far. */
  showCost(): void;
  /** Puts text in the composer. */
  setText(text: string): void;
};

export type SlashCommand = {
  /** The word after the slash. */
  id: string;
  description: string;
  icon?: LucideIcon;
  run(ctx: CommandContext): void | Promise<void>;
};

const extra = new Map<string, SlashCommand>();
const listeners = new Set<() => void>();
let snapshot: SlashCommand[] = [];

/** Adds a command to the composer's slash menu; returns the function that removes it. */
export function registerSlashCommand(cmd: SlashCommand): () => void {
  extra.set(cmd.id, cmd);
  snapshot = [...extra.values()];
  for (const l of listeners) l();
  return () => {
    if (extra.get(cmd.id) !== cmd) return;
    extra.delete(cmd.id);
    snapshot = [...extra.values()];
    for (const l of listeners) l();
  };
}

export function useRegisteredCommands(): SlashCommand[] {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => snapshot);
}

// For code outside React (and the console): window.v0idSlash.register({...}).
Object.assign(window, { v0idSlash: { register: registerSlashCommand } });
