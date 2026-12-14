import Link from "next/link";
import { FileText, LayoutDashboard, Settings, Users } from "lucide-react";

export const metadata = { title: "Dashboard · Tally" };

const nav = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, current: true },
  { href: "/dashboard", label: "Invoices", icon: FileText },
  { href: "/dashboard", label: "Clients", icon: Users },
  { href: "/dashboard", label: "Settings", icon: Settings },
];

export default function Dashboard() {
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="border-b border-line md:w-56 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-5 py-4">
          <Link href="/" className="font-display text-lg font-semibold">Tally</Link>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-0" aria-label="App">
          {nav.map(({ href, label, icon: Icon, current }) => (
            <Link
              key={label}
              href={href}
              aria-current={current ? "page" : undefined}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap ${current ? "bg-line/60 font-medium" : "text-muted hover:text-ink"}`}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
      </aside>
      <main className="flex flex-1 flex-col gap-8 px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold">Overview</h1>
          <button type="button" className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-paper hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2">
            New invoice
          </button>
        </div>
        <section className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-line p-8">
          <FileText className="size-5 text-muted" aria-hidden />
          <h2 className="font-semibold">No invoices yet</h2>
          <p className="max-w-md text-sm text-pretty text-muted">Add a client, then send your first invoice. Paid and overdue totals show here once you do.</p>
        </section>
      </main>
    </div>
  );
}
