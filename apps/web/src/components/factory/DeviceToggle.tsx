// The preview toolbar's device switch: one button showing the size the preview is at (Desktop,
// Tablet or Phone), with a menu to change it and turn the last two. A frame scaled down to fit the
// pane shows its scale ("75%") beside the icon.
import Monitor from "lucide-react/icons/monitor";
import Smartphone from "lucide-react/icons/smartphone";
import Tablet from "lucide-react/icons/tablet";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/ui/utils";
import { isMobileKind, scaleLabel, setDeviceView, useDeviceScale, useDeviceView, type Device } from "@/ui/previewDevice";
import { useFactory } from "@/ui/factory";

const DEVICES: { id: Device; label: string; Icon: typeof Monitor }[] = [
  { id: "desktop", label: "Desktop", Icon: Monitor },
  { id: "tablet", label: "Tablet", Icon: Tablet },
  { id: "phone", label: "Phone", Icon: Smartphone },
];

export function DeviceToggle() {
  const kind = useFactory((s) => s.projects.find((p) => p.id === s.projectId)?.kind);
  const mobile = isMobileKind(kind);
  const { device, rotated } = useDeviceView(kind);
  const scale = useDeviceScale();
  const scaled = device === "desktop" ? null : scaleLabel(scale);
  const current = DEVICES.find((d) => d.id === device) ?? DEVICES[0]!;
  const Icon = current.Icon;
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={cn("h-7 gap-1 px-1.5 text-2xs tabular-nums hover:text-foreground", device === "desktop" ? "text-muted-foreground" : "text-foreground")}
              aria-label={`Preview size: ${current.label}${rotated && device !== "desktop" ? ", turned" : ""}`}
            >
              <Icon className={cn("size-3.5 transition-transform", rotated && device !== "desktop" && "rotate-90")} strokeWidth={1.75} />
              {scaled}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Preview size</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuRadioGroup value={device} onValueChange={(v) => setDeviceView({ device: v as Device }, kind)}>
          {DEVICES.map(({ id, label, Icon: I }) => (
            <DropdownMenuRadioItem key={id} value={id} disabled={mobile && id === "desktop"} className="gap-2 text-ui"><I className="size-3.5" strokeWidth={1.75} />{label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem className="text-ui" disabled={device === "desktop"} checked={rotated} onCheckedChange={(on) => setDeviceView({ rotated: on }, kind)}>
          Landscape
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
