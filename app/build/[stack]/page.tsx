// noveo.dev/build/<slug>: a page per stack a project can be (src/landing/platforms.ts), each
// prerendered. Its button opens the app with New project and that stack picked (/app?stack=).
import { notFound } from "next/navigation";
import { PlatformPage } from "@/landing/PlatformPage";
import { PLATFORMS, platformBySlug } from "@/landing/platforms";

type Params = Promise<{ stack: string }>;

export function generateStaticParams() {
  return PLATFORMS.map((p) => ({ stack: p.slug }));
}

export async function generateMetadata({ params }: { params: Params }) {
  const p = platformBySlug((await params).stack);
  if (!p) return { title: "Noveo" };
  const title = `${p.title} · Noveo`;
  return { title, description: p.lede, alternates: { canonical: `/build/${p.slug}` }, openGraph: { title, description: p.lede, url: `/build/${p.slug}`, type: "website" } };
}

export default async function Page({ params }: { params: Params }) {
  const p = platformBySlug((await params).stack);
  if (!p) notFound();
  return <PlatformPage slug={p.slug} />;
}
