// The design panel's controls as Tailwind classes.   node --test scripts/designClasses.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { burstLabel, nounOf } from "../src/ui/design/labels.ts";
import { classFor, classTools, customColor, nudge, paletteRows, sizeValue, spaceValue, SPACING, stepOf, themeColors, themeNames } from "../src/ui/design/tailwind.ts";

const theme = `@import "tailwindcss";
@theme {
  --color-brand: oklch(0.62 0.17 45);
  --color-ink: oklch(0.2 0.02 45);
  --text-display: 4.5rem;
  --text-display--line-height: 1;
  --radius-card: 14px;
}
.x { color: red; }`;
const tw = classTools(theme);

test("reads each control's value from the classes", () => {
  const c = "flex flex-col items-center gap-4 px-6 py-2 pt-8 text-lg font-semibold text-center text-brand bg-white border-2 border-ink rounded-lg shadow-md opacity-80 w-1/2 h-[320px] md:text-xl hover:bg-ink";
  assert.equal(tw.read(c, "display"), "flex");
  assert.equal(tw.read(c, "flexDir"), "col");
  assert.equal(tw.read(c, "items"), "center");
  assert.equal(tw.read(c, "gap"), "4");
  assert.equal(tw.read(c, "fontSize"), "lg");
  assert.equal(tw.read(c, "fontWeight"), "semibold");
  assert.equal(tw.read(c, "textAlign"), "center");
  assert.equal(tw.read(c, "textColor"), "brand");
  assert.equal(tw.read(c, "bgColor"), "white");
  assert.equal(tw.read(c, "borderWidth"), "2");
  assert.equal(tw.read(c, "borderColor"), "ink");
  assert.equal(tw.read(c, "radius"), "lg");
  assert.equal(tw.read(c, "shadow"), "md");
  assert.equal(tw.read(c, "opacity"), "80");
  assert.equal(tw.read(c, "w"), "1/2");
  assert.equal(tw.read(c, "h"), "[320px]");
  assert.equal(tw.read(c, "justify"), null);
  assert.deepEqual(tw.sides(c, "p"), { t: "8", r: "6", b: "2", l: "6" });
  assert.deepEqual(tw.sides("-mt-4 mx-auto", "m"), { t: "-4", r: "auto", b: null, l: "auto" });
  assert.equal(tw.read("border rounded shadow", "borderWidth"), "1");
  assert.equal(tw.read("border rounded shadow", "radius"), "DEFAULT");
});

test("the project's theme names land in the right group", () => {
  assert.equal(tw.read("text-display text-brand", "fontSize"), "display");
  assert.equal(tw.read("text-display text-brand", "textColor"), "brand");
  assert.equal(tw.read("rounded-card", "radius"), "card");
  assert.equal(tw.apply("text-display text-brand", "fontSize", "lg"), "text-lg text-brand");
});

test("a new value replaces the old class where it stood", () => {
  assert.equal(tw.apply("mt-4 text-sm font-bold", "fontSize", "xl"), "mt-4 text-xl font-bold");
  assert.equal(tw.apply("mt-4 font-bold", "fontSize", "xl"), "mt-4 font-bold text-xl");
  assert.equal(tw.apply("text-red-500 text-sm", "textColor", "[#ff0000]"), "text-[#ff0000] text-sm");
  assert.equal(tw.apply("text-sm text-red-500", "textColor", null), "text-sm");
  assert.equal(tw.apply("border border-ink", "borderWidth", "4"), "border-4 border-ink");
  assert.equal(tw.apply("block p-4", "display", "flex"), "flex p-4");
  assert.equal(tw.apply("rounded-md", "radius", "DEFAULT"), "rounded");
  // Breakpoint and state classes are left alone.
  assert.equal(tw.apply("text-sm md:text-lg hover:text-xl", "fontSize", "base"), "text-base md:text-lg hover:text-xl");
});

