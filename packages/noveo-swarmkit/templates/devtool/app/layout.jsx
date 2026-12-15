import "@fontsource-variable/inter-tight";
import "@fontsource-variable/geist-mono";
import "./globals.css";

export const metadata = {
  title: "SwarmKit — Agents, in your code",
  description: "A developer SDK landing page with code examples, integration demos, usage metrics and pricing",
};

const themeScript = "try { const saved = localStorage.getItem('noveo-theme-devtool'); const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; document.documentElement.classList.toggle('dark', dark); } catch {}";

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
