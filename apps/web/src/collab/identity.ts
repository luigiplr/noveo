// Who you are in a shared session: the name you gave (kept in this browser) and the colours
// people are shown in, worked out the same way in every browser.

/** Soft pastels, one per person, around the hue circle so neighbours in the list look different.
 *  Dark text (text-black/80) reads on every one of them. */
export const COLORS = ["#fca5a5", "#fdba74", "#fcd34d", "#bef264", "#86efac", "#5eead4", "#7dd3fc", "#a5b4fc", "#c4b5fd", "#f9a8d4"];
const NAME_KEY = "noveo.collab.name";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };
/** The name you gave, or null until you've given one (asked once, the first time you share or join). */
export const savedName = () => read(NAME_KEY);
/** A name's place in COLORS (FNV-1a over its lowercase form): the same name, the same colour. */
function colorIndex(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.trim().toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193);
  return (h >>> 0) % COLORS.length;
}
export const colorFor = (name: string) => COLORS[colorIndex(name)]!;
export const myColor = () => colorFor(savedName() || "Guest");

/** Colours for everyone here: each by name, and when two names land on the same colour, the
 *  one who came later takes the next free one. Every browser sees the same people in the same
 *  order (by client id), so everyone works out the same colours; nobody's own claim is trusted. */
export function colorsFor(people: Array<{ id: number; name: string }>): Map<number, string> {
  const taken = new Set<number>(), out = new Map<number, string>();
  for (const p of [...people].sort((a, b) => a.id - b.id)) {
    let i = colorIndex(p.name);
    for (let k = 0; k < COLORS.length && taken.has(i); k++) i = (i + 1) % COLORS.length;
    taken.add(i);
    out.set(p.id, COLORS[i]!);
  }
  return out;
}
/** Keeps the name you're shown by in this browser. */
export const saveName = (name: string) => write(NAME_KEY, name);