test("padding and margin are written in as few classes as say them", () => {
  assert.equal(tw.setSide("p-4 text-sm", "p", "t", "8"), "pt-8 pb-4 px-4 text-sm");
  assert.equal(tw.setSide("pt-8 pb-4 px-4 text-sm", "p", "t", "4"), "p-4 text-sm");
  assert.equal(tw.setSide("px-2", "p", "l", "6"), "pr-2 pl-6");
  assert.equal(tw.setSide("py-2 px-4", "p", "all", null), "");
  assert.equal(tw.setSide("mx-auto", "m", "t", "-2"), "-mt-2 mx-auto");
  assert.equal(tw.setSide("", "p", "b", "3"), "pb-3");
});

test("class names for values", () => {
  assert.equal(classFor("borderWidth", "1"), "border");
  assert.equal(classFor("shadow", "DEFAULT"), "shadow");
  assert.equal(classFor("ml", "-4"), "-ml-4");
  assert.equal(classFor("display", "inline-flex"), "inline-flex");
});

test("typed sizes and colours", () => {
  assert.equal(sizeValue("64"), "64");
  assert.equal(sizeValue("1/3"), "1/3");
  assert.equal(sizeValue(" full "), "full");
  assert.equal(sizeValue("320px"), "[320px]");
  assert.equal(sizeValue("50%"), "[50%]");
  assert.equal(sizeValue(""), null);
  assert.equal(sizeValue("wide"), undefined);
  assert.equal(customColor("#FF0000"), "[#ff0000]");
  assert.equal(customColor("0af"), "[#0af]");
  assert.equal(customColor("oklch(0.7 0.1 200)"), "[oklch(0.7_0.1_200)]");
  assert.equal(customColor("red"), undefined);
});

test("typed spacing, computed steps and nudges along the scale", () => {
  assert.equal(spaceValue("4"), "4");
  assert.equal(spaceValue("0.5"), "0.5");
  assert.equal(spaceValue("12px"), "[12px]");
  assert.equal(spaceValue("-2"), undefined);
  assert.equal(spaceValue("-2", { negative: true }), "-2");
  assert.equal(spaceValue("auto"), undefined);
  assert.equal(spaceValue("auto", { auto: true }), "auto");
  assert.equal(spaceValue(""), null);
  assert.equal(stepOf("16px"), "4");
  assert.equal(stepOf("2px"), "0.5");
  assert.equal(stepOf("1px"), "px");
  assert.equal(stepOf("13px"), "13px");
  assert.equal(nudge(SPACING, "4", 1), "5");
  assert.equal(nudge(SPACING, "4", -1), "3.5");
  assert.equal(nudge(SPACING, null, 1), "px");
  assert.equal(nudge(SPACING, "13px", 1), "3.5");
  assert.equal(nudge(SPACING, "96", 1), "96");
  assert.equal(nudge(SPACING, "4", 1, 4), "8");
});

test("theme colours and names from a stylesheet", () => {
  assert.deepEqual(themeColors(theme), { tokens: [{ name: "brand", value: "oklch(0.62 0.17 45)" }, { name: "ink", value: "oklch(0.2 0.02 45)" }], clearsDefaults: false });
  assert.equal(themeColors("@theme { --color-*: initial; --color-a: red; }").clearsDefaults, true);
  assert.deepEqual(themeNames(theme, "text"), ["display"]);
  const rows = paletteRows([{ name: "red-50", value: "a" }, { name: "red-100", value: "b" }, { name: "black", value: "c" }]);
  assert.deepEqual(rows.hues.map((h) => [h.hue, h.shades.length]), [["red", 2]]);
  assert.deepEqual(rows.plain.map((p) => p.name), ["black"]);
});

test("a burst of edits is named for what was edited", () => {
  assert.equal(nounOf("h1", "Hero"), "hero heading");
  assert.equal(nounOf("h1", "Home"), "heading");
  assert.equal(nounOf("button", "PrimaryButton"), "primary button");
  assert.equal(nounOf("div", "PricingCard"), "pricing card");
  assert.equal(nounOf("div"), "page");
  assert.equal(burstLabel(["hero heading"]), "Edited the hero heading");
  assert.equal(burstLabel(["hero heading", "button"]), "Edited the hero heading and the button");
  assert.equal(burstLabel(["header", "link", "image"]), "Edited the header and 2 more");
});
