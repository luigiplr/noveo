// Writes the model catalogue the app bundles for offline and a first visit
// (src/ui/catalogue.json) from models.dev: `pnpm catalogue:bake`.
import { writeFile } from "node:fs/promises";
import { trimCatalogue } from "../src/ui/modelCatalogue.ts";

const r = await fetch("https://models.dev/api.json");
if (!r.ok) throw new Error(`models.dev answered ${r.status}`);
const catalogue = trimCatalogue(await r.json());
const empty = Object.keys(catalogue).filter((p) => !Object.keys(catalogue[p]).length);
if (empty.length) throw new Error(`models.dev lists no models for ${empty.join(", ")}`);
await writeFile(new URL("../src/ui/catalogue.json", import.meta.url), JSON.stringify(catalogue));
console.log(Object.entries(catalogue).map(([p, m]) => `${p} ${Object.keys(m).length}`).join(", "));
