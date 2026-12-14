// The software factory's native workspace. Pairing and access are different things: Relay's
// signed health answer is the source of truth, and /host/setup opens Relay's own folder picker
// and consent prompt. No grant flag is kept in IndexedDB. Without Relay, nothing here probes it.
import { relayHealth, relayHostPost, relayPaired } from "./relay";

export type HostStatus = {
  /** This Relay has native-workspace support (older Relays don't). */
  available: boolean;
  granted: boolean;
  workspace: string | null;
};

const DISABLED: HostStatus = { available: false, granted: false, workspace: null };

function status(value: unknown): HostStatus {
  if (!value || typeof value !== "object") return DISABLED;
  const host = value as { granted?: unknown; workspace?: unknown };
  return { available: true, granted: host.granted === true && typeof host.workspace === "string", workspace: typeof host.workspace === "string" ? host.workspace : null };
}

/** Null without a running, paired Relay. This never initiates pairing or a loopback permission prompt. */
export async function hostStatus(): Promise<HostStatus | null> {
  if (!(await relayPaired())) return null;
  const health = await relayHealth();
  return health ? status(health.host) : null;
}

/** Included in the agent configuration signature so a grant/revoke changes the next turn's tools. */
export async function hostSignature(): Promise<string> {
  const current = await hostStatus().catch(() => null);
  return current ? `${current.available}\0${current.granted}\0${current.workspace ?? ""}` : "offline";
}

async function post<T>(path: string, value?: unknown, signal?: AbortSignal): Promise<T> {
  const payload = new TextEncoder().encode(value === undefined ? "" : JSON.stringify(value));
  const response = await relayHostPost(path, payload, signal);
  if (!response.ok) {
    const message = (await response.text().catch(() => "")).trim();
    throw new Error(message || `Noveo Relay answered ${response.status}.`);
  }
  return await response.json() as T;
}

/** Opens native dialogs in Relay. Cancel leaves the existing grant unchanged. */
export async function hostAuthorize(): Promise<HostStatus> {
  return status(await post<unknown>("/host/setup"));
}

export async function hostRevoke(): Promise<void> {
  await post("/host/revoke");
}

export async function hostList(path = ""): Promise<{ files: string[]; truncated: boolean }> {
  const result = await post<{ files?: unknown; truncated?: unknown }>("/host/list", { path });
  if (!Array.isArray(result.files) || result.files.some((f) => typeof f !== "string")) throw new Error("Noveo Relay sent an invalid file list.");
  return { files: result.files, truncated: result.truncated === true };
}

export async function hostRead(path: string): Promise<string> {
  const result = await post<{ content?: unknown }>("/host/read", { path });
  if (typeof result.content !== "string") throw new Error("Noveo Relay sent an invalid file.");
  return result.content;
}

export async function hostWrite(path: string, content: string): Promise<number> {
  const result = await post<{ bytes?: unknown }>("/host/write", { path, content });
  if (typeof result.bytes !== "number") throw new Error("Noveo Relay sent an invalid write result.");
  return result.bytes;
}

export type HostRun = { code: number | null; output: string; note: string; timedOut: boolean };

export async function hostRun(command: string, signal?: AbortSignal): Promise<HostRun> {
  const id = crypto.randomUUID();
  try {
    const result = await post<{ code?: unknown; output?: unknown; note?: unknown; timedOut?: unknown }>("/host/run", { id, command, timeoutMs: 60_000 }, signal);
    if ((typeof result.code !== "number" && result.code !== null) || typeof result.output !== "string" || typeof result.note !== "string") throw new Error("Noveo Relay sent an invalid command result.");
    return { code: result.code, output: result.output, note: result.note, timedOut: result.timedOut === true };
  } catch (error) {
    if (!signal?.aborted) throw error;
    // Aborting fetch only drops the HTTP wait. This separate signed call terminates the native
    // process group, so Stop doesn't leave a build or dev server running on the user's machine.
    await post("/host/cancel", { id }).catch(() => {});
    return { code: 130, output: "", note: "[cancelled]", timedOut: false };
  }
}
