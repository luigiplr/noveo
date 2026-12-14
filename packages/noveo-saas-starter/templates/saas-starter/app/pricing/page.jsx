import { PlanCard, SiteHeader } from "../components";
import { plans } from "../plans";

export const metadata = { title: "Pricing · Tally" };

export default function Pricing() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-20">
        <div className="flex max-w-xl flex-col gap-4">
          <h1 className="font-display text-4xl font-semibold tracking-tight text-balance">Pricing</h1>
          <p className="text-pretty text-muted">Every plan takes card and bank payments. Change or cancel whenever you like.</p>
        </div>
        <div className="grid gap-6 md:grid-cols-3">
          {plans.map((p) => <PlanCard key={p.id} plan={p} />)}
        </div>
      </main>
    </>
  );
}
