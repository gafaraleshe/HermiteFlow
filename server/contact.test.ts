import http from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./_core/app";
import { originAllowed } from "./contact";

const realFetch = globalThis.fetch;
const ENV = { ...process.env };
let server: http.Server;
let url: string;
let sent: any[];
let resendStatus: number;

beforeEach(async () => {
  sent = [];
  resendStatus = 200;
  process.env.RESEND_API_KEY = "test";
  delete process.env.CONTACT_TO_EMAIL;
  vi.stubGlobal("fetch", async (input: any, init: any) => {
    if (!String(input).startsWith("https://api.resend.com"))
      return realFetch(input, init);
    sent.push(JSON.parse(init.body));
    return new Response("{}", { status: resendStatus });
  });
  server = http.createServer(createApp());
  await new Promise<void>(r => server.listen(0, r));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/contact`;
});
afterEach(() => {
  server.close();
  vi.unstubAllGlobals();
  process.env = { ...ENV };
});

const good = {
  name: "Ada <b>",
  email: "ada@example.com",
  message: "Hello, I'd like to ask about Pro.",
  site: "gaffystudios",
};
const post = (body: unknown, headers = {}) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("contact form", () => {
  it("delivers the message with reply-to set to the sender, escaped", async () => {
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ["contact@shotbygafar.com"],
      reply_to: "ada@example.com",
    });
    expect(sent[0].subject).toContain("Gaffy Studios");
    expect(sent[0].html).toContain("Ada &lt;b&gt;");
    expect(sent[0].html).not.toContain("Ada <b>");
  });

  it("names the field that is wrong", async () => {
    const res = await post({ ...good, email: "nope" });
    expect(res.status).toBe(400);
    expect((await res.json()).field).toBe("email");
    expect(sent).toHaveLength(0);
  });

  it("never reports success when delivery failed", async () => {
    resendStatus = 500;
    const res = await post(good);
    expect(res.status).toBe(503);
    expect((await res.json()).message).toContain("contact@shotbygafar.com");
  });

  it("swallows honeypot submissions", async () => {
    expect((await post({ ...good, website: "spam" })).status).toBe(200);
    expect(sent).toHaveLength(0);
  });

  it("rate-limits a repeat sender", async () => {
    for (let i = 0; i < 5; i++) expect((await post(good)).status).toBe(200);
    expect((await post(good)).status).toBe(429);
    expect(sent).toHaveLength(5);
  });

  it("allows our own sites cross-origin and nobody else", async () => {
    const preflight = (origin: string) =>
      fetch(url, { method: "OPTIONS", headers: { Origin: origin } });
    const ok = await preflight("https://gaffystudios.com");
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-origin")).toBe(
      "https://gaffystudios.com"
    );
    const bad = await preflight("https://evil.example");
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
    expect(originAllowed("https://hermitelabs.com.evil.example")).toBe(false);
  });
});
