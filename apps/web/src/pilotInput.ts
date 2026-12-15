// The pilot's hands on the preview: click, type, set a value, press a key, scroll and move,
// each as synthetic events on the page's real elements, with the cursor showing where.
import { glide, ripple, say } from "./pilot";
import { labelOf, roleOf, tagOf, valueOf, visible } from "@noveo/page-snapshot";
import { PilotError, aim, after, describeEl, doc, element, pointOf, ready, sleep, win, type Target } from "./pilotPage";

type Mods = { ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean };
const NO_MODS: Mods = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
function mods(list: string[] | undefined): Mods {
  const m = new Set((list ?? []).map((s) => s.toLowerCase()));
  return {
    ctrlKey: m.has("ctrl") || m.has("control"),
    shiftKey: m.has("shift"),
    altKey: m.has("option") || m.has("alt"),
    metaKey: m.has("cmd") || m.has("command") || m.has("meta"),
  };
}

function mouse(el: Element, type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
  const W = win();
  const pointer = type.startsWith("pointer");
  const Ctor = type === "wheel" ? W.WheelEvent : pointer ? W.PointerEvent : W.MouseEvent;
  const bubbles = !/enter$|leave$/.test(type);
  return el.dispatchEvent(
    new Ctor(type, {
      bubbles, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons: /down/.test(type) ? 1 : 0, view: W,
      ...(pointer ? { pointerId: 1, pointerType: "mouse", isPrimary: true } : {}),
      ...extra,
    }),
  );
}

let hovered: Element | null = null;
function hover(el: Element | null, x: number, y: number) {
  if (hovered && hovered !== el && hovered.isConnected) for (const t of ["pointerout", "pointerleave", "mouseout", "mouseleave"]) mouse(hovered, t, x, y);
  if (el && el !== hovered) for (const t of ["pointerover", "pointerenter", "mouseover", "mouseenter"]) mouse(el, t, x, y);
  if (el) for (const t of ["pointermove", "mousemove"]) mouse(el, t, x, y);
  hovered = el;
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex='-1']), [contenteditable=''], [contenteditable=true]";

function focusAt(el: Element) {
  const target = (el.closest(FOCUSABLE) ?? el) as HTMLElement;
  target.focus?.({ preventScroll: true });
}

export type ClickInput = Target & { button?: "left" | "right" | "middle"; count?: number; modifier?: string[] };

export async function click(input: ClickInput): Promise<string> {
  ready();
  const named = element(input);
  say(`click ${named ? labelOf(named).slice(0, 28) || roleOf(named) : `${input.x},${input.y}`}`);
  const hit = await aim(input, true);
  const el = hit.el;
  if (!el) throw new PilotError("nothing_at_point", `nothing at ${hit.x},${hit.y}.`);
  if ((el as HTMLButtonElement).disabled) throw new PilotError("element_disabled", `${describeEl(el)} is disabled.`);
  const m = mods(input.modifier);
  const button = input.button === "right" ? 2 : input.button === "middle" ? 1 : 0;
  ripple();
  hover(el, hit.x, hit.y);
  const count = Math.max(1, Math.min(3, input.count ?? 1));
  for (let i = 1; i <= count; i++) {
    mouse(el, "pointerdown", hit.x, hit.y, { ...m, button, detail: i });
    mouse(el, "mousedown", hit.x, hit.y, { ...m, button, detail: i });
    if (i === 1) focusAt(el);
    mouse(el, "pointerup", hit.x, hit.y, { ...m, button, detail: i });
    mouse(el, "mouseup", hit.x, hit.y, { ...m, button, detail: i });
    // A dispatched click runs the element's activation behaviour: links follow, submit buttons submit, checkboxes toggle.
    if (button === 0) mouse(el, "click", hit.x, hit.y, { ...m, detail: i });
    else if (button === 2) mouse(el, "contextmenu", hit.x, hit.y, { ...m, button });
    else mouse(el, "auxclick", hit.x, hit.y, { ...m, button });
  }
  if (count === 2 && button === 0) mouse(el, "dblclick", hit.x, hit.y, { ...m, detail: 2 });
  await sleep(350);
  return after(`Clicked ${describeEl(el)} at ${hit.x},${hit.y}${count > 1 ? ` ×${count}` : ""}.`);
}

