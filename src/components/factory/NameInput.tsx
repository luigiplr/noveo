// The inline rename field in the project menus (AllProjects, DirectionsMenu).
import { useEffect, useRef } from "react";
import { NO_AUTOFILL } from "@/components/ui/input";

export function NameInput({ initial, placeholder, onDone: done }: { initial: string; placeholder?: string; onDone: (name: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  // Enter, Escape and the blur that follows them (the menu closes) finish once only.
  const finished = useRef(false);
  const onDone = (name: string) => {
    if (finished.current) return;
    finished.current = true;
    done(name);
  };
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return (
    <div className="px-1 py-1">
      <input
        {...NO_AUTOFILL}
        ref={ref}
        defaultValue={initial}
        placeholder={placeholder}
        spellCheck={false}
        onKeyDown={(e) => {
          e.stopPropagation(); // the menu's typeahead would take the keys
          if (e.key === "Enter") onDone(e.currentTarget.value.trim());
          if (e.key === "Escape") onDone("");
        }}
        onBlur={(e) => onDone(e.currentTarget.value.trim() === initial ? "" : e.currentTarget.value.trim())}
        className="h-7 w-full rounded-md border bg-background px-2 text-ui outline-none focus:border-ring"
      />
    </div>
  );
}
