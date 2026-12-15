import "@fontsource-variable/inter-tight";
import "@fontsource/instrument-serif";
import "./globals.css";

export const metadata = {
  title: "Vantage — Reports people actually read",
  description: "A business intelligence SaaS landing page with workflow steps, reporting demos and pricing",
};

const themeScript = "try { const saved = localStorage.getItem('noveo-theme-saas'); const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; document.documentElement.classList.toggle('dark', dark); } catch {}";

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
