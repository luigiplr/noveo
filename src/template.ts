// The starter Next.js app written into a fresh pod, and the relay that carries
// preview requests between the page and `next dev`.

export const APP_DIR = "/home/user/app";
export const BRIDGE_ORIGIN = "http://bridge.example.com";

// Bump when the template's dependencies change, so returning browsers get a new disk.
export const TEMPLATE_VERSION = "2";

export const templateFiles: Record<string, string> = {
  "package.json": JSON.stringify(
    {
      name: "app",
      private: true,
      scripts: { dev: "next dev --webpack -p 3000" },
      dependencies: {
        next: "16.4.6",
        "@next/swc-wasm-nodejs": "16.4.6",
        react: "19.2.9",
        "react-dom": "19.2.9",
      },
    },
    null,
    2,
  ),
  // basePath matches the Service Worker's scope. The factory owns this file.
  "next.config.mjs": `/** @type {import('next').NextConfig} */
export default {
  basePath: "/preview",
  devIndicators: false,
};
`,
  "jsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["./*"] } } }, null, 2),
  "app/layout.jsx": `import "./globals.css";

export const metadata = { title: "New app" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
  "app/page.jsx": `export default function Page() {
  return (
    <main className="empty">
      <p className="kicker">client-side factory</p>
      <h1>Describe an app on the left.</h1>
      <p>It is built here, in this tab, by fx on a Linux pod.</p>
    </main>
  );
}
`,
  "app/globals.css": `:root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, sans-serif; }
body { margin: 0; min-height: 100vh; }
.empty { min-height: 100vh; display: grid; place-content: center; text-align: center; gap: .25rem; padding: 2rem; }
.empty h1 { margin: 0; font-size: 1.75rem; letter-spacing: -0.02em; }
.empty p { margin: 0; opacity: .65; }
.kicker { text-transform: uppercase; font-size: .75rem; letter-spacing: .12em; }
`,
  "AGENTS.md": `# The app

A Next.js 16 App Router app in JavaScript (.jsx), run with \`next dev --webpack\` inside a browser-side Linux pod.

- Leave next.config.mjs alone: basePath "/preview" is how the preview reaches the app.
- Plain CSS (app/globals.css or CSS modules). No Tailwind, no packages with native binaries.
- Prefer no new dependencies. If one is essential, it must be pure JavaScript.
`,
};

// Runs inside the pod: long-polls the page for preview requests and answers each
// from the Next.js dev server on localhost:3000. Its requests to BRIDGE_ORIGIN never
// leave the tab: the pod's fetch network hands them to the page's bridge.
export const relaySource = `const B = ${JSON.stringify(BRIDGE_ORIGIN)};
const DROP = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function answer(job) {
  let status = 502, headers = { "content-type": "text/plain; charset=utf-8" }, body = Buffer.from("next dev is not answering yet");
  try {
    const reqHeaders = { ...job.headers };
    delete reqHeaders.host;
    const res = await fetch("http://localhost:3000" + job.path, {
      method: job.method,
      headers: reqHeaders,
      body: job.body ? Buffer.from(job.body, "base64") : undefined,
      redirect: "manual",
    });
    status = res.status;
    headers = {};
    res.headers.forEach((v, k) => { if (!DROP.has(k)) headers[k] = v; });
    body = Buffer.from(await res.arrayBuffer());
  } catch (e) {
    body = Buffer.from("next dev is not answering yet: " + (e && e.message));
  }
  await fetch(B + "/reply/" + job.id, {
    method: "POST",
    headers: { "x-bridge-meta": encodeURIComponent(JSON.stringify({ status, headers })) },
    body,
  }).catch(() => {});
}

async function poll(n) {
  for (;;) {
    try {
      const r = await fetch(B + "/next");
      if (r.status === 204) continue;
      const job = await r.json();
      answer(job);
    } catch (e) {
      await sleep(250);
    }
  }
}

console.log("relay: up");
for (let i = 0; i < 6; i++) poll(i);
`;
