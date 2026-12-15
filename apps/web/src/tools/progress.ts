// A narrow circuit breaker for a model turn. A prompt can ask the model to stop, but identical
// tool calls are observable facts the harness can act on. Different calls and real edits reset
// progress; there is deliberately no generic "too many reads" limit for legitimate research.

export type ProgressTool = { id: string; name: string; input?: unknown };

export const PROGRESS_STEER =
  "The harness detected repeated tool calls without new progress. Do not repeat the same call. If the request is done, answer now. Otherwise make one materially different attempt if you have new information, then stop and report what is done, what is blocked and what you tried.";

const CHECKS = new Set(["check_preview", "diagnostics", "get_window_state", "design_review", "audit_page", "security_check", "check_everything", "find_unused"]);
const EDITS = new Set(["write_file", "write_files", "write_and_run", "edit_file", "host_write_file", "host_edit_file", "restore", "migrate", "add_integration"]);
const ACTIONS = new Set(["click", "type_text", "set_value", "press_key", "scroll", "move_cursor", "navigate", "run"]);

function stable(value: unknown): string {
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value, (_key, v) => {
      if (!v || typeof v !== "object" || Array.isArray(v)) return v;
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    });
  } catch {
    return String(value);
  }
}

const signature = (tool: ProgressTool) => `${tool.name}\0${stable(tool.input ?? {})}`;

/** One turn's repeated calls. start() remembers the arguments; end() returns an intervention. */
export class TurnProgress {
  private pending = new Map<string, string>();
  private calls = new Map<string, number>();
  private failures = new Set<string>();
  private warned = false;
  private stopped = false;

  start(tool: ProgressTool) {
    this.pending.set(tool.id, signature(tool));
  }

  end(tool: { id: string; name: string; isError: boolean }): "steer" | "stop" | null {
    const key = this.pending.get(tool.id) ?? `${tool.name}\0{}`;
    this.pending.delete(tool.id);
    if (EDITS.has(tool.name) && !tool.isError) {
      this.calls.clear();
      this.failures.clear();
      this.warned = false;
      return null;
    }
    if (ACTIONS.has(tool.name) && !tool.isError) {
      // A click or command can make the next identical screenshot/check genuinely new.
      for (const key of this.calls.keys()) if (CHECKS.has(key.split("\0")[0]!)) this.calls.delete(key);
      this.warned = false;
    }
    const count = (this.calls.get(key) ?? 0) + 1;
    this.calls.set(key, count);
    if (tool.isError) this.failures.add(key);
    else this.failures.delete(key);
    const repeated = this.failures.has(key) ? count >= 2 : count >= (CHECKS.has(tool.name) ? 2 : 3);
    if (!repeated) return null;
    if (this.warned) {
      if (this.stopped) return null;
      this.stopped = true;
      return "stop";
    }
    this.warned = true;
    return "steer";
  }
}
