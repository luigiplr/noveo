import { ArrowUpRight } from "lucide-react";

export function Brand({ compact = false }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="grid size-8 place-items-center rounded-[10px] bg-ink text-canvas" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="size-5" fill="none">
          <path d="M5 4.5h8.2c4.3 0 6.8 2.8 6.8 7.5s-2.5 7.5-6.8 7.5H5v-15Z" stroke="currentColor" strokeWidth="2" />
          <path d="M10 9h3.2c1.4 0 2.2 1 2.2 3s-.8 3-2.2 3H10V9Z" fill="currentColor" />
        </svg>
      </span>
      {!compact && <span className="text-[17px] font-semibold tracking-[-0.035em]">DevCanvas</span>}
    </span>
  );
}

export function ButtonLink({ href, children, variant = "primary", className = "", arrow = false }) {
  const styles = variant === "primary"
    ? "bg-ink text-canvas hover:bg-accent hover:text-on-accent dark:bg-accent dark:text-on-accent dark:hover:bg-accent-strong"
    : variant === "accent"
      ? "bg-accent text-on-accent shadow-[0_8px_30px_-10px_var(--accent)] hover:bg-accent-strong"
      : "border border-line bg-panel text-ink hover:border-muted/50 hover:bg-editor";

  return (
    <a href={href} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${styles} ${className}`}>
      {children}
      {arrow && <ArrowUpRight className="size-4" aria-hidden="true" />}
    </a>
  );
}

export function SectionHeading({ eyebrow, title, description, align = "center", className = "" }) {
  const centered = align === "center";
  return (
    <div className={`${centered ? "mx-auto items-center text-center" : "items-start text-left"} flex max-w-3xl flex-col gap-5 ${className}`}>
      <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.15em] text-accent uppercase">
        <span className="h-px w-5 bg-accent" aria-hidden="true" />
        {eyebrow}
        {centered && <span className="h-px w-5 bg-accent" aria-hidden="true" />}
      </div>
      <h2 className="text-balance text-4xl font-medium leading-[1.06] tracking-[-0.055em] sm:text-5xl lg:text-[56px]">{title}</h2>
      {description && <p className="max-w-2xl text-pretty text-base leading-7 text-muted sm:text-lg">{description}</p>}
    </div>
  );
}

export function WindowDots() {
  return <div className="window-dots flex gap-1.5" aria-hidden="true"><span /><span /><span /></div>;
}
