// Visual edit's source edits: finding the picked element's JSX and changing it there.   node --test scripts/quickEdit.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { findByDom, inspectAt, locateAt, planTextEdit, setAttr, setClasses, setText } from "../src/ui/quickEdit.ts";

const page = { path: "app/page.jsx", text: "export default function Page() {\n  return <h1 className=\"x\">Hello there</h1>;\n}\n" };

const hero = `import Image from "next/image";
import { cn } from "@/lib/utils";

export function Hero({ title, className }) {
  return (
    <section className="flex flex-col gap-6 px-6 py-24">
      <h1 className="text-5xl font-semibold tracking-tight">
        Plan trips with friends
      </h1>
      <p className='text-lg text-ink/70'>{"Shared lists & budgets"}</p>
      <h2>{title}</h2>
      <Image src="/hero.jpg" alt="" width={800} height={600} />
      <div className={cn("rounded-xl p-4", className)}>Box</div>
      <ul>{["One", "Two"].map((x) => <li key={x} className="py-1">{x}</li>)}</ul>
    </section>
  );
}
`;
const at = (code, needle) => code.indexOf(needle);

test("text that appears once is replaced in its file", () => {
  assert.deepEqual(planTextEdit([page], "Hello there", "  Hi   you "), { path: "app/page.jsx", text: page.text.replace("Hello there", "Hi you") });
});

test("text found in an outer component's file is edited there", () => {
  const button = { path: "app/Button.jsx", text: "export const Button = ({ children }) => <button>{children}</button>;\n" };
  const home = { path: "app/page.jsx", text: "<Button>Save changes</Button>" };
  assert.equal(planTextEdit([button, home, home], "Save changes", "Save")?.path, "app/page.jsx");
});

test("text in a list of data is edited where it is written", () => {
  const data = { path: "app/page.jsx", text: `const plans = [{ name: "Starter", price: 9 }];\nexport default () => plans.map((p) => <b className="Starter">{p.name}</b>);\n` };
  assert.equal(planTextEdit([data], "Starter", "Basic")?.text, data.text.replace('"Starter", price', '"Basic", price'));
});

test("ambiguous, missing or unchanged text edits go to the agent", () => {
  assert.equal(planTextEdit([{ path: "a.jsx", text: "<p>Go</p><p>Go</p>" }], "Go", "Run"), null);
  assert.equal(planTextEdit([page, { path: "b.jsx", text: "<b>Hello there</b>" }], "Hello there", "Hi"), null);
  assert.equal(planTextEdit([page], "Goodbye", "Hi"), null);
  assert.equal(planTextEdit([page], "Hello there", "Hello there "), null);
  assert.equal(planTextEdit([page], "Hello there", ""), null);
  // Part of a longer word is not the element's text.
  assert.equal(planTextEdit([{ path: "a.jsx", text: "<p>Saved</p>" }], "Save", "Keep"), null);
});

test("text JSX would read as code is written as a string", () => {
  assert.equal(planTextEdit([page], "Hello there", "Hi {name}")?.text, page.text.replace("Hello there", '{"Hi {name}"}'));
  assert.equal(planTextEdit([page], "Hello there", "a <b> & c")?.text, page.text.replace("Hello there", '{"a <b> & c"}'));
});

test("locates the element at a source line, by name", () => {
  assert.equal(locateAt(hero, 7, 6, ["h1"]), at(hero, "<h1"));
  assert.equal(locateAt(hero, 7, 7, ["h1"]), at(hero, "<h1"));
  // A frame inside the element, or a name that only fits one of them.
  assert.equal(locateAt(hero, 8, 0, ["h1"]), at(hero, "<h1"));
  assert.equal(locateAt(hero, 12, 6, ["Image"]), at(hero, "<Image"));
  assert.equal(locateAt(hero, 12, 6, ["video"]), null);
});

test("finds the element from the page when there is no source location", () => {
  const files = [{ path: "components/hero.jsx", text: hero }, page];
  assert.deepEqual(findByDom(files, { tag: "h1", classes: "text-5xl font-semibold tracking-tight", text: "Plan trips with friends" }), { path: "components/hero.jsx", start: at(hero, "<h1") });
  assert.deepEqual(findByDom(files, { tag: "h1", classes: "x", text: "Hello there" }), { path: "app/page.jsx", start: at(page.text, "<h1") });
  // A class the page lacks, or other text: not this element.
  assert.equal(findByDom(files, { tag: "h1", classes: "text-5xl", text: "Plan trips with friends" }), null);
  assert.equal(findByDom(files, { tag: "h1", classes: "x", text: "Bye" }), null);
  // Two that fit as well as each other: ambiguous.
  assert.equal(findByDom([{ path: "a.jsx", text: '<><p className="a">Hi</p><p className="a">Hi</p></>' }], { tag: "p", classes: "a", text: "Hi" }), null);
});

