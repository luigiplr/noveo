// Agent-owned background commands in the same in-tab Linux. Output and exit state live in
// /tmp, never in the project. A running turn is steered on completion; an idle one is not
// restarted just to spend another model call. The host supplies that UI/notification decision.
import { APP_DIR, guestExec, writeGuestFile } from "@/linux";
import type { HostTool } from "./types";

const decoder = new TextDecoder();
const utf8 = (bytes: Uint8Array) => decoder.decode(bytes);

const START = `(setsid nohup sh -c 'cd "$1" && sh "$2/command.sh" > "$2/output.log" 2>&1; echo $? > "$2/exit"' sh "$1" "$2" </dev/null >/dev/null 2>&1 & echo $! > "$2/pid")`;
const READ = `state=running; code=
if [ ! -f "$1/pid" ] || ! kill -0 "$(cat "$1/pid")" 2>/dev/null; then state=failed; code=1; fi
if [ -f "$1/exit" ]; then state=done; code=$(cat "$1/exit"); fi
printf '%s\\n%s\\n--- output ---\\n' "$state" "$code"
tail -c 12000 "$1/output.log" 2>/dev/null || true`;
const STOP = `if [ -f "$1/pid" ] && [ ! -f "$1/exit" ]; then kill -TERM -- -"$(cat "$1/pid")" 2>/dev/null || true; kill -TERM "$(cat "$1/pid")" 2>/dev/null || true; echo 143 > "$1/exit"; fi`;

type Task = { id: string; command: string; dir: string; done?: number; notified?: boolean; signal?: AbortSignal };

type Result = { state: "running" | "done" | "failed"; code?: number; output: string };

/** A project's background commands. close() stops the ones still running. */
export class BackgroundTasks {
  private seq = 0;
  private tasks = new Map<string, Task>();
  private closed = false;

  constructor(private finished: (task: { id: string; command: string; code: number; output: string }) => void) {}

  async start(command: string, signal?: AbortSignal): Promise<string> {
    if (this.closed) throw new Error("Background tasks are closed for this project.");
    const id = `bg-${Date.now().toString(36)}-${++this.seq}`;
    const dir = `/tmp/noveo/tasks/${id}`;
    await writeGuestFile(`${dir}/command.sh`, command);
    const r = await guestExec("sh", ["-c", START, "sh", APP_DIR, dir], { cwd: APP_DIR, timeoutMs: 20_000 });
    if (r.exitCode !== 0) throw new Error(utf8(r.stderr) || "The background command could not start.");
    const task: Task = { id, command, dir, ...(signal ? { signal } : {}) };
    this.tasks.set(id, task);
    signal?.addEventListener("abort", () => void this.stop(id).catch(() => {}), { once: true });
    void this.watch(task);
    return `Started ${id}. Keep working; you do not need to poll it. Full output: ${dir}/output.log. Use task_status for a status or tail, and task_stop to stop it.`;
  }

  private async read(task: Task): Promise<Result> {
    const r = await guestExec("sh", ["-c", READ, "sh", task.dir], { timeoutMs: 20_000 });
    if (r.exitCode !== 0) throw new Error(utf8(r.stderr) || `Could not read ${task.id}.`);
    const [state, rawCode, ...rest] = utf8(r.stdout).split("\n");
    // The separator's own newline is part of the split result, not the command's output.
    const output = rest.join("\n").replace(/^--- output ---\n/, "");
    const result: Result = {
      state: state === "done" ? "done" : state === "running" ? "running" : "failed",
      ...(state === "done" || state === "failed" ? { code: Number(rawCode) || 0 } : {}),
      output,
    };
    if (result.state !== "running") {
      task.done = result.code ?? 1;
      if (!task.notified) {
        task.notified = true;
        this.finished({ id: task.id, command: task.command, code: task.done, output: result.output });
      }
    }
    return result;
  }

  private async watch(task: Task) {
    while (!this.closed && task.done === undefined) {
      await new Promise((r) => setTimeout(r, 1500));
      if (this.closed || task.done !== undefined) break;
      await this.read(task).catch(() => {});
    }
  }

  private text(task: Task, r: Result): string {
    const status = r.state === "running" ? "running" : `finished with exit ${r.code}`;
    return `${task.id}: ${status}\nCommand: ${task.command}\nFull output: ${task.dir}/output.log${r.output ? `\n\nLatest output:\n${r.output}` : "\n\nNo output yet."}`;
  }

  async status(id?: string): Promise<string> {
    if (id) {
      const task = this.tasks.get(id);
      if (!task) throw new Error(`No background task named ${id}.`);
      return this.text(task, await this.read(task));
    }
    const tasks = [...this.tasks.values()];
    if (!tasks.length) return "No background tasks in this project.";
    const out = [];
    for (const task of tasks) out.push(this.text(task, await this.read(task)));
    return out.join("\n\n");
  }

  async stop(id: string): Promise<string> {
    const task = this.tasks.get(id);
    if (!task) throw new Error(`No background task named ${id}.`);
    await guestExec("sh", ["-c", STOP, "sh", task.dir], { timeoutMs: 20_000 });
    return this.status(id);
  }

  async close() {
    this.closed = true;
    const running = [...this.tasks.values()].filter((t) => t.done === undefined);
    await Promise.all(running.map((t) => guestExec("sh", ["-c", STOP, "sh", t.dir], { timeoutMs: 5000 }).catch(() => null)));
  }
}

/** The main agent's task tools. Sub-agents deliberately stay in the foreground. */
export function backgroundTools(tasks: BackgroundTasks): HostTool[] {
  return [
    {
      name: "task_status",
      description: "Shows a background command started by run with background: true: running or its exit code, latest output and the full output path. Omit id to list this project's tasks. Do not poll in a tight loop; completion arrives automatically while the turn runs.",
      idempotent: true,
      writes: false,
      inputSchema: { type: "object", properties: { id: { type: "string", description: "The bg-… id returned by run. Omit for all tasks." } } },
      execute: ({ id }: { id?: string }) => tasks.status(id),
    },
    {
      name: "task_stop",
      description: "Stops a background command started by run with background: true, including its process group. Use the bg-… id returned by run.",
      idempotent: false,
      inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      execute: ({ id }: { id: string }) => tasks.stop(id),
    },
  ];
}
