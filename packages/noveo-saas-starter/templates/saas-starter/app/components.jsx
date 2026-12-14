import Link from "next/link";
import { Check } from "lucide-react";

export function SiteHeader() {
  return (
    <header className="border-b border-line">
      <nav className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
        <Link href="/" className="font-display text-xl font-semibold tracking-tight">Tally</Link>
        <div className="flex items-center gap-6 text-sm">
          <Link href="/pricing" className="text-muted hover:text-ink">Pricing</Link>
          <Link href="/dashboard" className="rounded-lg bg-brand px-4 py-2 font-medium text-paper hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">
            Open the app
          </Link>
        </div>
      </nav>
    </header>
  );
}

export function PlanCard({ plan }) {
  return (
    <div className={`flex flex-col gap-6 rounded-2xl border p-6 ${plan.featured ? "border-brand" : "border-line"}`}>
      <div className="flex flex-col gap-2">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        <p className="text-sm text-pretty text-muted">{plan.blurb}</p>
      </div>
      <p className="flex items-baseline gap-1">
        <span className="font-display text-4xl font-semibold tabular-nums">${plan.price}</span>
        <span className="text-sm text-muted">a month</span>
      </p>
      <ul className="flex flex-col gap-2 text-sm">
        {plan.features.map((f) => (
          <li key={f} className="flex items-center gap-2">
            <Check className="size-4 text-brand" aria-hidden />
            {f}
          </li>
        ))}
      </ul>
      <Link
        href="/dashboard"
        className={`mt-auto rounded-lg px-4 py-2.5 text-center text-sm font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 ${plan.featured ? "bg-brand text-paper hover:opacity-90" : "border border-line hover:border-ink"}`}
      >
        {plan.price === 0 ? "Start free" : `Choose ${plan.name}`}
      </Link>
    </div>
  );
}
