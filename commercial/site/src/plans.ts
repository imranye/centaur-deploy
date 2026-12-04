// Single source of truth for what we sell. The landing page, checkout, and
// license enforcement all read from here so pricing never drifts between them.

export type PlanId = "selfhosted" | "managed" | "enterprise";

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  /** Monthly platform fee in USD. null = contact sales. */
  monthlyUsd: number | null;
  /** Annual prepay in USD (two months free). */
  annualUsd: number | null;
  priceNote: string;
  trialDays: number;
  /** How many distinct production domains one license may activate. */
  maxDomains: number;
  checkout: boolean;
  cta: string;
  features: string[];
  /** Env var holding the Stripe Price id for monthly / annual billing. */
  stripePriceEnv?: { monthly: string; annual: string };
}

export const PLANS: Record<PlanId, Plan> = {
  selfhosted: {
    id: "selfhosted",
    name: "Self-Hosted",
    tagline: "Your Slack, your cloud, your model keys.",
    monthlyUsd: 990,
    annualUsd: 9900,
    priceNote: "per workspace / month · unlimited users",
    trialDays: 14,
    maxDomains: 2, // production + staging
    checkout: true,
    cta: "Start 14-day trial",
    features: [
      "One-command install on any Kubernetes cluster or a single Linux VM",
      "One-click Slack app from a pre-filled manifest",
      "Claude Code, Codex, and Amp harnesses with your own API keys",
      "Isolated sandbox per thread, credential-injecting egress proxy",
      "Tested upgrades and security patches every release",
      "Business-hours support by email and shared Slack channel",
    ],
    stripePriceEnv: { monthly: "STRIPE_PRICE_SELFHOSTED_MONTHLY", annual: "STRIPE_PRICE_SELFHOSTED_ANNUAL" },
  },
  managed: {
    id: "managed",
    name: "Managed",
    tagline: "We run it for you on dedicated infrastructure.",
    monthlyUsd: 2490,
    annualUsd: 24900,
    priceNote: "per workspace / month + infrastructure at cost",
    trialDays: 0,
    maxDomains: 1,
    checkout: true,
    cta: "Get Managed",
    features: [
      "Everything in Self-Hosted",
      "Single-tenant cluster operated by us, in your region",
      "Compute passed through at cost, itemised monthly (typically $200–600)",
      "Upgrades, backups, monitoring, and on-call handled",
      "99.5% uptime SLA",
      "Onboarding call and your first two tools wired up",
    ],
    stripePriceEnv: { monthly: "STRIPE_PRICE_MANAGED_MONTHLY", annual: "STRIPE_PRICE_MANAGED_ANNUAL" },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Your VPC, your compliance team, our engineers.",
    monthlyUsd: null,
    annualUsd: null,
    priceNote: "annual contract, from $40k / year",
    trialDays: 0,
    maxDomains: 25,
    checkout: false,
    cta: "Talk to us",
    features: [
      "Deployment into your VPC or air-gapped environment",
      "SSO (Okta, Google) and audit export",
      "Security review, DPA, and custom terms",
      "99.9% SLA with named support engineer",
      "Custom tools and workflows built with your team",
    ],
  },
};

export const ADD_ONS = [
  {
    id: "launch",
    name: "Launch Package",
    priceUsd: 4000,
    description:
      "Two-week engagement: we deploy with you, connect three internal tools, and ship one recurring workflow.",
  },
];

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && v in PLANS;
}

export function formatUsd(n: number): string {
  return "$" + n.toLocaleString("en-US");
}
