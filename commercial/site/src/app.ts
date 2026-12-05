import { checkActivation, DOMAIN_RE, generateLicenseKey, LICENSE_RE, type License, type LicenseStatus } from "./license";
import { isPlanId, PLANS } from "./plans";
import { buildSlackManifest, slackCreateAppUrl } from "./slack";
import { createCheckoutSession, verifyStripeSignature, type StripeEvent } from "./stripe";
import type { Store } from "./store";
import { landingPage, onboardPage, messagePage } from "./pages";

export interface Env {
  PUBLIC_URL: string; // e.g. https://centaur-deploy-site.imran-c3f.workers.dev
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_SUPPORTED_MONTHLY?: string;
  STRIPE_PRICE_SUPPORTED_ANNUAL?: string;
  STRIPE_PRICE_MANAGED_MONTHLY?: string;
  STRIPE_PRICE_MANAGED_ANNUAL?: string;
  /** Raw URL of commercial/installer/install.sh in our repo; served at /install.sh. */
  INSTALLER_SOURCE_URL: string;
  /** Optional Slack incoming-webhook for sales/ops notifications. */
  OPS_WEBHOOK_URL?: string;
  /** Where buyers reach us (issue tracker, form, or mailto). */
  CONTACT_URL: string;
}

export interface Deps {
  env: Env;
  store: Store;
  fetch: typeof fetch;
  now: () => Date;
  waitUntil?: (p: Promise<unknown>) => void;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy":
        "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self' https://checkout.stripe.com",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
    },
  });

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const url = new URL(req.url);
  const { pathname } = url;
  try {
    if (req.method === "GET" && pathname === "/") return html(landingPage(deps.env, { checkoutLive: checkoutLive(deps.env) }));
    if (req.method === "POST" && (pathname === "/start" || pathname === "/trial")) return startFree(req, deps);
    if (req.method === "GET" && pathname === "/healthz") return json({ ok: true });
    if (req.method === "GET" && pathname === "/install.sh") return installer(deps);
    if (req.method === "POST" && pathname === "/checkout") return checkout(req, deps);
    if (req.method === "GET" && pathname === "/onboard") return onboardFromSession(url, deps);
    if (req.method === "GET" && pathname.startsWith("/onboard/")) return onboard(pathname.slice(9), deps);
    if (req.method === "GET" && pathname === "/api/slack-manifest") return slackManifest(url);
    if (req.method === "POST" && pathname === "/api/stripe/webhook") return stripeWebhook(req, deps);
    if (req.method === "POST" && pathname === "/api/license/activate") return activate(req, deps);
    if (req.method === "POST" && pathname === "/api/license/heartbeat") return heartbeat(req, deps);
    if (req.method === "POST" && pathname === "/api/managed/request") return managedRequest(req, deps);
    return html(messagePage("Not found", "That page does not exist."), 404);
  } catch (err) {
    console.error("unhandled", err);
    return json({ error: "internal error" }, 500);
  }
}

export function checkoutLive(env: Env) {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_SUPPORTED_MONTHLY);
}

const EMAIL_RE = /^[^\s@<>]{1,64}@[^\s@<>]{1,255}\.[a-z]{2,}$/i;

// Free plan: issue a license with no card so anyone can install. Every
// install then shows up through activation + heartbeat, which is how we see
// adoption and who to offer Supported / Managed to.
async function startFree(req: Request, deps: Deps) {
  const form = await req.formData();
  if (String(form.get("website") ?? "")) return html(messagePage("Thanks", "We'll be in touch."), 200); // honeypot
  const email = String(form.get("email") ?? "").trim().slice(0, 254);
  const company = String(form.get("company") ?? "").trim().slice(0, 120) || null;
  if (!EMAIL_RE.test(email)) return html(messagePage("Check your email address", "Enter a work email so we can send you upgrade and security notices."), 400);
  const license: License = {
    key: generateLicenseKey(),
    plan: "free",
    status: "active",
    email,
    company,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    checkoutSessionId: null,
    domains: [],
    createdAt: deps.now().toISOString(),
    lastHeartbeatAt: null,
    lastReady: null,
  };
  await deps.store.insert(license);
  notifyOps(deps, `:seedling: Free install started: ${company ?? "?"} <${email}>`);
  return Response.redirect(`${deps.env.PUBLIC_URL}/onboard/${license.key}`, 303);
}

