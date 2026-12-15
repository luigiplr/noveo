# noveo-sculta

[Sculta](https://github.com/wrong-nebula/sculta)'s 3D modeling engine as a [Noveo](https://noveo.dev)
package. The agent builds watertight models from Sculta-Pipe code and writes `.glb`, `.step`,
`.3mf`, `.stl`, `.obj`, `.svg` and `.png` files into the project.

| Part | Path | What it does |
|---|---|---|
| Extension | `extensions/sculta.js` | An MCP server with Sculta's `eval`, `inspect`, `tx` and `export` tools. It runs Sculta's WebAssembly (`extensions/sculta.wasm`) in the extension sandbox, in the browser. |
| Skill | `skills/sculta/` | When to reach for Sculta and how to work with it. |

It asks for one permission, to change the project's files, so it can save what it exports.

The tools work in every harness. Noveo's own agent calls them directly. Claude Code, Codex and
OpenCode get a `sculta` MCP server in their config. pi, or any shell in Linux, runs
`noveo-mcp call sculta eval '{"code": "…", "out": ["part.glb"]}'`.

## Install

Open `https://noveo.dev/app?install=npm:noveo-sculta`. Noveo shows what the package holds and
asks before anything is installed.

## Build and test

```sh
npm install
npm test        # builds extensions/, then runs it in Node against a stub sandbox
```

`extensions/` is build output: `npm pack` and `npm publish` build it first (`prepack`).

## Publish

Bump `version` in `package.json` and push to main. The `packages` workflow publishes it.

## License

GPL-3.0-or-later, as Sculta is. The bundle includes Sculta's engine, by wrong-nebula.
