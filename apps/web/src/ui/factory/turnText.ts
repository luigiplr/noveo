// How a turn reads in the Chat: a tool call in a few words, the cursor's badge, a screenshot's
// thumbnail, and a model's refusal or a turn's error as one line with what to do.
import type { ModelTrouble } from "@/modelRetry";
import { presetOf, type ModelSettings } from "../settings";
import { oauthOf } from "../oauth";
import { modelLabel } from "../modelNames";
import { takeRefusal } from "../oauth/refusal.ts";


/** v0id-browser's tools (src/mcp/browserServer.ts) that act on the panel with the cursor. */
export const BROWSER_TOOLS = new Set(["get_window_state", "click", "type_text", "set_value", "press_key", "scroll", "move_cursor", "navigate"]);

/** A browser tool call in a few words, for the transcript. */
export function browserArg(name: string, i: Record<string, unknown>): string {
  const at = i.element_index !== undefined ? `[${String(i.element_index)}]` : i.element_token ? String(i.element_token) : i.x !== undefined ? `${String(i.x)},${String(i.y)}` : "";
  const extra = name === "type_text" ? `"${String(i.text ?? "").slice(0, 40)}"` : name === "press_key" ? [...((i.modifiers as string[]) ?? []), i.key].join("+")
    : name === "set_value" ? `= "${String(i.value ?? "").slice(0, 40)}"` : name === "scroll" ? String(i.direction ?? "") : name === "navigate" ? String(i.path ?? "/")
    : name === "get_window_state" && i.query ? `"${String(i.query)}"` : "";
  return [at, extra].filter(Boolean).join(" ");
}

/** What the cursor's badge says for a tool. */
export function doing(name: string, input: Record<string, unknown>): string | null {
  const s = (k: string) => String(input[k] ?? "");
  switch (name) {
    case "write_file": return `writing ${s("path")}`;
    case "edit_file": return `editing ${s("path")}`;
    case "read_file": return `reading ${s("path")}`;
    case "list_files": return "looking at the files";
    case "format_files": return "formatting files";
    case "host_write_file": return `writing native ${s("path")}`;
    case "host_edit_file": return `editing native ${s("path")}`;
    case "host_read_file": return `reading native ${s("path")}`;
    case "host_list_files": return "looking at native files";
    case "host_run": return `native $ ${s("command").slice(0, 40)}`;
    case "check_preview": return `checking ${s("path") || "the page"}`;
    case "diagnostics": return "checking for problems";
    case "design_review": return "reviewing the design";
    case "audit_page": return "auditing the page";
    case "security_check": return "checking security";
    case "open_pull_request": return "opening a pull request";
    case "check_everything": return "checking everything";
    case "db_schema": case "db_query": case "migrate": case "query_sqlite": return "working on the database";
    case "query_data": return "querying data files";
    case "generate_image": return "making an image";
    case "optimize_images": return "optimizing images";
    case "convert_media": return `converting ${s("path")}`;
    case "make_pdf": return "making a PDF";
    case "run_python": return "running Python";
    case "diff_since": return "looking at what changed";
    case "restore": return `going back to ${s("ref")}`;
    case "directions": return s("action") === "start" ? "trying another way" : s("action") === "switch" ? `switching to ${s("name")}` : "looking at the directions";
    case "run": return `$ ${s("command").slice(0, 40)}`;
    case "spawn_agent": return `sub-agent: ${s("description").slice(0, 48)}`;
    case "ask_user": return "waiting for your answer";
    default: return null;
  }
}


/** A small JPEG of a screenshot for the transcript (the model gets the full one). */
export async function thumbnail(data: string, mimeType: string, width = 560): Promise<string | undefined> {
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: mimeType }));
    const scale = Math.min(1, width / bmp.width);
    const canvas = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
    return await new Promise<string>((r) => { const f = new FileReader(); f.onload = () => r(String(f.result)); f.readAsDataURL(blob); });
  } catch {
    return undefined;
  }
}


/** A refused sign-in or key, or a provider that kept failing, as one line with what to do. */
export function troubleText(t: ModelTrouble, s: ModelSettings): string {
  let name = presetOf(s.preset).label;
  if (presetOf(s.preset).group === "selfhosted") try { name = new URL(s.baseUrl).host; } catch {}
  if (t.kind === "auth") {
    return s.preset === "chatgpt" || oauthOf(s.preset)
      ? `Your ${name} sign-in has expired. Sign in again in Settings.`
      : `${name} rejected the API key (HTTP ${t.status}). Check it in Settings.`;
  }
  if (t.kind === "hop") return t.detail;
  if (t.kind === "stalled") return `${name} stopped answering partway through. Send “continue” to pick up from here.`;
  if (t.kind === "refused") {
    const via = t.via === "relay" ? " through Noveo Relay" : t.via === "extension" ? " through Noveo Network" : "";
    return `${name} refused the request${via} (HTTP ${t.status})${t.detail ? `: “${t.detail.replace(/[.\s]+$/, "")}.”` : "."}`;
  }
  // The provider's own message says which kind of 429 it is (a usage limit, or a refusal).
  if (t.detail) return `${name} answered${t.status ? ` HTTP ${t.status}` : ""}: “${t.detail.replace(/[.\s]+$/, "")}.” Retry in a minute, or pick another model.`;
  return `${name} is unavailable right now${t.status ? ` (HTTP ${t.status})` : ""}. Retry in a minute, or pick another model.`;
}

/** Anthropic's refusal categories (`stop_details.category`) in plain words; others show as sent. */
const FILTERS: Record<string, string> = {
  cyber: "cybersecurity",
  bio: "biology",
  frontier_llm: "AI development",
  reasoning_extraction: "reasoning extraction",
  general_harms: "harmful content",
};

/** A turn's error as one line, with what to do about it. */
export function explain(err: string, s: ModelSettings): string {
  const blocked = err.match(/[\w.-]+(?::\d+)? doesn't allow requests from a browser tab\./);
  if (blocked) return `${blocked[0]} Pick another model source in Settings.`;
  // libfx reports a reply cut off by the provider's safety filter (OpenAI's finish_reason
  // "content_filter", which Anthropic's stop_reason "refusal" maps to) as a bare code.
  if (/\bContentFiltered\b/.test(err)) {
    const who = `${presetOf(s.preset).label}${s.model ? ` ${modelLabel(s.model)}` : ""}`;
    const r = takeRefusal();
    const filter = r?.category ? `${FILTERS[r.category] ?? r.category.replace(/_/g, " ")} filter` : "safety filter";
    const why = r?.explanation ? ` ${r.explanation.replace(/[.\s]+$/, "")}.` : "";
    return `${who} stopped the reply because its ${filter} flagged it.${why} Retry, reword the request, or pick another model.`;
  }
  if (err.includes("HostStreamFailed") || /Failed to fetch|NetworkError/i.test(err)) {
    if (s.preset === "gateway") return "The model request failed. Check the AI Gateway key in Settings.";
    let host = s.baseUrl;
    try { host = new URL(s.baseUrl).host; } catch {}
    return `Couldn't reach ${host}.`;
  }
  let msg: unknown = err;
  try { const j = JSON.parse(err); msg = j?.message ?? j?.error?.message ?? err; } catch {}
  return String(msg).split("\n")[0]!.slice(0, 300);
}
