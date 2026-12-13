// Settings' Notifications row: one switch for system notifications (src/ui/notify.ts).
// Toasts in the page don't depend on it.
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { setEnabled, useNotify } from "@/ui/notify";

export function NotificationSettings() {
  const on = useNotify((v) => v.on);
  const permission = useNotify((v) => v.permission);
  const blocked = permission === "denied";
  const hint =
    permission === "unsupported" ? "This browser can't show notifications."
    : blocked ? "Blocked for this site. Allow notifications in the browser's site settings."
    : permission === "default"
      ? "When a turn or a deploy finishes, or fx needs you, while you're in another tab. Turning this on makes your browser ask once."
      : "When a turn or a deploy finishes, or fx needs you, while you're in another tab.";
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="notify-switch" className="text-[13px]">System notifications</Label>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch
        id="notify-switch"
        checked={on}
        disabled={blocked || permission === "unsupported"}
        onCheckedChange={(v) => void setEnabled(v)}
      />
    </div>
  );
}
