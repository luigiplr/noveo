import Link from "next/link";
import { BellRing, FileText, Repeat } from "lucide-react";
import { PlanCard, SiteHeader } from "./components";
import { plans } from "./plans";

const features = [
  { icon: FileText, title: "Invoices in a minute", text: "Pick a client, add the hours, send. Tally numbers and dates every invoice for you." },
  { icon: Repeat, title: "Retainers bill themselves", text: "Set a monthly invoice once and it goes out on the same day each month." },
  { icon: BellRing, title: "Polite reminders", text: "Late payers get a short note three days after the due date, then a week later." },
];

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex max-w-5xl flex-col gap-24 px-6 py-20">
        <section className="flex max-w-2xl flex-col gap-6">
          <h1 className="font-display text-5xl font-semibold tracking-tight text-balance">Get paid for the work you already did</h1>
          <p className="text-lg text-pretty text-muted">Tally sends invoices, takes card and bank payments, and chases late ones, so a small studio can stop doing it by hand.</p>
          <div className="flex flex-wrap gap-3">
            <Link href="/dashboard" className="rounded-lg bg-brand px-5 py-3 font-medium text-paper hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">Start free</Link>
            <Link href="/pricing" className="rounded-lg border border-line px-5 py-3 font-medium hover:border-ink">See pricing</Link>
          </div>
        </section>

        <section className="grid gap-8 sm:grid-cols-3" aria-label="What it does">
          {features.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex flex-col gap-3">
              <Icon className="size-5 text-brand" aria-hidden />
              <h2 className="font-semibold">{title}</h2>
              <p className="text-sm text-pretty text-muted">{text}</p>
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-8" aria-labelledby="plans">
          <h2 id="plans" className="font-display text-3xl font-semibold tracking-tight">Plans</h2>
          <div className="grid gap-6 md:grid-cols-3">
            {plans.map((p) => <PlanCard key={p.id} plan={p} />)}
          </div>
        </section>
      </main>
      <footer className="border-t border-line">
        <p className="mx-auto max-w-5xl px-6 py-8 text-sm text-muted">Tally</p>
      </footer>
    </>
  );
}
