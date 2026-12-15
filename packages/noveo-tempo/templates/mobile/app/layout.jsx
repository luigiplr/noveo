import "@fontsource-variable/inter-tight";
import "@fontsource-variable/fraunces";
import "./globals.css";

export const metadata = {
  title: "Tempo — Make time for what matters",
  description: "A polished mobile app landing page with phone previews, smart scheduling features and pricing",
};

const themeScript = "try { const saved = localStorage.getItem('noveo-theme-mobile'); const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; document.documentElement.classList.toggle('dark', dark); } catch {}";

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