async function installer({ env, fetch }: Deps) {
  const res = await fetch(env.INSTALLER_SOURCE_URL, { cf: { cacheTtl: 300 } } as RequestInit);
  if (!res.ok) return new Response("installer temporarily unavailable\n", { status: 502 });
  return new Response(res.body, {
    headers: { "content-type": "text/x-shellscript; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}

async function checkout(req: Request, deps: Deps) {
  const form = await req.formData();
  const plan = form.get("plan");
  const billing = form.get("billing") === "annual" ? "annual" : "monthly";
  if (!isPlanId(plan) || !PLANS[plan].checkout) return html(messagePage("Unknown plan", "Pick a plan from the pricing table."), 400);
  const p = PLANS[plan];
  const priceId = deps.env[p.stripePriceEnv![billing] as keyof Env] as string | undefined;
  if (!deps.env.STRIPE_SECRET_KEY || !priceId) {
    return html(messagePage("Checkout is not live yet", `Reach us at ${deps.env.CONTACT_URL} and we will set you up today.`), 503);
  }
  const base = deps.env.PUBLIC_URL;
  const session = await createCheckoutSession(
    deps.env.STRIPE_SECRET_KEY,
    {
      priceId,
      plan,
      trialDays: p.trialDays,
      successUrl: `${base}/onboard?session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${base}/#pricing`,
    },
    deps.fetch,
  );
  return Response.redirect(session.url, 303);
}

// ---------------------------------------------------------------------------
// License issuance. Called from the webhook and from the success redirect (in
// case the buyer lands before the webhook does); idempotent on session id.
// ---------------------------------------------------------------------------
async function ensureLicenseForSession(session: Record<string, any>, deps: Deps): Promise<License | null> {
  const existing = await deps.store.getByCheckoutSession(session.id);
  if (existing) return existing;
  if (session.status !== "complete") return null;
  const plan = session.metadata?.plan;
  if (!isPlanId(plan)) return null;
  const company = (session.custom_fields ?? []).find((f: any) => f.key === "company")?.text?.value ?? null;
  const license: License = {
    key: generateLicenseKey(),
    plan,
    status: PLANS[plan].trialDays > 0 ? "trialing" : "active",
    email: session.customer_details?.email ?? session.customer_email ?? "",
    company,
    stripeCustomerId: session.customer ?? null,
    stripeSubscriptionId: session.subscription ?? null,
    checkoutSessionId: session.id,
    domains: [],
    createdAt: deps.now().toISOString(),
    lastHeartbeatAt: null,
    lastReady: null,
  };
  await deps.store.insert(license);
  const stored = await deps.store.getByCheckoutSession(session.id);
  if (stored?.key === license.key) {
    notifyOps(deps, `:tada: New ${PLANS[plan].name} customer: ${company ?? "?"} <${license.email}>`);
  }
  return stored;
}

async function onboardFromSession(url: URL, deps: Deps) {
  const id = url.searchParams.get("session_id") ?? "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return html(messagePage("Missing checkout session", "Use the link from your receipt."), 400);
  let license = await deps.store.getByCheckoutSession(id);
  if (!license && deps.env.STRIPE_SECRET_KEY) {
    const res = await deps.fetch(`https://api.stripe.com/v1/checkout/sessions/${id}`, {
      headers: { authorization: `Bearer ${deps.env.STRIPE_SECRET_KEY}` },
    });
    if (res.ok) license = await ensureLicenseForSession(await res.json(), deps);
  }
  if (!license) return html(messagePage("Finishing up…", "Payment is still confirming. Refresh in a few seconds."), 202);
  return Response.redirect(`${deps.env.PUBLIC_URL}/onboard/${license.key}`, 303);
}

async function onboard(key: string, deps: Deps) {
  if (!LICENSE_RE.test(key)) return html(messagePage("Not found", "That onboarding link is not valid."), 404);
  const license = await deps.store.getByKey(key);
  if (!license) return html(messagePage("Not found", "That onboarding link is not valid."), 404);
  return html(onboardPage(license, deps.env));
}

function slackManifest(url: URL) {
  const domain = (url.searchParams.get("domain") ?? "").toLowerCase();
  if (!DOMAIN_RE.test(domain)) return json({ error: "invalid domain" }, 400);
  const botName = (url.searchParams.get("name") ?? "Centaur").slice(0, 35) || "Centaur";
  return json({ manifest: buildSlackManifest({ domain, botName }), createUrl: slackCreateAppUrl({ domain, botName }) });
}

const STRIPE_STATUS: Record<string, LicenseStatus> = {
  trialing: "trialing",
  active: "active",
  past_due: "past_due",
  unpaid: "past_due",
  incomplete: "past_due",
  paused: "past_due",
  canceled: "canceled",
  incomplete_expired: "canceled",
};

async function stripeWebhook(req: Request, deps: Deps) {
  const secret = deps.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return json({ error: "webhooks not configured" }, 503);
  const payload = await req.text();
  const ok = await verifyStripeSignature(payload, req.headers.get("stripe-signature"), secret, Math.floor(deps.now().getTime() / 1000));
  if (!ok) return json({ error: "bad signature" }, 400);
  const event = JSON.parse(payload) as StripeEvent;
  const obj = event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
      await ensureLicenseForSession(obj, deps);
      break;
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const license = await deps.store.getBySubscription(obj.id);
      const status = event.type === "customer.subscription.deleted" ? "canceled" : STRIPE_STATUS[obj.status];
      if (license && status && status !== license.status) {
        await deps.store.setStatus(license.key, status);
        if (status === "canceled") notifyOps(deps, `:wave: Churned: ${license.company ?? license.email} (${license.plan})`);
      }
      break;
    }
  }
  return json({ received: true });
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const v = await req.json();
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function activate(req: Request, deps: Deps) {
  const body = await readJson(req);
  const key = String(body?.license ?? "");
  const domain = String(body?.domain ?? "").toLowerCase();
  if (!LICENSE_RE.test(key) || !DOMAIN_RE.test(domain)) return json({ error: "license and domain are required" }, 400);
  const result = checkActivation(await deps.store.getByKey(key), domain, deps.now());
  if (!result.ok) return json({ error: result.error }, result.status);
  if (result.newDomain) {
    await deps.store.setDomains(key, result.license.domains);
    notifyOps(deps, `:rocket: ${result.license.company ?? result.license.email} activated on ${domain}`);
  }
  return json({ ok: true, plan: result.license.plan, status: result.license.status, domains: result.license.domains });
}

async function heartbeat(req: Request, deps: Deps) {
  const body = await readJson(req);
  const key = String(body?.license ?? "");
  if (!LICENSE_RE.test(key)) return json({ error: "license required" }, 400);
  const license = await deps.store.getByKey(key);
  if (!license) return json({ error: "unknown license key" }, 404);
  const ready = typeof body?.ready === "boolean" ? body.ready : null;
  await deps.store.heartbeat(key, deps.now().toISOString(), ready);
  return json({ ok: true, status: license.status });
}

async function managedRequest(req: Request, deps: Deps) {
  const form = await req.formData();
  const key = String(form.get("license") ?? "");
  const license = LICENSE_RE.test(key) ? await deps.store.getByKey(key) : null;
  if (!license || license.plan !== "managed") return html(messagePage("Not found", "That license is not a Managed plan."), 404);
  const field = (n: string, max = 200) => String(form.get(n) ?? "").trim().slice(0, max);
  const r = {
    licenseKey: key,
    region: field("region", 40) || "us-east",
    slackWorkspace: field("slack_workspace"),
    contact: field("contact"),
    notes: field("notes", 2000),
    createdAt: deps.now().toISOString(),
  };
  if (!r.slackWorkspace || !r.contact) return html(messagePage("Missing details", "Slack workspace and contact are required."), 400);
  await deps.store.addManagedRequest(r);
  notifyOps(deps, `:building_construction: Managed provisioning requested by ${license.company ?? license.email}: ${r.slackWorkspace} in ${r.region}`);
  return html(
    messagePage(
      "We're provisioning your cluster",
      "Within one business day you'll get an email with a one-time secure link to paste your Slack and model keys. Nothing else is needed from you.",
    ),
  );
}

function notifyOps(deps: Deps, text: string) {
  if (!deps.env.OPS_WEBHOOK_URL) return;
  const p = deps
    .fetch(deps.env.OPS_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
    })
    .catch((e) => console.error("ops webhook failed", e));
  deps.waitUntil ? deps.waitUntil(p) : void p;
}
