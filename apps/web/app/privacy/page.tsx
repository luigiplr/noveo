// noveo.dev/privacy: privacy in plain words, then the Privacy Policy (src/landing/PrivacyPage.tsx,
// its text in src/landing/privacyPolicy.tsx), prerendered.
import { PRIVACY_LEDE, PrivacyPage } from "@/landing/PrivacyPage";
import { openGraph } from "@/seo";

const title = "Privacy · Noveo", description = `${PRIVACY_LEDE} Open source, so you can check.`;
export const metadata = { title, description, alternates: { canonical: "/privacy" }, openGraph: openGraph(title, description, "/privacy") };

export default function Privacy() {
  return <PrivacyPage />;
}
