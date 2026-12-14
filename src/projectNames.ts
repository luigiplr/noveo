// A new project's name, before anyone names it: two words, an adjective and a thing ("Swift Otter",
// "Amber Harbor"), never one already in use here. Easier to tell apart and to find again than
// "Project 7", and it renames like any other. Pure: tests and the dialogs import it as is.

const ADJECTIVES = [
  "Amber", "Bold", "Bright", "Calm", "Clever", "Coral", "Cosmic", "Crisp", "Daring", "Dusky", "Early", "Gentle",
  "Golden", "Hidden", "Jolly", "Lively", "Lucky", "Mellow", "Misty", "Nimble", "Noble", "Plucky", "Quiet", "Rapid",
  "Rosy", "Silver", "Snowy", "Sunny", "Swift", "Tidy", "Velvet", "Vivid", "Warm", "Wild", "Windy", "Wise",
];
const NOUNS = [
  "Atlas", "Badger", "Beacon", "Birch", "Canyon", "Cedar", "Comet", "Delta", "Ember", "Falcon", "Fern", "Fjord",
  "Garden", "Harbor", "Heron", "Island", "Lantern", "Lark", "Maple", "Meadow", "Nova", "Orbit", "Otter", "Pebble",
  "Prism", "Quill", "Raven", "River", "Sparrow", "Summit", "Thistle", "Tide", "Valley", "Willow", "Wren", "Zephyr",
];

/** A two-word name not in `taken` (compared without case); after many tries, one with a number. */
export function projectName(taken: Iterable<string> = [], rand: () => number = Math.random): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const pick = (list: string[]) => list[Math.floor(rand() * list.length)];
  for (let i = 0; i < 40; i++) {
    const name = `${pick(ADJECTIVES)} ${pick(NOUNS)}`;
    if (!used.has(name.toLowerCase())) return name;
  }
  const base = `${pick(ADJECTIVES)} ${pick(NOUNS)}`;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}
