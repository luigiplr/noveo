import { Factory } from "../factory";
import { DesktopGate } from "@/components/factory/DesktopGate";

// An invite link, noveo.dev/join#kite-482-lamp-river. The code stays in the fragment, so no server
// sees it. This is the app's page: it reads the code, joins, and moves the address to /app.
export const metadata = { title: "Join a session", robots: { index: false }, alternates: { canonical: "/app" } };

export default function JoinPage() {
  return <DesktopGate phones><Factory /></DesktopGate>;
}
