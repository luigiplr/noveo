import { Segmented } from "@/components/ui/segmented";
import { PHP_VERSIONS, type PhpVersion } from "@/wp/protocol";

/** Which PHP the site runs on, beside the WordPress release Noveo serves. */
export function PhpPicker({ value, onChange, disabled }: { value: PhpVersion; onChange: (v: PhpVersion) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <span id="wp-php" className="text-xs text-muted-foreground">WordPress 7.1 on PHP</span>
      <Segmented
        size="sm"
        fill={false}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        aria-labelledby="wp-php"
        options={PHP_VERSIONS.map((v) => ({ value: v, label: v }))}
      />
    </div>
  );
}
