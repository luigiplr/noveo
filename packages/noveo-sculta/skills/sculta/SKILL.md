---
name: sculta
description: Model, render and export watertight 3D parts with Sculta (mechanical parts, enclosures, brackets, gears, threads, lofts, booleans) as .glb, .step, .3mf, .stl, .obj, .svg blueprints or .png previews. Use when a task needs a 3D model or CAD file in the project.
license: GPL-3.0-or-later
---

# Sculta

Sculta builds solid models from Sculta-Pipe, a short declarative language, and writes the
files into the project. It runs in the browser, so a call takes milliseconds.

## Where the tools are

- Noveo's agent: `noveo_sculta__eval`, `noveo_sculta__inspect`, `noveo_sculta__tx` and `noveo_sculta__export`.
- Claude Code, Codex, OpenCode: the `sculta` MCP server's `eval`, `inspect`, `tx` and `export`.
- Any shell (pi, scripts): `noveo-mcp call sculta <tool> '<json>'`, or `-` to read the JSON
  from stdin. `noveo-mcp tools sculta` prints the language reference and each tool's arguments.
  Each shell call starts a fresh session, so build and export in one `eval`.

## Working

1. Read the language in `eval`'s description (or `noveo-mcp tools sculta`, whole) before the first model,
   and the `inspect` topic for anything it only names (a taper is in `deform`, curves in `curves`).
2. Build and export in one call: `eval` with `code` and `out: ["models/part.glb", "models/part.png"]`.
   `strict` (on by default) rolls back a result that isn't watertight.
3. Look at the `.png` that comes back. Fix and run again until it's right.
4. `inspect` with `lint: true` checks walls, gaps and contacts; with `part` it lists planes,
   bores and wall thickness; with `topic` (`deform`, `curves`, `uv`, `normals`, `remesh`,
   `scene`) it explains that part of the language.
5. Several parts: give each a name, then export with `scene: true`.
6. Smooth or organic shapes (a car body, a bottle, a handle) don't come from stacked boxes: `loft`
   between cross-sections, `revolve` a profile, round a blocky mesh with `subsurf`, round edges with
   `bevel`, or follow a path with the `curves` topic's `sweep`.

```
flange = box(4, 2, 0.4)
  | cut(cyl(0.5, 1))
  | cut(cyl(0.25, 1), at=[(-1.4,-0.5,0), (-1.4,0.5,0), (1.4,-0.5,0), (1.4,0.5,0)])
```

Set the unit with `units("mm")` in the code when sizes are in millimetres. A `.glb` shows in a
web page with three.js's `GLTFLoader` or `<model-viewer>`; `.step` and `.3mf` are for CAD and printing.

Sculta is by wrong-nebula (https://github.com/wrong-nebula/sculta), GPL-3.0-or-later.
