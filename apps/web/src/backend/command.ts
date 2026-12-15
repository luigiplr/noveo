// /backend in the composer: opens Settings on the Backend card. Settings lives in App.tsx, which
// listens for OPEN_SETTINGS_EVENT (a command's context only opens Settings on its first page).
import Database from "lucide-react/icons/database";
import { registerSlashCommand } from "@/components/factory/chat/commands";

export const OPEN_SETTINGS_EVENT = "noveo:open-settings";

registerSlashCommand({
  id: "backend",
  description: "Connect Supabase or Neon",
  icon: Database,
  run: () => { window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { page: "backend" } })); },
});
