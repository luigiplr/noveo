// Bun on Noveo's Linux: the disk has no Node (scripts/bake-disk.mjs). Noveo's own scripts in the
// guest run on Bun, and dev servers start as `bun --bun <tool>`, which also gives the tools they
// spawn a `node` for that one process tree. A login shell finds `bun` on PATH (~/.local/bin, the
// wrapper that starts the registry proxy); a program started without one uses this path.
export const GUEST_BUN = "/home/user/.local/share/bun/bun";
