import { defineConfig, type Plugin } from "vite";

// What the host never loads stays out of the build: PHP versions Noveo doesn't offer, and the
// intl extension with its 31 MB ICU data (over Cloudflare's 25 MiB per-file limit). Each is
// a module that says so if it's ever asked for.
const UNUSED = /^@php-wasm\/web-(5-2|8-0|8-5)$|\/extensions\/intl\/intl\.so\?url$|\/shared\/icu\.dat$/;
function leaveOut(): Plugin {
  return {
    name: "noveo-leave-out",
    enforce: "pre",
    resolveId(id) { return UNUSED.test(id) ? `\0unused:${id}` : null; },
    load(id) {
      if (!id.startsWith("\0unused:")) return null;
      const what = JSON.stringify(`Not available in Noveo: ${id.slice("\0unused:".length)}`);
      return `const no = () => { throw new Error(${what}); };\nexport default "";\nexport const getPHPLoaderModule = no;\nexport const getIntlExtensionPath = no;\n`;
    },
  };
}

// The host's own headers, the same in dev as in public/_headers: embeddable by Noveo
// (which is cross-origin isolated, so the host must opt into COEP and allow CORP cross-origin),
// and by Noveo only.
const ANCESTORS = "'self' https://noveo.dev https://www.noveo.dev http://localhost:5173 http://127.0.0.1:5173 https://noveo.localhost";
const headers = {
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Content-Security-Policy": `frame-ancestors ${ANCESTORS}`,
  "X-Content-Type-Options": "nosniff",
};

export default defineConfig({
  plugins: [leaveOut()],
  server: { port: 5280, strictPort: true, headers },
  preview: { port: 5280, strictPort: true, headers },
  // php-wasm finds its .wasm files with new URL(…, import.meta.url): pre-bundling would move them.
  // Their one CommonJS dependency (ini) still needs pre-bundling to load in the browser.
  optimizeDeps: { exclude: ["@php-wasm/web", "@php-wasm/universal", "@wp-playground/wordpress"], include: ["@php-wasm/universal > ini"] },
  // php-wasm imports its binaries (the runtime, extensions, ICU data) as asset URLs.
  assetsInclude: ["**/*.wasm", "**/*.so", "**/*.dat"],
  worker: { format: "es", plugins: () => [leaveOut()] },
  build: { target: "esnext", assetsInlineLimit: 0, chunkSizeWarningLimit: 4096 },
});
