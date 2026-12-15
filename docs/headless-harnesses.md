# Headless harnesses preview

This branch lets Noveo's Chat drive the real Claude Code, Codex, OpenCode, and Pi agent loops. Their native terminal interfaces remain available.

## Try it locally

```sh
pnpm install
pnpm dev:port
```

Open `http://localhost:5173/app?intro=0` in Chrome.

1. Open the harness menu beside **fx** or **Chat**.
2. Download and select Claude Code, Codex, OpenCode, or Pi.
3. Choose a model and send a message in Noveo's Chat.
4. Use the terminal icon to open the harness's native interface instead.

Each Chat turn starts the selected CLI in its real headless JSON mode. The next turn uses that CLI's native resume command, so the agent keeps its own conversation and tools. Chat transcripts are also saved per project and harness in this browser.

## Included in the preview

- Streaming text and reasoning where each CLI provides it.
- Tool calls and results rendered by Noveo's existing chat components.
- Native session resume and new-chat reset.
- Noveo MCP servers and provider configuration.
- Claude subscription sign-in shared with fx and Claude Code; fresh access tokens are read before each turn.
- Separate desktop and mobile chat layouts.

## Preview limits

- Image attachments are not wired into headless prompts yet.
- Retry, steering, Plan/Ask mode, and collaborative rooms still use fx or the native terminal.
- A download is required once per harness and browser.
- Native terminal and Chat should not drive the same harness session at the same time.

Protocol tests are in `apps/web/scripts/headless-harness.test.mjs`.
