// Minimal Stripe client over fetch: no SDK, so it runs unchanged on Workers.

export interface CheckoutParams {
  priceId: string;
  plan: string;
  trialDays: number;
  successUrl: string;
  cancelUrl: string;
  email?: string;
}

export function checkoutForm(p: CheckoutParams): URLSearchParams {
  const f = new URLSearchParams();
  f.set("mode", "subscription");
  f.set("line_items[0][price]", p.priceId);
  f.set("line_items[0][quantity]", "1");
  f.set("success_url", p.successUrl);
  f.set("cancel_url", p.cancelUrl);
  f.set("allow_promotion_codes", "true");
  f.set("billing_address_collection", "required");
  f.set("tax_id_collection[enabled]", "true");
  f.set("custom_fields[0][key]", "company");
  f.set("custom_fields[0][label][type]", "custom");
  f.set("custom_fields[0][label][custom]", "Company name");
  f.set("custom_fields[0][type]", "text");
  f.set("metadata[plan]", p.plan);
  f.set("subscription_data[metadata][plan]", p.plan);
  if (p.trialDays > 0) f.set("subscription_data[trial_period_days]", String(p.trialDays));
  if (p.email) f.set("customer_email", p.email);
  return f;
}

export async function createCheckoutSession(secretKey: string, p: CheckoutParams, fetcher: typeof fetch = fetch) {
  const res = await fetcher("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { authorization: `Bearer ${secretKey}`, "content-type": "application/x-www-form-urlencoded" },
    body: checkoutForm(p),
  });
  const body = (await res.json()) as { url?: string; id?: string; error?: { message: string } };
  if (!res.ok || !body.url) throw new Error(body.error?.message ?? `stripe ${res.status}`);
  return { id: body.id!, url: body.url };
}

/**
 * Verify a Stripe-Signature header (v1 scheme, HMAC-SHA256 over
 * "<timestamp>.<payload>") with a timestamp tolerance against replays.
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(",").map((kv) => kv.trim().split("=", 2) as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || sigs.length === 0) return false;
  const ts = Number(t);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > toleranceSeconds) return false;
  const expected = await hmacHex(secret, `${t}.${payload}`);
  return sigs.some((s) => timingSafeEqual(s, expected));
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type StripeEvent = {
  id: string;
  type: string;
  data: { object: Record<string, any> };
};