type TextField = HTMLInputElement | HTMLTextAreaElement;
const TEXT_INPUTS = new Set(["text", "search", "email", "url", "tel", "password", "number", "date", "time", "datetime-local", "month", "week", "color", ""]);
function textField(el: Element | null): TextField | null {
  if (!el) return null;
  const tag = tagOf(el);
  if (tag === "textarea") return el as TextField;
  if (tag === "input" && TEXT_INPUTS.has((el as HTMLInputElement).type)) return el as TextField;
  return null;
}
const editable = (el: Element | null): el is HTMLElement => !!el && !!(el as HTMLElement).isContentEditable;

/** Sets a field's value the way React notices: the native setter, then an input event. */
function setNative(el: TextField, value: string) {
  const W = win();
  const proto = tagOf(el) === "textarea" ? W.HTMLTextAreaElement.prototype : W.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new W.InputEvent("input", { bubbles: true, inputType: "insertText" }));
}

function selection(el: TextField): [number, number] {
  try {
    if (el.selectionStart !== null && el.selectionEnd !== null) return [el.selectionStart, el.selectionEnd];
  } catch {}
  return [el.value.length, el.value.length];
}

function caret(el: TextField, at: number) {
  try { el.setSelectionRange(at, at); } catch {}
}

/** Inserts text at the field's selection (or its end, for inputs without a selection API). */
function insert(el: Element, text: string) {
  const field = textField(el);
  if (field) {
    const [a, b] = selection(field);
    setNative(field, field.value.slice(0, a) + text + field.value.slice(b));
    caret(field, a + text.length);
    return true;
  }
  if (editable(el)) {
    // Deprecated, and still the only way to type into a contenteditable that fires input events and keeps undo.
    // oxlint-disable-next-line typescript/no-deprecated
    el.ownerDocument.execCommand("insertText", false, text);
    return true;
  }
  return false;
}

