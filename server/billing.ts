/**
 * HermiteFlow subscriptions through Polar.
 *
 * Needs POLAR_ACCESS_TOKEN, POLAR_WEBHOOK_SECRET, POLAR_PRODUCT_PRO_MONTHLY and
 * POLAR_PRODUCT_PRO_ANNUAL. Until all four are set, billing is off: nothing is
 * for sale and no plan limits apply, so nobody can hit a wall they can't pay to
 * get past.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import express, { Router } from "express";
import type { BillingInterval } from "../shared/plans";
import { applySubscription, type SubscriptionUpdate } from "./db";

const env = (k: string) => process.env[k]?.trim() || "";

export function billingEnabled(): boolean {
  return [
    "POLAR_ACCESS_TOKEN",
    "POLAR_WEBHOOK_SECRET",
    "POLAR_PRODUCT_PRO_MONTHLY",
    "POLAR_PRODUCT_PRO_ANNUAL",
  ].every(k => Boolean(env(k)));
}

const appUrl = () =>
  (env("APP_URL") || "https://flow.hermitelabs.com").replace(/\/+$/, "");
const polarBase = () =>
  env("POLAR_SERVER") === "sandbox"
    ? "https://sandbox-api.polar.sh"
    : "https://api.polar.sh";

async function polar<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${polarBase()}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env("POLAR_ACCESS_TOKEN")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    console.error(`[billing] Polar ${path} ${res.status}:`, await res.text());
    throw new Error("The payment provider didn't respond as expected.");
  }
  return (await res.json()) as T;
}

/** Start a checkout for an organization; returns the page to send them to. */
export async function createCheckout(p: {
  organizationId: string;
  email: string | null;
  interval: BillingInterval;
}): Promise<string> {
  const { url } = await polar<{ url: string }>("/v1/checkouts/", {
    products: [
      env(
        p.interval === "annual"
          ? "POLAR_PRODUCT_PRO_ANNUAL"
          : "POLAR_PRODUCT_PRO_MONTHLY"
      ),
    ],
    external_customer_id: p.organizationId,
    ...(p.email ? { customer_email: p.email } : {}),
    // Copied by Polar onto the subscription, so webhooks can find the org.
    metadata: { organization_id: p.organizationId },
    success_url: `${appUrl()}/settings/billing?upgraded=1`,
    return_url: `${appUrl()}/settings/billing`,
  });
  return url;
}

/** Polar's hosted page for invoices, card details and cancelling. */
export async function createPortal(organizationId: string): Promise<string> {
  const { customer_portal_url } = await polar<{ customer_portal_url: string }>(
    "/v1/customer-sessions/",
    {
      external_customer_id: organizationId,
      return_url: `${appUrl()}/settings/billing`,
    }
  );
  return customer_portal_url;
}

/**
 * Standard Webhooks signature check. Secrets made before 8 September 2026 use
 * the whole string as the key; later ones are base64 after "whsec_". Accept
 * either, as Polar's own SDK does.
 */
export function verifyWebhook(
  body: Buffer | string,
  headers: Record<string, string | string[] | undefined>,
  secret: string,
  now = Date.now()
): boolean {
  const id = headers["webhook-id"];
  const ts = headers["webhook-timestamp"];
  const sig = headers["webhook-signature"];
  if (
    typeof id !== "string" ||
    typeof ts !== "string" ||
    typeof sig !== "string"
  )
    return false;
  if (!secret || !(Math.abs(now / 1000 - Number(ts)) <= 300)) return false;

  const keys = [
    Buffer.from(secret, "utf8"),
    Buffer.from(secret.replace(/^(polar_)?whsec_/, ""), "base64"),
  ].filter(k => k.length > 0);
  const given = sig
    .split(" ")
    .filter(s => s.startsWith("v1,"))
    .map(s => Buffer.from(s.slice(3), "base64"));
  return keys.some(key => {
    const want = createHmac("sha256", key)
      .update(`${id}.${ts}.`)
      .update(body)
      .digest();
    return given.some(
      g => g.length === want.length && timingSafeEqual(g, want)
    );
  });
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** Read a Polar event; null when it isn't about a HermiteFlow subscription. */
export function toSubscriptionUpdate(event: any): SubscriptionUpdate | null {
  if (
    typeof event?.type !== "string" ||
    !event.type.startsWith("subscription.")
  )
    return null;
  const s = event.data;
  // Other products (such as HermiteCut) can share the Polar organization.
  const ours = [
    env("POLAR_PRODUCT_PRO_MONTHLY"),
    env("POLAR_PRODUCT_PRO_ANNUAL"),
  ];
  if (!s?.id || !ours.includes(s.product_id)) return null;
  const organizationId = s.metadata?.organization_id ?? s.customer?.external_id;
  if (typeof organizationId !== "string" || !UUID.test(organizationId))
    return null;

  const status =
    (
      {
        active: "active",
        trialing: "trialing",
        past_due: "past_due",
        incomplete: "incomplete",
      } as const
    )[s.status as string] ?? "canceled";
  return {
    organizationId,
    polarSubscriptionId: s.id,
    polarCustomerId: s.customer_id ?? null,
    status,
    currentPeriodEnd: s.current_period_end
      ? new Date(s.current_period_end)
      : null,
    cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
    // Deliveries can arrive out of order; the newest state wins.
    changedAt: new Date(s.modified_at ?? s.created_at ?? Date.now()),
  };
}

/** Mount BEFORE express.json(): the signature covers the raw bytes. */
export function createBillingWebhook(): Router {
  const router = Router();
  router.post(
    "/",
    express.raw({ type: () => true, limit: "1mb" }),
    async (req, res) => {
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!verifyWebhook(body, req.headers, env("POLAR_WEBHOOK_SECRET")))
        return void res.status(403).json({ error: "invalid signature" });
      let update: SubscriptionUpdate | null;
      try {
        update = toSubscriptionUpdate(JSON.parse(body.toString("utf8")));
      } catch {
        return void res.status(400).json({ error: "invalid payload" });
      }
      try {
        if (update) await applySubscription(update);
        res.status(202).json({ received: true });
      } catch (err) {
        // A non-2xx makes Polar retry, so a database blip doesn't lose an upgrade.
        console.error("[billing] webhook failed:", err);
        res.status(500).json({ error: "retry" });
      }
    }
  );
  return router;
}
