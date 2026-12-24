import { createHmac } from "node:crypto";
import http from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apply = vi.fn(async (_u: unknown) => {});
vi.mock("./db", async () => ({
  ...(await vi.importActual<typeof import("./db")>("./db")),
  applySubscription: (u: unknown) => apply(u),
}));

import { createApp } from "./_core/app";
import { billingEnabled, toSubscriptionUpdate, verifyWebhook } from "./billing";
import { shouldApplySubscription } from "./db";
import { limitsFor } from "../shared/plans";

const ORG = "22222222-2222-4222-8222-222222222222";
const ENV = { ...process.env };
const SECRET = "polar_whs_legacysecret";

beforeEach(() => {
  apply.mockClear();
  Object.assign(process.env, {
    POLAR_ACCESS_TOKEN: "t",
    POLAR_WEBHOOK_SECRET: SECRET,
    POLAR_PRODUCT_PRO_MONTHLY: "prod_m",
    POLAR_PRODUCT_PRO_ANNUAL: "prod_a",
  });
});
afterEach(() => {
  process.env = { ...ENV };
});

const event = (data = {}, type = "subscription.updated") => ({
  type,
  data: {
    id: "sub_1",
    status: "active",
    product_id: "prod_m",
    customer_id: "cus_1",
    metadata: { organization_id: ORG },
    current_period_end: "2027-01-24T00:00:00Z",
    cancel_at_period_end: false,
    modified_at: "2026-12-24T00:00:00Z",
    ...data,
  },
});

function signed(body: string, key: Buffer | string = SECRET, ts = Date.now()) {
  const t = String(Math.floor(ts / 1000));
  const mac = createHmac("sha256", key)
    .update(`msg_1.${t}.${body}`)
    .digest("base64");
  return {
    "webhook-id": "msg_1",
    "webhook-timestamp": t,
    "webhook-signature": `v1,${mac}`,
  };
}

describe("webhook signatures", () => {
  it("accepts a key used as raw text, and one encoded after whsec_", () => {
    expect(verifyWebhook("{}", signed("{}"), SECRET)).toBe(true);
    const raw = Buffer.from("0123456789abcdef0123456789abcdef");
    expect(
      verifyWebhook("{}", signed("{}", raw), `whsec_${raw.toString("base64")}`)
    ).toBe(true);
  });
  it("rejects a changed body, a wrong key, an old message and no secret", () => {
    expect(verifyWebhook("{ }", signed("{}"), SECRET)).toBe(false);
    expect(verifyWebhook("{}", signed("{}", "other"), SECRET)).toBe(false);
    expect(
      verifyWebhook("{}", signed("{}", SECRET, Date.now() - 600_000), SECRET)
    ).toBe(false);
    expect(verifyWebhook("{}", signed("{}", " "), "")).toBe(false);
    expect(verifyWebhook("{}", {}, SECRET)).toBe(false);
  });
});

describe("POST /api/webhooks/polar", () => {
  async function send(body: string, headers: Record<string, string>) {
    const server = http.createServer(createApp());
    await new Promise<void>(r => server.listen(0, r));
    const { port } = server.address() as { port: number };
    try {
      return await fetch(`http://127.0.0.1:${port}/api/webhooks/polar`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body,
      });
    } finally {
      server.close();
    }
  }
  const body = JSON.stringify(event());

  it("applies a genuine subscription event", async () => {
    expect((await send(body, signed(body))).status).toBe(202);
    expect(apply).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG, status: "active" })
    );
  });
  it("refuses a forged one", async () => {
    expect((await send(body, signed(body, "guess"))).status).toBe(403);
    expect(apply).not.toHaveBeenCalled();
  });
  it("asks Polar to retry when the database is down", async () => {
    apply.mockRejectedValueOnce(new Error("down"));
    expect((await send(body, signed(body))).status).toBe(500);
  });
});

describe("subscription events", () => {
  it("ignores other products, other events and bad organizations", () => {
    expect(
      toSubscriptionUpdate(event({ product_id: "hermitecut" }))
    ).toBeNull();
    expect(toSubscriptionUpdate(event({}, "order.paid"))).toBeNull();
    expect(
      toSubscriptionUpdate(event({ metadata: { organization_id: "x" } }))
    ).toBeNull();
  });
  it("treats unpaid as ended", () => {
    expect(toSubscriptionUpdate(event({ status: "unpaid" }))?.status).toBe(
      "canceled"
    );
  });

  const at = (d: string, over = {}) =>
    toSubscriptionUpdate(event({ modified_at: d, ...over }))!;
  const stored = {
    polarSubscriptionId: "sub_1",
    status: "active",
    updatedAt: new Date("2026-12-24T00:00:00Z"),
  };
  it("keeps the newest state when deliveries arrive out of order", () => {
    expect(shouldApplySubscription(stored, at("2026-12-23T00:00:00Z"))).toBe(
      false
    );
    expect(shouldApplySubscription(stored, at("2026-12-25T00:00:00Z"))).toBe(
      true
    );
  });
  it("an old subscription ending doesn't switch off the current one", () => {
    const ended = at("2026-12-25T00:00:00Z", {
      id: "sub_0",
      status: "canceled",
    });
    expect(shouldApplySubscription(stored, ended)).toBe(false);
  });
  it("re-subscribing after cancelling works", () => {
    const again = at("2026-12-25T00:00:00Z", { id: "sub_2" });
    expect(
      shouldApplySubscription({ ...stored, status: "canceled" }, again)
    ).toBe(true);
  });
});

describe("plans", () => {
  it("is off until every setting is present", () => {
    expect(billingEnabled()).toBe(true);
    delete process.env.POLAR_WEBHOOK_SECRET;
    expect(billingEnabled()).toBe(false);
  });
  it("limits only the free plan", () => {
    expect(limitsFor("starter")).toEqual({ clients: 5, invoicesPerMonth: 20 });
    expect(limitsFor("pro").clients).toBeNull();
    expect(limitsFor("business").invoicesPerMonth).toBeNull();
  });
});
