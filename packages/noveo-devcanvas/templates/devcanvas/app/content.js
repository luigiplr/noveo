export const site = {
  name: "DevCanvas",
  description: "An AI workspace that helps your team plan, build and review production software.",
  email: "hello@devcanvas.app",
};

export const nav = [
  { label: "Features", href: "#features" },
  { label: "Workflow", href: "#workflow" },
  { label: "Customers", href: "#customers" },
  { label: "Pricing", href: "#pricing" },
];

export const companyLogos = ["Northstar", "Vertex", "Arcadia", "Layers", "Supernatural"];

export const workflow = [
  {
    id: "connect",
    number: "01",
    label: "Connect your workspace",
    title: "Bring your repository and your context",
    description: "Connect GitHub, choose a repository and add the docs your team already uses. DevCanvas builds a project map before it writes a line.",
    action: "Repository connected",
  },
  {
    id: "shape",
    number: "02",
    label: "Shape the work",
    title: "Turn a rough idea into a clear plan",
    description: "Describe the outcome in plain language. Your agent breaks it into reviewable tasks, finds the relevant files and flags decisions for you.",
    action: "Implementation plan ready",
  },
  {
    id: "ship",
    number: "03",
    label: "Review and ship",
    title: "Keep every change under your control",
    description: "Inspect the diff, run checks and ask for changes in the same workspace. Nothing merges until your team is happy with it.",
    action: "All checks passed",
  },
];

export const steps = [
  {
    id: "repository",
    number: "01",
    title: "Add your repository",
    short: "Connect",
    description: "Pick a GitHub repository and a branch. DevCanvas reads the structure, scripts and conventions before suggesting anything.",
  },
  {
    id: "tools",
    number: "02",
    title: "Choose your tools",
    short: "Configure",
    description: "Add issue tracking, documentation and deployment context. Give each agent only the tools and environments it needs.",
  },
  {
    id: "build",
    number: "03",
    title: "Build with your agent",
    short: "Create",
    description: "Ask for a feature, a fix or a refactor. Follow the plan, inspect every edit and run the project checks as you go.",
  },
];

export const testimonials = [
  { quote: "DevCanvas gives our senior engineers more time for the decisions that matter. The first draft is useful, and the review trail is clear.", name: "Maya Chen", role: "VP Engineering, Northstar", initials: "MC" },
  { quote: "We went from a scoped ticket to a reviewed pull request in one afternoon. The plan caught two edge cases before implementation started.", name: "Elliot Brooks", role: "Staff Engineer, Vertex", initials: "EB" },
  { quote: "Our small platform team can finally keep the internal tools moving without putting product work on hold.", name: "Priya Nair", role: "Co-founder, Arcadia", initials: "PN" },
  { quote: "The diff view is the difference. Everyone can see what changed, why it changed and which checks ran before approving it.", name: "Theo Martin", role: "Engineering Lead, Layers", initials: "TM" },
  { quote: "It understands our conventions after one pass through the repo. New engineers are productive without learning every corner first.", name: "Sofia Alvarez", role: "CTO, Commonplace", initials: "SA" },
  { quote: "Parallel agents handle the migrations while I focus on the data model. It feels like adding a careful teammate, not a black box.", name: "Noah Williams", role: "Principal Engineer, Mercury", initials: "NW" },
  { quote: "The setup took minutes. By lunch we had a working prototype, tests and a clean handoff for the team in another timezone.", name: "Amara Okafor", role: "Product Engineer, Daybreak", initials: "AO" },
  { quote: "I use it for the repetitive parts of maintenance: dependency updates, test fixtures and small API changes. It saves real time every week.", name: "Lucas Kim", role: "Maintainer, Openfield", initials: "LK" },
  { quote: "DevCanvas keeps product context beside the code. Fewer tabs, fewer lost decisions and much better handoffs.", name: "Isabelle Rossi", role: "Product Director, Fable", initials: "IR" },
  { quote: "We reviewed a week's worth of dependency PRs in one sitting. Every update came with a concise summary and the relevant test output.", name: "Ben Carter", role: "Platform Lead, Foundry", initials: "BC" },
  { quote: "Our designers can describe a UI change and inspect the result without waiting for the next engineering cycle.", name: "Hana Sato", role: "Design Engineer, Formwork", initials: "HS" },
  { quote: "It helped us untangle a legacy billing module without losing the odd business rules hidden inside it.", name: "Gabriel Moore", role: "Software Architect, Tandem", initials: "GM" },
];

export const plans = [
  {
    name: "Starter",
    description: "For trying DevCanvas on your own projects.",
    monthly: 0,
    annual: 0,
    suffix: "forever",
    cta: "Start building",
    features: ["1 active project", "1 AI agent", "Community integrations", "7-day run history"],
  },
  {
    name: "Studio",
    description: "For small teams shipping every week.",
    monthly: 16,
    annual: 12,
    suffix: "per editor / month",
    cta: "Try Studio free",
    popular: true,
    features: ["Unlimited projects", "3 parallel agents", "GitHub and Linear sync", "30-day run history", "Shared team instructions", "Priority support"],
  },
  {
    name: "Scale",
    description: "For organizations with more moving parts.",
    monthly: 32,
    annual: 24,
    suffix: "per editor / month",
    cta: "Choose Scale",
    features: ["Everything in Studio", "Unlimited parallel agents", "Private MCP servers", "Audit log and SSO", "Custom retention controls", "Dedicated onboarding"],
  },
];

export const faqs = [
  { question: "What can DevCanvas build?", answer: "DevCanvas can help with features, bug fixes, refactors, tests and routine maintenance. It works from your repository and project instructions, then proposes a plan and reviewable changes. You stay in control of what runs and what merges." },
  { question: "Which repositories and stacks are supported?", answer: "You can connect public or private GitHub repositories. DevCanvas works with common JavaScript and TypeScript stacks, Python, Go, Rust and mixed-codebase projects. The agent reads your scripts and conventions before choosing commands." },
  { question: "Can I review changes before they are applied?", answer: "Yes. Every proposed edit appears in a visual diff with its surrounding context. You can accept it, ask for another approach or leave a comment. Commits and pull requests always remain explicit actions." },
  { question: "How do agents use our tools?", answer: "You choose which integrations and MCP servers are available to each workspace. Tool calls are visible in the run history, and sensitive credentials should be stored in your own secret manager rather than in prompts or source files." },
  { question: "Is there a free plan?", answer: "Starter is free and includes one active project and one agent. Studio and Scale include a 14-day trial, so a team can test the full workflow before choosing a paid plan." },
  { question: "Can several agents work at once?", answer: "Yes. Paid plans can split independent tasks across parallel agents. Each run keeps its own plan, changed files and checks, making it easier to review the work when everything comes back together." },
];

export const footerGroups = [
  { title: "Product", links: [{ label: "Features", href: "#features" }, { label: "Workflow", href: "#workflow" }, { label: "Integrations", href: "#integrations" }, { label: "Pricing", href: "#pricing" }] },
  { title: "Resources", links: [{ label: "Customer stories", href: "#customers" }, { label: "How it works", href: "#workflow" }, { label: "Common questions", href: "#faq" }, { label: "Start a project", href: "#cta" }] },
  { title: "Company", links: [{ label: "About DevCanvas", href: "#about" }, { label: "Engineering teams", href: "#customers" }, { label: "Contact", href: "mailto:hello@devcanvas.app" }, { label: "Plans", href: "#pricing" }] },
];
