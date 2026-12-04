import type { License, LicenseStatus } from "./license";
import type { PlanId } from "./plans";

export interface ManagedRequest {
  licenseKey: string;
  region: string;
  slackWorkspace: string;
  contact: string;
  notes: string;
  createdAt: string;
}

export interface Store {
  getByKey(key: string): Promise<License | null>;
  getByCheckoutSession(id: string): Promise<License | null>;
  getBySubscription(id: string): Promise<License | null>;
  insert(l: License): Promise<void>;
  setStatus(key: string, status: LicenseStatus): Promise<void>;
  setDomains(key: string, domains: string[]): Promise<void>;
  heartbeat(key: string, at: string, ready: boolean | null): Promise<void>;
  addManagedRequest(r: ManagedRequest): Promise<void>;
}

type Row = {
  key: string;
  plan: string;
  status: string;
  email: string;
  company: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  checkout_session_id: string | null;
  domains: string;
  created_at: string;
  last_heartbeat_at: string | null;
  last_ready: number | null;
};

function fromRow(r: Row | null): License | null {
  if (!r) return null;
  return {
    key: r.key,
    plan: r.plan as PlanId,
    status: r.status as LicenseStatus,
    email: r.email,
    company: r.company,
    stripeCustomerId: r.stripe_customer_id,
    stripeSubscriptionId: r.stripe_subscription_id,
    checkoutSessionId: r.checkout_session_id,
    domains: JSON.parse(r.domains || "[]"),
    createdAt: r.created_at,
    lastHeartbeatAt: r.last_heartbeat_at,
    lastReady: r.last_ready === null ? null : r.last_ready === 1,
  };
}

export class D1Store implements Store {
  constructor(private db: D1Database) {}

  private one(sql: string, ...args: unknown[]) {
    return this.db.prepare(sql).bind(...args).first<Row>().then(fromRow);
  }
  getByKey(key: string) {
    return this.one("SELECT * FROM licenses WHERE key = ?", key);
  }
  getByCheckoutSession(id: string) {
    return this.one("SELECT * FROM licenses WHERE checkout_session_id = ?", id);
  }
  getBySubscription(id: string) {
    return this.one("SELECT * FROM licenses WHERE stripe_subscription_id = ?", id);
  }
  async insert(l: License) {
    await this.db
      .prepare(
        `INSERT INTO licenses (key, plan, status, email, company, stripe_customer_id, stripe_subscription_id,
           checkout_session_id, domains, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(checkout_session_id) DO NOTHING`,
      )
      .bind(l.key, l.plan, l.status, l.email, l.company, l.stripeCustomerId, l.stripeSubscriptionId,
        l.checkoutSessionId, JSON.stringify(l.domains), l.createdAt)
      .run();
  }
  async setStatus(key: string, status: LicenseStatus) {
    await this.db.prepare("UPDATE licenses SET status = ? WHERE key = ?").bind(status, key).run();
  }
  async setDomains(key: string, domains: string[]) {
    await this.db.prepare("UPDATE licenses SET domains = ? WHERE key = ?").bind(JSON.stringify(domains), key).run();
  }
  async heartbeat(key: string, at: string, ready: boolean | null) {
    await this.db
      .prepare("UPDATE licenses SET last_heartbeat_at = ?, last_ready = ? WHERE key = ?")
      .bind(at, ready === null ? null : ready ? 1 : 0, key)
      .run();
  }
  async addManagedRequest(r: ManagedRequest) {
    await this.db
      .prepare(
        "INSERT INTO managed_requests (license_key, region, slack_workspace, contact, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(r.licenseKey, r.region, r.slackWorkspace, r.contact, r.notes, r.createdAt)
      .run();
  }
}

export class MemoryStore implements Store {
  licenses = new Map<string, License>();
  managed: ManagedRequest[] = [];

  private find(pred: (l: License) => boolean) {
    for (const l of this.licenses.values()) if (pred(l)) return structuredClone(l);
    return null;
  }
  async getByKey(key: string) {
    return this.find((l) => l.key === key);
  }
  async getByCheckoutSession(id: string) {
    return this.find((l) => l.checkoutSessionId === id);
  }
  async getBySubscription(id: string) {
    return this.find((l) => l.stripeSubscriptionId === id);
  }
  async insert(l: License) {
    if (l.checkoutSessionId && (await this.getByCheckoutSession(l.checkoutSessionId))) return;
    this.licenses.set(l.key, structuredClone(l));
  }
  async setStatus(key: string, status: LicenseStatus) {
    const l = this.licenses.get(key);
    if (l) l.status = status;
  }
  async setDomains(key: string, domains: string[]) {
    const l = this.licenses.get(key);
    if (l) l.domains = [...domains];
  }
  async heartbeat(key: string, at: string, ready: boolean | null) {
    const l = this.licenses.get(key);
    if (l) {
      l.lastHeartbeatAt = at;
      l.lastReady = ready;
    }
  }
  async addManagedRequest(r: ManagedRequest) {
    this.managed.push(r);
  }
}