function key(el: Element, type: "keydown" | "keyup" | "keypress", k: string, m: Mods = NO_MODS) {
  const code = k.length === 1 ? (/[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : /\d/.test(k) ? `Digit${k}` : k === " " ? "Space" : "") : k;
  return el.dispatchEvent(new (win().KeyboardEvent)(type, { key: k, code, bubbles: true, cancelable: true, composed: true, ...m }));
}

export type TypeInput = Target & { text: string; delay_ms?: number };

export async function typeText(input: TypeInput): Promise<string> {
  ready();
  const text = input.text ?? "";
  say(`type "${text.slice(0, 24)}"`);
  const hit = await aim(input, false);
  if (hit?.el) {
    ripple();
    focusAt(hit.el);
  }
  const el = doc().activeElement;
  if (!el || el === doc().body || (!textField(el) && !editable(el)))
    throw new PilotError("no_text_target", `${el && el !== doc().body ? describeEl(el) : "nothing"} has keyboard focus, and it is not a text field. Pass the field's element_index.`);
  if (!hit) {
    const p = await pointOf(el);
    await glide(p.x, p.y);
  }
  const pace = input.delay_ms ?? (text.length > 40 ? 4 : 18);
  for (const ch of text) {
    if (key(el, "keydown", ch)) {
      key(el, "keypress", ch);
      insert(el, ch);
    }
    key(el, "keyup", ch);
    if (pace) await sleep(pace);
  }
  el.dispatchEvent(new (win().Event)("change", { bubbles: true }));
  return after(`Typed ${Array.from(text).length} characters into ${describeEl(el)}.`);
}

export type SetValueInput = Target & { value: string };

export async function setValue(input: SetValueInput): Promise<string> {
  ready();
  const el = element(input);
  if (!el) throw new PilotError("missing_target", "set_value needs element_index (or element_token) from get_window_state.");
  say(`set ${labelOf(el).slice(0, 20) || roleOf(el)}`);
  const p = await pointOf(el);
  await glide(p.x, p.y);
  ripple();
  const W = win();
  const tag = tagOf(el);
  const want = String(input.value ?? "");
  if (tag === "select") {
    const sel = el as HTMLSelectElement;
    const opt = [...sel.options].find((o) => o.value.toLowerCase() === want.toLowerCase() || o.text.trim().toLowerCase() === want.toLowerCase());
    if (!opt) throw new PilotError("value_not_found", `no option "${want}" in ${describeEl(el)}; options: ${[...sel.options].map((o) => `"${o.text.trim()}"`).join(", ")}.`);
    sel.focus();
    Object.getOwnPropertyDescriptor(W.HTMLSelectElement.prototype, "value")!.set!.call(sel, opt.value);
    sel.dispatchEvent(new W.Event("input", { bubbles: true }));
    sel.dispatchEvent(new W.Event("change", { bubbles: true }));
  } else if (tag === "input" && ["checkbox", "radio"].includes((el as HTMLInputElement).type)) {
    const box = el as HTMLInputElement;
    const on = !/^(false|0|off|no|unchecked)$/i.test(want.trim());
    if (box.checked !== on) mouse(box, "click", p.x, p.y);
  } else if (tag === "input" && (el as HTMLInputElement).type === "range") {
    setNative(el as TextField, want);
    el.dispatchEvent(new W.Event("change", { bubbles: true }));
  } else if (textField(el)) {
    (el as HTMLElement).focus();
    setNative(el as TextField, want);
    el.dispatchEvent(new W.Event("change", { bubbles: true }));
  } else if (editable(el)) {
    el.focus();
    el.textContent = want;
    el.dispatchEvent(new W.InputEvent("input", { bubbles: true }));
  } else {
    throw new PilotError("not_settable", `${describeEl(el)} has no value to set; use click or type_text.`);
  }
  await sleep(200);
  return after(`Set ${describeEl(el)} to "${valueOf(el) ?? want}".`);
}

const KEY_NAMES: Record<string, string> = {
  return: "Enter", enter: "Enter", esc: "Escape", escape: "Escape", tab: "Tab", space: " ", spacebar: " ",
  backspace: "Backspace", delete: "Delete", del: "Delete", forwarddelete: "Delete", up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight",
  arrowup: "ArrowUp", arrowdown: "ArrowDown", arrowleft: "ArrowLeft", arrowright: "ArrowRight", home: "Home", end: "End", pageup: "PageUp", pagedown: "PageDown",
};
const normKey = (k: string) => KEY_NAMES[k.toLowerCase()] ?? (/^f\d{1,2}$/i.test(k) ? k.toUpperCase() : k);

function tabTo(from: Element, back: boolean) {
  const list = [...doc().querySelectorAll(FOCUSABLE)].filter((e) => visible(e)) as HTMLElement[];
  if (!list.length) return;
  const i = list.indexOf(from as HTMLElement);
  const next = list[(i + (back ? -1 : 1) + list.length) % list.length]!;
  next.focus();
}

/** What a real key press would do by default (synthetic key events do nothing on their own). */
function defaultAction(el: Element, k: string, m: Mods) {
  const field = textField(el);
  const tag = tagOf(el);
  const role = roleOf(el);
  const command = m.ctrlKey || m.metaKey;
  const W = win();
  if (k === "Tab") return tabTo(el, m.shiftKey);
  if (k === "Enter") {
    if (tag === "textarea" || editable(el)) return void insert(el, "\n");
    if (field && (el as HTMLInputElement).form) return (el as HTMLInputElement).form!.requestSubmit();
    if (["button", "link"].includes(role) || tag === "summary") return (el as HTMLElement).click();
    return;
  }
  if (k === " ") {
    if (field || editable(el)) return void insert(el, " ");
    if (["button", "checkbox", "radio", "switch"].includes(role) || tag === "summary") return (el as HTMLElement).click();
    return W.scrollBy({ top: (m.shiftKey ? -0.85 : 0.85) * W.innerHeight });
  }
  if (tag === "select" && (k === "ArrowDown" || k === "ArrowUp")) {
    const sel = el as HTMLSelectElement;
    const i = Math.max(0, Math.min(sel.options.length - 1, sel.selectedIndex + (k === "ArrowDown" ? 1 : -1)));
    if (i !== sel.selectedIndex) {
      sel.selectedIndex = i;
      sel.dispatchEvent(new W.Event("input", { bubbles: true }));
      sel.dispatchEvent(new W.Event("change", { bubbles: true }));
    }
    return;
  }
  if (field) {
    const [a, b] = selection(field);
    if (command && k.toLowerCase() === "a") return field.select();
    if (k === "Backspace" || k === "Delete") {
      const [s, e] = a !== b ? [a, b] : k === "Backspace" ? [Math.max(0, a - 1), a] : [a, Math.min(field.value.length, a + 1)];
      setNative(field, field.value.slice(0, s) + field.value.slice(e));
      return caret(field, s);
    }
    if (k === "ArrowLeft") return caret(field, Math.max(0, a - 1));
    if (k === "ArrowRight") return caret(field, Math.min(field.value.length, b + 1));
    if (k === "Home") return caret(field, 0);
    if (k === "End") return caret(field, field.value.length);
    if (k.length === 1 && !command) return void insert(el, m.shiftKey ? k.toUpperCase() : k);
    return;
  }
  if (editable(el)) {
    // The same as insertText above: no other way keeps the editor's input events and undo.
    // oxlint-disable-next-line typescript/no-deprecated
    if (k === "Backspace") return void el.ownerDocument.execCommand("delete");
    // oxlint-disable-next-line typescript/no-deprecated
    if (k === "Delete") return void el.ownerDocument.execCommand("forwardDelete");
    if (k.length === 1 && !command) return void insert(el, k);
    return;
  }
  const step: Record<string, number> = { ArrowDown: 40, ArrowUp: -40, PageDown: W.innerHeight * 0.85, PageUp: -W.innerHeight * 0.85 };
  if (k in step) return W.scrollBy({ top: step[k] });
  if (k === "Home") return W.scrollTo({ top: 0 });
  if (k === "End") return W.scrollTo({ top: doc().documentElement.scrollHeight });
}

export type PressInput = Target & { key: string; modifiers?: string[] };

export async function pressKey(input: PressInput): Promise<string> {
  ready();
  const k = normKey(input.key || "Enter");
  const m = mods(input.modifiers);
  const combo = [...(input.modifiers ?? []), k === " " ? "Space" : k].join("+");
  say(`press ${combo}`);
  const hit = await aim(input, false);
  if (hit?.el) focusAt(hit.el);
  const el = (doc().activeElement ?? doc().body) as HTMLElement;
  if (!hit && el !== doc().body) {
    const p = await pointOf(el);
    await glide(p.x, p.y);
  }
  const go = key(el, "keydown", k, m);
  if (go && k.length === 1) key(el, "keypress", k, m);
  if (go) defaultAction(el, k, m);
  key(el, "keyup", k, m);
  await sleep(350);
  return after(`Pressed ${combo} on ${el === doc().body ? "the page" : describeEl(el)}.`);
}

export type ScrollInput = Target & { direction?: "up" | "down" | "left" | "right"; amount?: number; by?: "line" | "page" };

/** Whether `e` scrolls on that axis (its own overflow allows it and its content is larger). */
function scrollsOn(e: Element, axis: "x" | "y") {
  const s = win().getComputedStyle(e);
  return axis === "y" ? /(auto|scroll|overlay)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 : /(auto|scroll|overlay)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1;
}

/** Room left to scroll `e` by (dx, dy): false at its end that way. */
function hasRoom(e: Element, dx: number, dy: number) {
  if (dy > 0) return e.scrollTop + e.clientHeight < e.scrollHeight - 1;
  if (dy < 0) return e.scrollTop > 0;
  if (dx > 0) return e.scrollLeft + e.clientWidth < e.scrollWidth - 1;
  return e.scrollLeft > 0;
}

/**
 * What a wheel at `el` would scroll, as a browser chains it: the nearest scroll container with room
 * that way, else the page. Null when nothing can move (the page is at its end too).
 */
function scrollTarget(el: Element | null, dx: number, dy: number): Element | null {
  const axis = dy !== 0 ? "y" : "x";
  const page = doc().scrollingElement ?? doc().documentElement;
  for (let e = el; e && e !== doc().documentElement && e !== doc().body; e = e.parentElement) {
    if (scrollsOn(e, axis) && hasRoom(e, dx, dy)) return e;
  }
  return hasRoom(page, dx, dy) ? page : null;
}

/** Two frames: layout, lazy images' observers and scroll listeners have run. */
const settled = () => new Promise<void>((r) => win().requestAnimationFrame(() => win().requestAnimationFrame(() => r())));

export async function scroll(input: ScrollInput): Promise<string> {
  ready();
  const dir = input.direction ?? "down";
  const amount = Math.max(1, Math.min(50, input.amount ?? 3));
  say(`scroll ${dir}`);
  const W = win();
  // A stale or missing element (the page re-rendered since get_window_state) still scrolls: at the
  // viewport's centre, as a person's wheel would, and the result says so.
  let note = "";
  let hit = await aim(input, false).catch((e: unknown) => {
    if (!(e instanceof PilotError)) throw e;
    note = ` (${e.message.split(":")[0]}: scrolled the page instead)`;
    return null;
  });
  if (!hit) {
    const c = { x: Math.round(W.innerWidth / 2), y: Math.round(W.innerHeight / 2) };
    await glide(c.x, c.y);
    hit = { el: doc().elementFromPoint(c.x, c.y), ...c };
  }
  const sign = dir === "down" || dir === "right" ? 1 : -1;
  const [ux, uy] = dir === "down" || dir === "up" ? [0, sign] : [sign, 0];
  const box = scrollTarget(hit.el, ux, uy);
  const page = doc().scrollingElement ?? doc().documentElement;
  if (!box) return `Already at the ${dir === "down" ? "bottom" : dir === "up" ? "top" : dir === "left" ? "left edge" : "right edge"}: nothing scrolls further ${dir}.${note}`;
  const unit = input.by === "page" ? (box === page ? W.innerHeight : box.clientHeight) * 0.85 : 100;
  const d = amount * unit;
  const [dx, dy] = [ux * d, uy * d];
  if (hit.el) mouse(hit.el, "wheel", hit.x, hit.y, { deltaX: dx, deltaY: dy });
  // Instant, so the position read back below is where it ended (a smooth scroll may still be moving).
  box.scrollBy({ left: dx, top: dy, behavior: "instant" as ScrollBehavior });
  await settled();
  await sleep(120);
  const where = box === page
    ? `page scrolled to ${Math.round(W.scrollX)},${Math.round(W.scrollY)} of ${page.scrollWidth}x${page.scrollHeight}`
    : `${describeEl(box)} scrolled to ${Math.round(box.scrollLeft)},${Math.round(box.scrollTop)} of ${box.scrollWidth}x${box.scrollHeight}`;
  const end = !hasRoom(box, dx, dy) ? ` It's at the ${dir === "down" ? "bottom" : dir === "up" ? "top" : "edge"} now.` : "";
  return `Scrolled ${dir} ${amount} ${input.by ?? "line"}${amount > 1 ? "s" : ""}: ${where}.${end}${note} Frames moved; call get_window_state to see them.`;
}

export async function moveCursor(input: { x: number; y: number }): Promise<string> {
  ready();
  say(`move ${Math.round(input.x)},${Math.round(input.y)}`);
  await glide(input.x, input.y);
  const el = doc().elementFromPoint(input.x, input.y);
  hover(el, input.x, input.y);
  await sleep(200);
  return `Cursor at ${Math.round(input.x)},${Math.round(input.y)}${el ? `, hovering ${describeEl(el)}` : ""}.`;
}
