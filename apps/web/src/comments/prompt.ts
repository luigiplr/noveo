// A comment handed to the agent, as the chat message it becomes: the comment in the message's
// text, and each one's spot on the page (source location, component, element) as an attached
// note the chat shows as a chip, like a picked element.
import type { Anchor, Thread } from "./model";

/** The chat shows a file with this name as a chip, like a picked element (src/ui/selection.ts PICK_FILE). */
const CHIP = "Selected: ";

const quote = (t: string) => (t.length > 140 ? `${t.slice(0, 140)}…` : t);
const where = (a: Anchor) => a.file ? `${a.file}${a.line ? `:${a.line}${a.col ? `:${a.col}` : ""}` : ""}` : "unknown (search for its text or classes)";
const chipFor = (a: Anchor) => a.component ? `${a.component}${a.file ? ` · ${a.file}${a.line ? `:${a.line}` : ""}` : ""}` : a.file ?? a.tag;

/** One comment's context, as the model reads it. */
function describeThread(th: Thread, nameOf: (id: string, name: string) => string, n?: number): string {
  const a = th.anchor;
  return [
    "A comment pinned to this element of the preview. Change the app so it is addressed, then call reply_to_comment with addressed: true and a line on what changed.",
    `Comment: ${n ? `#${n} ` : ""}(id ${th.id})`,
    `Route: ${a.route}`,
    `Source: ${where(a)}`,
    a.component ? `Component: ${a.component}` : "",
    `Element: ${a.tag}${a.text ? ` "${a.text}"` : ""}`,
    `Selector: ${a.selector}`,
    `Comment (${nameOf(th.author.id, th.author.name)}): ${th.text}`,
    ...th.replies.map((r) => `Reply (${nameOf(r.author.id, r.author.name)}): ${r.text}`),
  ].filter(Boolean).join("\n");
}

/** The message for one comment or several: its text, and one note per comment. */
export function agentMessage(threads: Thread[], nameOf: (id: string, name: string) => string = (_, n) => n || "Someone", numberOf: (id: string) => number | undefined = () => undefined) {
  const one = threads.length === 1;
  const text = one
    ? `Fix this comment on ${threads[0]!.anchor.route}: ${quote(threads[0]!.text)}`
    : `Fix these ${threads.length} comments on ${threads[0]?.anchor.route ?? "/"}. Each one's note says where it is.`;
  const files = threads.map((th, i) => ({
    name: `${CHIP}${one ? "Comment" : `Comment ${i + 1}`} on ${chipFor(th.anchor)}`,
    text: describeThread(th, nameOf, numberOf(th.id)),
  }));
  return { text, files };
}
