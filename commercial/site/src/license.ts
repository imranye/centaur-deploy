import { PLANS, type PlanId } from "./plans";

// Crockford-style alphabet: no 0/O/1/I/L/U to avoid transcription mistakes.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

export const LICENSE_RE = /^CDP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function generateLicenseKey(random: (n: number) => Uint8Array = randomBytes): string {
  const groups: string[] = [];
  for (let g = 0; g < 4; g++) {
    // Rejection sampling keeps the distribution uniform over the alphabet.
    let group = "";
    while (group.length < 4) {
      for (const b of random(8)) {
        if (b < 240 && group.length < 4) group += ALPHABET[b % ALPHABET.length];
      }
    }
    groups.push(group);
  }
  return `CDP-${groups.join("-")}`;
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

export type LicenseStatus = "trialing" | "active" | "past_due" | "canceled";

export interface License {
  key: string;
  plan: PlanId;
  status: LicenseStatus;
  email: string;
  company: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  checkoutSessionId: string | null;
  domains: string[];
  createdAt: string;
  lastHeartbeatAt: string | null;
  lastReady: boolean | null;
}

export type ActivationResult =
  | { ok: true; license: License; newDomain: boolean }
  | { ok: false; status: 402 | 403 | 404; error: string };

/**
 * Decide whether `domain` may run under `license`. Pure so it is easy to test;
 * the caller persists `license.domains` when `newDomain` is true.
 */
export function checkActivation(license: License | null, domain: string, now?: Date): ActivationResult {
  if (!license) return { ok: false, status: 404, error: "unknown license key" };
  if (license.status === "canceled") {
    return { ok: false, status: 402, error: "subscription canceled; renew at https://centaur-deploy-site.imran-c3f.workers.dev/#pricing" };
  }
  if (license.status === "trialing" && !license.stripeSubscriptionId && now) {
    const ends = new Date(license.createdAt).getTime() + PLANS[license.plan].trialDays * 86_400_000;
    if (now.getTime() > ends) return { ok: false, status: 402, error: "trial ended; pick a plan at https://centaur-deploy-site.imran-c3f.workers.dev/#pricing" };
  }
  // past_due keeps working (grace period) so a failed card never takes a team's agent offline.
  const d = domain.toLowerCase();
  if (license.domains.includes(d)) return { ok: true, license, newDomain: false };
  const max = PLANS[license.plan].maxDomains;
  if (license.domains.length >= max) {
    return {
      ok: false,
      status: 403,
      error: `license already active on ${license.domains.join(", ")} (plan allows ${max}); open an issue at https://github.com/imranye/centaur-deploy/issues to move it`,
    };
  }
  return { ok: true, license: { ...license, domains: [...license.domains, d] }, newDomain: true };
}

export const DOMAIN_RE = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
