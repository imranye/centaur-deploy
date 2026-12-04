// Renders a static, backend-free click-through of the storefront for review:
// landing page -> plan CTA -> onboarding page with a sample license.
// Usage: npm run preview -- <outDir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { License } from "../src/license";
import { landingPage, onboardPage } from "../src/pages";

const out = process.argv[2] ?? "preview";
mkdirSync(out, { recursive: true });
const env = { PUBLIC_URL: "https://centaur-deploy-site.imran-c3f.workers.dev", CONTACT_URL: "https://github.com/imranye/centaur-deploy/issues" };

const sample = (plan: License["plan"]): License => ({
  key: plan === "managed" ? "CDP-M7QX-4KZD-9WTR-H2NB" : "CDP-7F3K-Q9WX-2M4T-BHC8",
  plan,
  status: plan === "selfhosted" ? "trialing" : "active",
  email: "ops@example.com",
  company: "Example Co (sample)",
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  checkoutSessionId: null,
  domains: [],
  createdAt: new Date().toISOString(),
  lastHeartbeatAt: null,
  lastReady: null,
});

writeFileSync(join(out, "index.html"), landingPage(env, { preview: true }));
writeFileSync(join(out, "onboard-selfhosted.html"), onboardPage(sample("selfhosted"), env, { preview: true }));
writeFileSync(join(out, "onboard-managed.html"), onboardPage(sample("managed"), env, { preview: true }));
console.log(`wrote preview to ${out}`);
