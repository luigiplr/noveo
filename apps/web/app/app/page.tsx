import { Factory } from "../factory";
import { DesktopGate } from "@/components/factory/DesktopGate";
import { openGraph } from "@/seo";

// Its own canonical: the layout's "/" would tell search engines /app is a copy of the landing page.
const title = "Noveo: Build apps with AI in your browser";
const description = "Build Next.js apps and WordPress sites with AI, privately, in your browser. No sign-up. Use your own model.";
export const metadata = { alternates: { canonical: "/app" }, openGraph: openGraph(title, description, "/app") };

// The app itself (the factory), at /app; noveo.dev/ is the landing page. A phone or tablet
// sees a page first that suggests a computer, and can go on from there; a browser that can't run it
// is told what will.
export default function AppPage() {
  return <DesktopGate><Factory /></DesktopGate>;
}
