import { beforeEach, describe, expect, it } from "vitest";
import { handle, type Deps } from "../src/app";
import { checkActivation, generateLicenseKey, LICENSE_RE, type License } from "../src/license";
import { buildSlackManifest, slackCreateAppUrl } from "../src/slack";
import { checkoutForm, hmacHex, verifyStripeSignature } from "../src/stripe";
import { MemoryStore } from "../src/store";

const NOW = new Date("2026-12-04T12:00:00Z");
const WH_SECRET = "whsec_test";

function makeDeps(overrides: Partial<Deps["env"]> = {}) {
  const store = new MemoryStore();
  const calls: { url: string; init?: RequestInit }[] = [];
  const responses = new Map<string, () => Response>();
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    for (const [prefix, fn] of responses) if (url.startsWith(prefix)) return fn();
    return new Response("not mocked", { status: 599 });
  }) as typeof fetch;
  const deps: Deps = {
    env: {
      PUBLIC_URL: "https://cdeploy.test",
      CONTACT_URL: "sales@cdeploy.test",
      INSTALLER_SOURCE_URL: "https://raw.example/install.sh",
      STRIPE_SECRET_KEY: "sk_test",
      STRIPE_WEBHOOK_SECRET: WH_SECRET,
      STRIPE_PRICE_SUPPORTED_MONTHLY: "price_sh_m",
      STRIPE_PRICE_SUPPORTED_ANNUAL: "price_sh_a",
      STRIPE_PRICE_MANAGED_MONTHLY: "price_mg_m",
      STRIPE_PRICE_MANAGED_ANNUAL: "price_mg_a",
      OPS_WEBHOOK_URL: "https://hooks.slack.test/ops",
      ...overrides,
    },
    store,
    fetch: fetcher,
    now: () => NOW,
  };
  responses.set("https://hooks.slack.test", () => new Response("ok"));
  return { deps, store, calls, responses };
}

async function signed(payload: object, secret = WH_SECRET, t = Math.floor(NOW.getTime() / 1000)) {
  const body = JSON.stringify(payload);
  return { body, sig: `t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}` };
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: "cs_test_123",
    status: "complete",
    customer: "cus_1",
    subscription: "sub_1",
    customer_details: { email: "ops@acme.test" },
    metadata: { plan: "supported" },
    custom_fields: [{ key: "company", text: { value: "Acme" } }],
    ...overrides,
  };
}

async function webhook(deps: Deps, event: object, secret?: string) {
  const { body, sig } = await signed(event, secret);
  return handle(
    new Request("https://cdeploy.test/api/stripe/webhook", { method: "POST", body, headers: { "stripe-signature": sig } }),
    deps,
  );
}

