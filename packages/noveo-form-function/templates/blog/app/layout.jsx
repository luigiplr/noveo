import "@fontsource-variable/fraunces";
import "@fontsource-variable/inter-tight";
import "./globals.css";

export const metadata = {
  title: "Form & Function — Notes on making software",
  description: "An editorial engineering blog with category filters, featured stories and article cards",
};

const themeScript = "try { const saved = localStorage.getItem('noveo-theme-blog'); const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; document.documentElement.classList.toggle('dark', dark); } catch {}";

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>{children}</body>
    </html>
  );
}
