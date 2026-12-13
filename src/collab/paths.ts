// Which of the project's files a shared session carries: its own text source files. Not what
// each peer's Linux makes for itself (node_modules, .next, lockfiles an install rewrites), not
// git's history, not env files (the app's secrets live in .env*.local), and nothing binary or huge. Pure.

const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".turbo", ".vercel", ".cache", "dist", "out", "coverage"]);
const SKIP_FILES = new Set(["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock", "next-env.d.ts", ".DS_Store"]);
const BINARY = /\.(png|jpe?g|gif|webp|avif|ico|bmp|tiff?|psd|mp[34]|m4a|mov|webm|ogg|wav|flac|woff2?|ttf|otf|eot|zip|gz|tgz|br|zst|tar|7z|rar|pdf|wasm|exe|dll|so|dylib|bin|dat|db|sqlite3?)$/i;

/** The largest file a session carries, in characters. */
export const MAX_SHARED_CHARS = 400_000;

/** Whether a project file (an app-relative path) is shared with the room. */
export function shared(path: string): boolean {
  const p = path.replace(/^\.\//, "");
  if (!p || p.startsWith("/") || p.split("/").some((s) => s === ".." || SKIP_DIRS.has(s))) return false;
  const name = p.slice(p.lastIndexOf("/") + 1);
  if (SKIP_FILES.has(name) || (/^\.env(\.|$)/.test(name) && name !== ".env.example") || name.startsWith(".fx-write.")) return false;
  return !BINARY.test(name);
}

/** Text that looks binary (a NUL in its first 8 KB) isn't shared either. */
export const looksBinary = (text: string) => text.slice(0, 8192).includes("\0");
