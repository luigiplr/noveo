// The plans, in one place: the landing page and the pricing page both read them.
export const plans = [
  {
    id: "solo",
    name: "Solo",
    price: 0,
    blurb: "For one person sending a few invoices a month.",
    features: ["5 invoices a month", "Card and bank payments", "PDF export"],
  },
  {
    id: "studio",
    name: "Studio",
    price: 18,
    blurb: "For a small team that bills every week.",
    features: ["Unlimited invoices", "Up to 5 people", "Recurring invoices", "Payment reminders"],
    featured: true,
  },
  {
    id: "agency",
    name: "Agency",
    price: 49,
    blurb: "For studios with several clients and currencies.",
    features: ["Everything in Studio", "Unlimited people", "Multiple currencies", "Client portal"],
  },
];