test("reads what the source says about an element", () => {
  const h1 = inspectAt(hero, at(hero, "<h1"));
  assert.deepEqual(h1.classes, { kind: "literal", value: "text-5xl font-semibold tracking-tight", forwards: false });
  assert.deepEqual(h1.text, { kind: "text", value: "Plan trips with friends" });
  assert.deepEqual(inspectAt(hero, at(hero, "<p ")).text, { kind: "literal", value: "Shared lists & budgets" });
  assert.deepEqual(inspectAt(hero, at(hero, "<h2")).text, { kind: "dynamic" });
  assert.deepEqual(inspectAt(hero, at(hero, "<div")).classes, { kind: "call", value: "rounded-xl p-4", forwards: true });
  assert.equal(inspectAt(hero, at(hero, "<li")).repeated, true);
  assert.equal(inspectAt(hero, at(hero, "<Image")).attrs.src, "/hero.jpg");
  assert.equal(inspectAt(hero, at(hero, "<Image")).attrs.width, null);
  assert.equal(inspectAt(hero, 3), null);
});

test("class edits change only the class string", () => {
  const h1 = at(hero, "<h1");
  const r = setClasses(hero, h1, (c) => c.replace("text-5xl", "text-6xl"));
  assert.equal(r.code, hero.replace('"text-5xl font', '"text-6xl font'));
  assert.equal(r.delta, 0);
  // Single quotes stay single quotes; a class helper's string is the one edited.
  assert.equal(setClasses(hero, at(hero, "<p "), (c) => `${c} italic`).code, hero.replace("'text-lg text-ink/70'", "'text-lg text-ink/70 italic'"));
  assert.equal(setClasses(hero, at(hero, "<div"), () => "rounded-2xl p-4").code, hero.replace('cn("rounded-xl p-4"', 'cn("rounded-2xl p-4"'));
  // No className yet: one is added after the name. Emptied: the attribute goes.
  assert.equal(setClasses(hero, at(hero, "<h2"), () => "text-xl").code, hero.replace("<h2>", '<h2 className="text-xl">'));
  assert.equal(setClasses(page.text, at(page.text, "<h1"), () => "").code, page.text.replace(' className="x"', ""));
});

test("a className made at run time is left to the agent", () => {
  const code = "const A = ({ on }) => <div className={on ? 'a' : 'b'}>x</div>;";
  assert.deepEqual(setClasses(code, at(code, "<div"), () => "p-4"), { error: "dynamic-class" });
  assert.deepEqual(setClasses(code, 0, () => "p-4"), { error: "not-found" });
});

test("text edits keep the whitespace around the text", () => {
  const h1 = at(hero, "<h1");
  const r = setText(hero, h1, "Plan trips with friends", "Plan a trip");
  assert.equal(r.code, hero.replace("Plan trips with friends", "Plan a trip"));
  assert.equal(setText(hero, at(hero, "<p "), "Shared lists & budgets", 'Lists "and" budgets').code, hero.replace('{"Shared lists & budgets"}', '{"Lists \\"and\\" budgets"}'));
  assert.deepEqual(setText(hero, at(hero, "<h2"), "Hi", "Bye"), { error: "dynamic-text" });
  assert.deepEqual(setText(hero, h1, "Something else", "Bye"), { error: "changed" });
  assert.deepEqual(setText(hero, h1, "Plan trips with friends", "  "), { error: "empty" });
});

test("attribute edits set, add and remove string attributes", () => {
  const img = at(hero, "<Image");
  assert.equal(setAttr(hero, img, "src", "/trip.jpg").code, hero.replace('src="/hero.jpg"', 'src="/trip.jpg"'));
  assert.equal(setAttr(hero, img, "alt", "Friends on a hill").code, hero.replace('alt=""', 'alt="Friends on a hill"'));
  assert.equal(setAttr(hero, img, "alt", null).code, hero.replace(' alt=""', ""));
  assert.equal(setAttr(hero, img, "title", "Trip").code, hero.replace("height={600}", 'height={600} title="Trip"'));
  assert.deepEqual(setAttr(hero, img, "width", "10"), { error: "dynamic-attr" });
});
