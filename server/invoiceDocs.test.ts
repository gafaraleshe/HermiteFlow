import { afterEach, describe, expect, it, vi } from "vitest";
import { buildInvoiceEmail } from "./emailService";
import { sendMail } from "./mailer";
import {
  formatMoney,
  invoiceFilename,
  printable,
  renderInvoicePdf,
  type InvoiceForPdf,
} from "./pdfGenerator";
import { scopeFor } from "./rest";

const invoice: InvoiceForPdf = {
  number: "INV-2026-001",
  status: "sent",
  currency: "GBP",
  issueDate: "2026-12-01",
  dueDate: "2026-12-31",
  subtotal: "100.00",
  taxRate: "20.00",
  taxAmount: "20.00",
  total: "120.00",
  clientName: "Ada",
  lineItems: [
    { description: "Work", quantity: "1.00", unitPrice: "100", amount: "100" },
  ],
};

describe("invoice PDF", () => {
  it("is a real PDF", async () => {
    const pdf = await renderInvoicePdf(invoice, { name: "Studio" });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.subarray(-6).toString()).toContain("%%EOF");
  });
  it("runs onto more pages rather than off the page", async () => {
    const many = Array.from({ length: 80 }, () => invoice.lineItems[0]);
    const pdf = await renderInvoicePdf(
      { ...invoice, lineItems: many },
      { name: "S" }
    );
    const pages = pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(2);
    expect(pages.length).toBeLessThan(8);
  });
  it("prints accents, simplifies what the font lacks", () => {
    expect(printable("Zoë — £5 €")).toBe("Zoë — £5 €");
    expect(printable("Ọlá")).toBe("Olá");
    expect(printable("日")).toBe("?");
  });
  it("formats money in its own currency and makes safe filenames", () => {
    expect(formatMoney("1234.5", "EUR")).toBe("€1,234.50");
    expect(invoiceFilename('IN/V "1"')).toBe("IN-V-1-.pdf");
  });
});

describe("invoice email", () => {
  const base = {
    to: "a@b.c",
    invoiceNumber: "INV-1",
    clientName: "<script>",
    total: "120",
    currency: "GBP",
    dueDate: "2026-12-31",
    sellerName: "Studio",
    paymentDetails: "Sort 00-00-00",
    pdf: { filename: "a.pdf", content: Buffer.from("x") },
  };
  it("escapes names and says how to pay", () => {
    const { html } = buildInvoiceEmail(base);
    expect(html).not.toContain("<script>");
    expect(html).toContain("Sort 00-00-00");
  });
  it("doesn't ask for money on a paid invoice", () => {
    const mail = buildInvoiceEmail({ ...base, paid: true });
    expect(mail.html).not.toContain("Sort 00-00-00");
    expect(mail.html).not.toContain("Amount due");
  });
  it("words reminders as reminders", () => {
    expect(buildInvoiceEmail({ ...base, reminder: true }).subject).toMatch(
      /^Reminder/
    );
  });
});

describe("sendMail", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    vi.unstubAllGlobals();
  });
  it("fails in production when email isn't configured", async () => {
    delete process.env.RESEND_API_KEY;
    process.env.NODE_ENV = "production";
    await expect(
      sendMail({ to: "a@b.c", subject: "x", html: "x" })
    ).rejects.toThrow(/isn't set up/);
  });
  it("keeps the verified address but not header injection", async () => {
    process.env.RESEND_API_KEY = "k";
    process.env.RESEND_FROM_EMAIL = "HermiteFlow <billing@example.com>";
    const f = vi.fn(
      async (_u: string, _i: { body: string }) => new Response("{}")
    );
    vi.stubGlobal("fetch", f);
    await sendMail({
      to: "a@b.c",
      subject: "hi\r\nBcc: x",
      html: "x",
      fromName: 'Eve" <eve@evil.example>\n',
    });
    const body = JSON.parse(f.mock.calls[0][1].body);
    expect(body.from).toBe('"Eve eve@evil.example" <billing@example.com>');
    expect(body.subject).toBe("hi Bcc: x");
  });
});

describe("API key scopes", () => {
  it("maps routes to the scope they need", () => {
    expect(scopeFor("GET", "/clients")).toBe("clients:read");
    expect(scopeFor("DELETE", "/invoices/1")).toBe("invoices:write");
    expect(scopeFor("POST", "/invoices/1/pdf")).toBe("invoices:read");
    expect(scopeFor("POST", "/bookings/1/convert")).toBe("bookings:write");
    expect(scopeFor("GET", "/me")).toBeNull();
  });
});
