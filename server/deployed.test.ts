import { afterEach, expect, it, vi } from "vitest";

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
});

it("treats a deployed build as production even if NODE_ENV says otherwise", async () => {
  process.env.NODE_ENV = "development";
  process.env.DEV_AUTH = "1";
  vi.resetModules();
  await import("./vercel");
  const { DEV_AUTH_ENABLED } = await import("./auth/devAuth");
  expect(DEV_AUTH_ENABLED).toBe(false);
});
