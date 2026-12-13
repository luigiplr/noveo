// The preview toolbar's device switch: Desktop, Tablet or Phone, and a turn for the last two.
// A frame scaled down to fit the pane shows its scale ("75%").
import { Monitor, RotateCwSquare, Smartphone, Tablet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { scaleLabel, setDeviceView, useDeviceScale, useDeviceView, type Device } from "@/ui/previewDevice";

const DEVICES: { id: Device; label: string; Icon: typeof Monitor }[] = [
  { id: "desktop", label: "Desktop", Icon: Monitor },
  { id: "tablet", label: "Tablet", Icon: Tablet },
  { id: "phone", label: "Phone", Icon: Smartphone },
];

export function DeviceToggle() {
  const { device, rotated } = useDeviceView();
  const scaled = scaleLabel(useDeviceScale());
  return (
    <div className="mr-1 flex items-center gap-0.5">
      {device !== "desktop" && scaled && <span className="px-1 text-[11px] text-muted-foreground tabular-nums">{scaled}</span>}
      {device !== "desktop" && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost" size="icon" aria-label="Rotate" aria-pressed={rotated}
              className="size-7 text-muted-foreground hover:text-foreground aria-pressed:text-foreground"
              onClick={() => setDeviceView({ rotated: !rotated })}
            >
              <RotateCwSquare className="size-3.5" strokeWidth={1.75} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Rotate</TooltipContent>
        </Tooltip>
      )}
      <ToggleGroup
        type="single" size="sm" spacing={1} value={device} aria-label="Preview size"
        onValueChange={(v) => { if (v) setDeviceView({ device: v as Device }); }}
        className="h-7 rounded-md bg-muted/60 p-0.5"
      >
        {DEVICES.map(({ id, label, Icon }) => (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <ToggleGroupItem
                value={id} aria-label={label}
                className="h-6 min-w-6 rounded-[5px] px-1.5 text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-xs"
              >
                <Icon className="size-3.5" strokeWidth={1.75} />
              </ToggleGroupItem>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>
    </div>
  );
}
