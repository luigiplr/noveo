import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/geist";
import "./globals.css";

export const metadata = {
  title: "Northstar — A clearer way to launch",
  description: "A bold startup landing page with product principles, simple pricing and a strong call to action",
};

const themeScript = "try { const saved = localStorage.getItem('noveo-theme-startup'); const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; document.documentElement.classList.toggle('dark', dark); } catch {}";

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