const post = (deps: Deps, path: string, body: object) =>
  handle(
    new Request(`https://cdeploy.test${path}`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
    deps,
  );

describe("license keys", () => {
  it("generates well-formed, unique keys", () => {
    const keys = new Set(Array.from({ length: 500 }, () => generateLicenseKey()));
    expect(keys.size).toBe(500);
    for (const k of keys) expect(k).toMatch(LICENSE_RE);
    for (const k of keys) expect(k.slice(4)).not.toMatch(/[01OILU]/);
  });

  it("matches the installer's validation regex", () => {
    // Keep in sync with commercial/installer/install.sh.
    const installerRe = /^CDP-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
    expect(generateLicenseKey()).toMatch(installerRe);
  });
});

describe("activation rules", () => {
  const base: License = {
    key: "CDP-AAAA-BBBB-CCCC-DDDD",
    plan: "free",
    status: "active",
    email: "x@y.z",
    company: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    checkoutSessionId: null,
    domains: [],
    createdAt: NOW.toISOString(),
    lastHeartbeatAt: null,
    lastReady: null,
  };

  it("binds new domains up to the plan limit, then refuses", () => {
    let l = base;
    for (const d of ["a.acme.com", "b.acme.com"]) {
      const r = checkActivation(l, d);
      expect(r.ok).toBe(true);
      if (r.ok) l = r.license;
    }
    const r = checkActivation(l, "c.acme.com");
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it("re-activating a bound domain is free and case-insensitive", () => {
    const r = checkActivation({ ...base, domains: ["a.acme.com"] }, "A.ACME.com");
    expect(r).toMatchObject({ ok: true, newDomain: false });
  });

  it("keeps past_due working (grace) but refuses canceled", () => {
    expect(checkActivation({ ...base, status: "past_due" }, "a.acme.com").ok).toBe(true);
    expect(checkActivation({ ...base, status: "canceled" }, "a.acme.com")).toMatchObject({ ok: false, status: 402 });
    expect(checkActivation(null, "a.acme.com")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("stripe signatures", () => {
  it("accepts a valid signature and rejects tampering, wrong secret and replays", async () => {
    const t = 1_700_000_000;
    const body = '{"a":1}';
    const sig = `t=${t},v1=${await hmacHex("s", `${t}.${body}`)}`;
    expect(await verifyStripeSignature(body, sig, "s", t)).toBe(true);
    expect(await verifyStripeSignature('{"a":2}', sig, "s", t)).toBe(false);
    expect(await verifyStripeSignature(body, sig, "other", t)).toBe(false);
    expect(await verifyStripeSignature(body, sig, "s", t + 301)).toBe(false);
    expect(await verifyStripeSignature(body, null, "s", t)).toBe(false);
  });

  it("builds a subscription checkout with trial only when the plan has one", () => {
    const f = checkoutForm({ priceId: "p", plan: "supported", trialDays: 14, successUrl: "s", cancelUrl: "c" });
    expect(f.get("mode")).toBe("subscription");
    expect(f.get("subscription_data[trial_period_days]")).toBe("14");
    expect(f.get("metadata[plan]")).toBe("supported");
    const g = checkoutForm({ priceId: "p", plan: "managed", trialDays: 0, successUrl: "s", cancelUrl: "c" });
    expect(g.has("subscription_data[trial_period_days]")).toBe(false);
  });
});

describe("slack manifest", () => {
  it("points events and interactivity at the customer's own host", () => {
    const m = buildSlackManifest({ domain: "agents.acme.com", botName: "Acme Bot" });
    expect(m.settings.event_subscriptions.request_url).toBe("https://agents.acme.com/api/webhooks/slack");
    expect(m.settings.interactivity.request_url).toBe("https://agents.acme.com/api/webhooks/slack");
    expect(m.oauth_config.scopes.bot).toContain("app_mentions:read");
    expect(m.features.bot_user.display_name).toBe("acme-bot");
    expect(slackCreateAppUrl({ domain: "agents.acme.com" })).toMatch(/^https:\/\/api\.slack\.com\/apps\?new_app=1&manifest_json=/);
  });
});

describe("purchase to install flow", () => {
  let ctx: ReturnType<typeof makeDeps>;
  beforeEach(() => {
    ctx = makeDeps();
  });

  it("checkout redirects to Stripe with the right price", async () => {
    ctx.responses.set("https://api.stripe.com/v1/checkout/sessions", () =>
      Response.json({ id: "cs_x", url: "https://checkout.stripe.com/c/cs_x" }),
    );
    const form = new FormData();
    form.set("plan", "supported");
    form.set("billing", "annual");
    const res = await handle(new Request("https://cdeploy.test/checkout", { method: "POST", body: form }), ctx.deps);
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://checkout.stripe.com/c/cs_x");
    const sent = new URLSearchParams(String(ctx.calls.find((c) => c.url.includes("checkout/sessions"))!.init!.body));
    expect(sent.get("line_items[0][price]")).toBe("price_sh_a");
    expect(sent.get("success_url")).toBe("https://cdeploy.test/onboard?session_id={CHECKOUT_SESSION_ID}");
  });

  it("refuses checkout for enterprise and unknown plans", async () => {
    for (const plan of ["enterprise", "free", "bogus"]) {
      const form = new FormData();
      form.set("plan", plan);
      const res = await handle(new Request("https://cdeploy.test/checkout", { method: "POST", body: form }), ctx.deps);
      expect(res.status).toBe(400);
    }
  });

  it("issues exactly one license per checkout session, even with duplicate webhooks", async () => {
    const evt = { id: "evt_1", type: "checkout.session.completed", data: { object: session() } };
    expect((await webhook(ctx.deps, evt)).status).toBe(200);
    expect((await webhook(ctx.deps, evt)).status).toBe(200);
    expect(ctx.store.licenses.size).toBe(1);
    const l = [...ctx.store.licenses.values()][0];
    expect(l).toMatchObject({ plan: "supported", status: "trialing", company: "Acme", email: "ops@acme.test" });
    expect(ctx.calls.filter((c) => c.url.startsWith("https://hooks.slack.test")).length).toBe(1);
  });

  it("rejects webhooks with a bad signature", async () => {
    const res = await webhook(ctx.deps, { id: "e", type: "checkout.session.completed", data: { object: session() } }, "wrong");
    expect(res.status).toBe(400);
    expect(ctx.store.licenses.size).toBe(0);
  });

  it("onboarding works even if the buyer beats the webhook", async () => {
    ctx.responses.set("https://api.stripe.com/v1/checkout/sessions/cs_test_123", () => Response.json(session()));
    const res = await handle(new Request("https://cdeploy.test/onboard?session_id=cs_test_123"), ctx.deps);
    expect(res.status).toBe(303);
    const key = res.headers.get("location")!.split("/onboard/")[1];
    expect(key).toMatch(LICENSE_RE);
    const page = await handle(new Request(`https://cdeploy.test/onboard/${key}`), ctx.deps);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain(key);
    expect(html).toContain("Create Slack app");
  });

  it("escapes buyer-supplied text on the onboarding page", async () => {
    await webhook(ctx.deps, {
      id: "e",
      type: "checkout.session.completed",
      data: { object: session({ custom_fields: [{ key: "company", text: { value: "<script>x</script>" } }] }) },
    });
    const key = [...ctx.store.licenses.keys()][0];
    const html = await (await handle(new Request(`https://cdeploy.test/onboard/${key}`), ctx.deps)).text();
    expect(html).not.toContain("<script>x</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("installer activation binds the domain; cancellation then blocks new installs", async () => {
    await webhook(ctx.deps, { id: "e1", type: "checkout.session.completed", data: { object: session() } });
    const key = [...ctx.store.licenses.keys()][0];

    const ok = await post(ctx.deps, "/api/license/activate", { license: key, domain: "agents.acme.com" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, plan: "supported", domains: ["agents.acme.com"] });

    const hb = await post(ctx.deps, "/api/license/heartbeat", { license: key, ready: true });
    expect(hb.status).toBe(200);
    expect(ctx.store.licenses.get(key)).toMatchObject({ lastReady: true, lastHeartbeatAt: NOW.toISOString() });

    await webhook(ctx.deps, { id: "e2", type: "customer.subscription.updated", data: { object: { id: "sub_1", status: "past_due" } } });
    expect(ctx.store.licenses.get(key)!.status).toBe("past_due");
    expect((await post(ctx.deps, "/api/license/activate", { license: key, domain: "agents.acme.com" })).status).toBe(200);

    await webhook(ctx.deps, { id: "e3", type: "customer.subscription.deleted", data: { object: { id: "sub_1", status: "canceled" } } });
    const denied = await post(ctx.deps, "/api/license/activate", { license: key, domain: "agents.acme.com" });
    expect(denied.status).toBe(402);
  });

  it("validates activation input", async () => {
    expect((await post(ctx.deps, "/api/license/activate", { license: "nope", domain: "a.b" })).status).toBe(400);
    expect((await post(ctx.deps, "/api/license/activate", { license: "CDP-AAAA-BBBB-CCCC-DDDD", domain: "a.b" })).status).toBe(404);
    const bad = await handle(new Request("https://cdeploy.test/api/license/activate", { method: "POST", body: "{" }), ctx.deps);
    expect(bad.status).toBe(400);
  });

  it("managed plan buyers can request provisioning; others cannot", async () => {
    await webhook(ctx.deps, {
      id: "e",
      type: "checkout.session.completed",
      data: { object: session({ id: "cs_m", subscription: "sub_m", metadata: { plan: "managed" } }) },
    });
    const key = [...ctx.store.licenses.values()].find((l) => l.plan === "managed")!.key;
    const form = new FormData();
    form.set("license", key);
    form.set("region", "eu-west");
    form.set("slack_workspace", "acme.slack.com");
    form.set("contact", "Dana, dana@acme.test");
    const res = await handle(new Request("https://cdeploy.test/api/managed/request", { method: "POST", body: form }), ctx.deps);
    expect(res.status).toBe(200);
    expect(ctx.store.managed).toHaveLength(1);
    expect(ctx.store.managed[0]).toMatchObject({ region: "eu-west", slackWorkspace: "acme.slack.com" });
  });

  it("free plan issues an active license with no card and no expiry", async () => {
    const form = new FormData();
    form.set("email", "dana@acme.test");
    form.set("company", "Acme");
    const res = await handle(new Request("https://cdeploy.test/start", { method: "POST", body: form }), ctx.deps);
    expect(res.status).toBe(303);
    const key = res.headers.get("location")!.split("/onboard/")[1];
    expect(ctx.store.licenses.get(key)).toMatchObject({ status: "active", plan: "free", email: "dana@acme.test" });
    expect((await post(ctx.deps, "/api/license/activate", { license: key, domain: "agents.acme.com" })).status).toBe(200);
    const muchLater = { ...ctx.deps, now: () => new Date(NOW.getTime() + 400 * 86_400_000) };
    expect((await post(muchLater, "/api/license/activate", { license: key, domain: "agents.acme.com" })).status).toBe(200);
  });

  it("an unconverted Stripe-less trial stops activating after its trial days", () => {
    const l = { key: "CDP-AAAA-BBBB-CCCC-DDDD", plan: "supported" as const, status: "trialing" as const, email: "", company: null,
      stripeCustomerId: null, stripeSubscriptionId: null, checkoutSessionId: null, domains: [], createdAt: NOW.toISOString(),
      lastHeartbeatAt: null, lastReady: null };
    expect(checkActivation(l, "a.acme.com", new Date(NOW.getTime() + 13 * 86_400_000)).ok).toBe(true);
    expect(checkActivation(l, "a.acme.com", new Date(NOW.getTime() + 15 * 86_400_000))).toMatchObject({ ok: false, status: 402 });
  });

  it("free signup rejects bad emails and silently drops honeypot bots", async () => {
    const bad = new FormData();
    bad.set("email", "not-an-email");
    expect((await handle(new Request("https://cdeploy.test/start", { method: "POST", body: bad }), ctx.deps)).status).toBe(400);
    const bot = new FormData();
    bot.set("email", "bot@spam.test");
    bot.set("website", "http://spam");
    expect((await handle(new Request("https://cdeploy.test/start", { method: "POST", body: bot }), ctx.deps)).status).toBe(200);
    expect(ctx.store.licenses.size).toBe(0);
  });

  it("without Stripe, paid plans link to contact and the free signup still works", async () => {
    const { deps } = makeDeps({ STRIPE_SECRET_KEY: undefined });
    const html = await (await handle(new Request("https://cdeploy.test/"), deps)).text();
    expect(html).toContain('action="/start"');
    expect(html).not.toContain('action="/checkout"');
    expect(html).toContain("Request Supported");
  });

  it("serves the installer from the configured source", async () => {
    ctx.responses.set("https://raw.example/install.sh", () => new Response("#!/usr/bin/env bash\necho hi\n"));
    const res = await handle(new Request("https://cdeploy.test/install.sh"), ctx.deps);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("#!/usr/bin/env bash");
  });

  it("renders the landing page with every plan and a checkout form", async () => {
    const res = await handle(new Request("https://cdeploy.test/"), ctx.deps);
    const html = await res.text();
    for (const name of ["Free", "Supported", "Managed", "Enterprise", "$0", "$99", "$299"]) expect(html).toContain(name);
    expect(html).toContain('action="/checkout"');
    expect(html).toContain('action="/start"');
    expect(html).not.toContain("$990");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
  });
});
