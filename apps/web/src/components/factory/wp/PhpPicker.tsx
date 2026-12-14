import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_PHP, PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";

/** Which PHP the site runs on, beside the WordPress release Noveo serves: a small dropdown in the sentence. */
export function PhpPicker({ value, onChange, disabled }: { value: PhpVersion; onChange: (v: PhpVersion) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">WordPress 7.1 on</span>
      <Select value={value} onValueChange={(v) => onChange(v as PhpVersion)} disabled={disabled}>
        <SelectTrigger size="sm" aria-label={`PHP version: ${value}`} className="h-7 gap-1.5 px-2.5 text-xs">
          <SelectValue>PHP {value}</SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start" className="min-w-40">
          {PHP_VERSIONS.map((v) => (
            <SelectItem key={v} value={v} className="text-ui">
              PHP {v}
              {v === DEFAULT_PHP && <span className="text-muted-foreground">Recommended</span>}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
