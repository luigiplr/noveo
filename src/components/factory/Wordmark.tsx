import { cn } from "@/ui/utils";

/**
 * "v0id" with the brand's ∅ for its zero: a slashed ring sized to the font's figures, drawn in
 * currentColor so it takes the text's colour and weight wherever it's used.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline", className)} aria-label="v0id" role="img">
      <span aria-hidden>v</span>
      <svg
        aria-hidden
        viewBox="0 0 16 20"
        className="mx-[0.02em] h-[0.74em] w-[0.6em] self-baseline overflow-visible"
        style={{ transform: "translateY(0.02em)" }}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      >
        <ellipse cx="8" cy="10" rx="5.6" ry="7.6" />
        <path d="M13.4 0.6 2.6 19.4" />
      </svg>
      <span aria-hidden>id</span>
    </span>
  );
}
