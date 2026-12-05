# Centaur Deploy: business plan

Centaur Deploy sells Centaur ([paradigmxyz/centaur](https://github.com/paradigmxyz/centaur), MIT / Apache-2.0)
as a turnkey product. Each customer gets the agent in **their own Slack** and running on
**their own infrastructure** (or on single-tenant infra we run for them). Centaur is
already strong software. What it lacks is the packaging, setup and support a
company needs before it will buy.

> Licensing: you can resell, host and modify MIT/Apache-2.0 software. Keep the
> LICENSE file, credit upstream, and don't use the Centaur or Paradigm names in
> a way that suggests they endorse you. That's why the brand is Centaur Deploy, and why
> the site says it is not affiliated.

## The problem we sell against

Running upstream Centaur in production today takes:

- Kubernetes plus a 1,300-line Helm values file
- a 1Password service account (the default secret source)
- about 20 generated secrets, a firewall CA, Console encryption keys
- a Slack app with the right scopes, events and interactivity URL
- TLS, DNS, and knowing which `ghcr.io` images and tags to use

That is one to three days for a strong platform engineer, plus ongoing upgrades.
Centaur Deploy gets it down to **one checkout, one Slack click and one command**.

## Pricing model: decision and reasoning

**The installer and a license are free. We charge for support and for running it, at a flat price per workspace. Customers bring their own model keys. Managed hosting is passed through at cost.**

| Plan | Price | Who runs infra | Model tokens |
|---|---|---|---|
| Free | **$0** | Customer | Customer's own keys |
| Supported | **$99/mo** or $990/yr (14-day trial) | Customer | Customer's own keys |
| Managed | **$299/mo** + infra at cost (~$80–250) | Us, single-tenant | Customer's own keys |
| Enterprise | Custom annual | Customer VPC, with our help | Customer's own keys |
| Setup service | **$500** one-time | — | — |

### Where the numbers come from (Dec 2026 comparables)

| Product | Type | Price |
|---|---|---|
| Devin (Cognition) Teams | Hosted AI engineer in Slack | ~$80/mo flat (recently dropped per-seat fees) |
| Runbear | Hosted Slack AI agent | $99/mo Team, $399/mo Business |
| Lindy | Hosted agent platform | ~$50 per active member |
| Dify | OSS, self-hostable | Self-host free; cloud $59–159/workspace; enterprise quote |
| n8n | OSS, self-hostable | Self-host free; cloud ~$24–60/mo; self-hosted Business ~$800/mo |

Figures are from third-party trackers; check each vendor's own page before quoting them.

- Hosted Slack-agent products cost **$80–400 per team per month**. We resell free software and have no track record, so we should sit at the low end.
- Open-source peers **give self-hosting away** and charge for support, hosting and enterprise features. Giving the installer away is also the fastest route to adoption, and every free install reports in through activation and heartbeat, which gives us a lead list.
- An earlier draft priced Self-Hosted at $990/mo and Managed at $2,490/mo. Those numbers were guesses anchored on the cost of an engineer's time, and they were 2–10x the comparables. They were dropped.

### Options we rejected

| Model | Why not |
|---|---|
| **Per seat** | An agent in Slack gets more useful the more people use it. Seat pricing makes teams ration access, and "active user" is fuzzy when anyone in a channel can @mention it. |
| **Markup on tokens** | We'd carry the cost swings and have to route prompts through us, which breaks "your data stays in your cloud". |
| **Cost-plus hosting** | Compute is a commodity, so margin belongs in the platform fee. At-cost hosting is easy to sign off. |
| **Paid installer** | The software is MIT-licensed, so anyone can install it themselves. Charging at the door only lowers adoption. |

### Unit economics (targets, to revisit after 10 real installs)

| | Supported | Managed |
|---|---|---|
| ARR per customer | ~$1.2k | ~$3.6k + pass-through |
| Gross margin | ~85% | ~60% (ops time is the cost) |
| Support load ceiling | ~1 hr / month | ~3 hrs / month |

The volume target is free installs (seen through heartbeats). Conversion to Supported, Managed or Setup is the revenue lever. $250k ARR is about 60 Supported + 30 Managed + 50 Setup engagements a year + 1–2 Enterprise customers.

## What the buyer experiences

1. **Landing page** → free signup (email + company, no card), or a paid plan → **Stripe Checkout** (subscription, trial when the plan has one,
   company name and tax ID collected).
2. A Stripe webhook issues a **license key** (`CDP-XXXX-XXXX-XXXX-XXXX`) and redirects the buyer to their
   **onboarding page**. If the buyer arrives before the webhook does, the page fetches the session from Stripe itself.
3. **Step 1–2:** they type a hostname. We build a **Slack app manifest** with that host and open
   Slack's "create from manifest" link. Then they click Create and Install.
4. **Step 3 (Free / Supported):** they export the Slack token, signing secret and their own model key, then run
   `curl …/install.sh | bash -s -- --license … --domain … --k3s`. The installer:
   - activates the license (fails closed on an invalid or canceled key, fails open if our server is down)
   - optionally installs k3s, helm and cert-manager / Let's Encrypt
   - generates every secret and the iron-proxy CA, and keeps them across re-runs
   - writes Helm values using upstream GHCR images and the **`env` secret source (no 1Password)**
   - runs `helm upgrade --install`, checks `/readyz`, and prints the Slack request URL and Console login
   - installs a daily **content-free heartbeat** (license, domain, chart ref, ready flag) that can be turned off
5. **Step 3 (Managed):** they send a region and workspace through a form. Ops gets a Slack ping, and we
   send a one-time secret link. Secrets never go through the website form.

License enforcement is light on purpose. Free allows 2 domains (prod and staging), Supported 3. `past_due`
keeps working as a grace period. `canceled` blocks *new* activations but never stops a running
deployment. Paying for support and upgrades should feel like a fair deal, not a kill switch.

## Go-to-market

- **Who buys:** engineering leaders and platform teams at 20–500 person software companies
  that already use Slack and have a Claude or OpenAI budget. Crypto, fintech and infra teams care most about
  self-hosting, since prompts and code stay in their cloud.
- **Channels:** being "the easy way to run Centaur" (README badges, docs, a GitHub
  discussion answering "how do I deploy this?"), a Show HN post about deploying an agent in your
  Slack in 20 minutes, and writing about the credential-injection security model.
- **Expansion:** Free → Setup service → Supported → Managed → Enterprise. Later add-ons: extra workspaces,
  prebuilt tool packs (Linear, Datadog, Snowflake), SSO.
- **Weekly metrics:** trial starts, trial→install rate (heartbeat seen), install→paid,
  time to first PONG, logos churned.

## What's built (this branch)

| Path | What |
|---|---|
| `commercial/installer/install.sh` | One-command customer installer (k3s or existing cluster, TLS, secrets, Helm, heartbeat) |
| `commercial/site/` | Cloudflare Worker: landing page, pricing, Stripe Checkout, webhook → license, onboarding wizard, Slack manifest builder, license activate/heartbeat API, managed provisioning requests, `/install.sh` |
| `commercial/site/test/` | 23 tests covering the money paths: idempotent issuance, signature checks, domain limits, grace and cancel, XSS escaping |

## Still needed before taking money

1. Register a domain (placeholder `paddock.run`) and set `PUBLIC_URL`, `SALES_EMAIL` and `INSTALLER_SOURCE_URL`.
2. Stripe: create 4 Prices (Supported / Managed × monthly / annual), plus a webhook endpoint for
   `checkout.session.completed` and `customer.subscription.updated` / `.deleted`.
3. `wrangler d1 create centaur-deploy`, apply `schema.sql`, set secrets, `wrangler deploy`.
4. Run the installer end to end on a real 4 vCPU / 16 GB VM with a test Slack workspace,
   then pin `CDEPLOY_CHART_REF` / `CDEPLOY_IMAGE_TAG` to a tested upstream release, not `main`.
5. Terms of service, DPA template, and a support inbox.
