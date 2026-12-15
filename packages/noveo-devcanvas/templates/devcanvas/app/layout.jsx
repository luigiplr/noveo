import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./globals.css";
import { site } from "./content";

export const metadata = {
  title: {
    default: "DevCanvas — From idea to production",
    template: "%s · DevCanvas",
  },
  description: site.description,
  keywords: ["AI development", "coding agent", "software engineering", "developer tools"],
  openGraph: {
    title: "DevCanvas — From idea to production",
    description: site.description,
    type: "website",
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f8fa" },
    { media: "(prefers-color-scheme: dark)", color: "#08090b" },
  ],
};

const themeScript = `
  try {
    const saved = localStorage.getItem('devcanvas-theme');
    const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.classList.toggle('dark', dark);
  } catch {}
`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
