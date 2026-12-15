// The "new version" toast (staleBuild.ts): Reload, close it for now, or stop showing it in this browser.
import { toast } from "sonner";
import { updateIcon } from "@/ui/toastIcons";

const QUIET = "factory.ui.updateToast";

/** The visitor chose "Don't show again". */
const updatesQuiet = () => { try { return localStorage.getItem(QUIET) === "off"; } catch { return false; } };

export function showUpdateToast() {
  if (updatesQuiet()) return;
  toast("A new version is out", {
    id: "update",
    icon: updateIcon,
    description: "Reload when you're ready. Your work is saved.",
    duration: Infinity,
    action: { label: "Reload", onClick: () => location.reload() },
    cancel: { label: "Don't show again", onClick: () => { try { localStorage.setItem(QUIET, "off"); } catch {} } },
  });
}
