// Single source of truth for what we sell. The landing page, checkout, and
// license enforcement all read from here so pricing never drifts between them.
//
// Benchmarks (Dec 2026): Devin Teams ~$80/mo flat, Runbear $99-399/mo,
// Lindy ~$50/member, Dify cloud $59-159/workspace, n8n self-host free with
// paid cloud/enterprise. Open-source peers give self-hosting away and charge
// for support, hosting and enterprise features; we do the same.

export type PlanId = "free" | "supported" | "managed" | "enterprise";

export interface Plan {
  id: PlanId;
  name: string;
  tagline: string;
  /** Monthly fee in USD. 0 = free, null = contact sales. */
  monthlyUsd: number | null;
  /** Annual prepay in USD (two months free). */
  annualUsd: number | null;
  priceNote: string;
  trialDays: number;
  /** How many distinct production domains one license may activate. */
  maxDomains: number;
  /** Bought through Stripe Checkout (free is issued directly; enterprise is sales-led). */
  checkout: boolean;
  cta: string;
  features: string[];
  /** Env var holding the Stripe Price id for monthly / annual billing. */
  stripePriceEnv?: { monthly: string; annual: string };
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "The installer and a license, no card.",
    monthlyUsd: 0,
    annualUsd: 0,
    priceNote: "forever · one workspace · community support",
    trialDays: 0,
    maxDomains: 2, // production + staging
    checkout: false,
    cta: "Install free",
    features: [
      "One-command install on any Kubernetes cluster or a single Linux VM",
      "One-click Slack app from a pre-filled manifest",
      "Claude Code, Codex and Amp with your own API keys",
      "Isolated sandbox per thread, credential-injecting egress proxy",
      "Help through GitHub issues",
    ],
  },
  supported: {
    id: "supported",
    name: "Supported",
    tagline: "Free, plus people who answer.",
    monthlyUsd: 99,
    annualUsd: 990,
    priceNote: "per workspace / month · unlimited users",
    trialDays: 14,
    maxDomains: 3,
    checkout: true,
    cta: "Get Supported",
    features: [
      "Everything in Free",
      "Tested upgrade path for every release",
      "Shared Slack channel with a one-business-day response",
      "Help debugging tools, harnesses and Slack setup",
    ],
    stripePriceEnv: { monthly: "STRIPE_PRICE_SUPPORTED_MONTHLY", annual: "STRIPE_PRICE_SUPPORTED_ANNUAL" },
  },
  managed: {
    id: "managed",
    name: "Managed",
    tagline: "We run it for you on dedicated infrastructure.",
    monthlyUsd: 299,
    annualUsd: 2990,
    priceNote: "per workspace / month + infrastructure at cost",
    trialDays: 0,
    maxDomains: 1,
    checkout: true,
    cta: "Get Managed",
    features: [
      "Everything in Supported",
      "Single-tenant cluster operated by us, in your region",
      "Compute passed through at cost, itemised (typically $80–250/mo)",
      "Upgrades, backups and monitoring handled",
    ],
    stripePriceEnv: { monthly: "STRIPE_PRICE_MANAGED_MONTHLY", annual: "STRIPE_PRICE_MANAGED_ANNUAL" },
  },
  enterprise: {
    id: "enterprise",
    name: "Enterprise",
    tagline: "Your VPC, your compliance team, our engineers.",
    monthlyUsd: null,
    annualUsd: null,
    priceNote: "annual contract",
    trialDays: 0,
    maxDomains: 25,
    checkout: false,
    cta: "Talk to us",
    features: [
      "Deployment into your VPC or air-gapped environment",
      "SSO (Okta, Google) and audit export",
      "Security review, DPA and custom terms",
      "SLA with a named engineer",
    ],
  },
};

export const ADD_ONS = [
  {
    id: "setup",
    name: "Setup service",
    priceUsd: 500,
    description: "We install it on your infrastructure with you on a call and connect your first two tools.",
  },
];

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && v in PLANS;
}

export function formatUsd(n: number): string {
  return "$" + n.toLocaleString("en-US");
}
