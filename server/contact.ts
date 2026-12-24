/**
 * POST /api/contact — the contact form behind HermiteFlow, Hermite Labs,
 * HermiteCut and Gaffy Studios. Emails the message to CONTACT_TO_EMAIL with
 * Reply-To set to the sender, and only reports success once it is accepted.
 */
import { Router, type Request, type RequestHandler } from "express";
import { CONTACT_EMAIL, contactSchema } from "../shared/contact";
import { escapeHtml, sendMail } from "./mailer";
import { createThrottle } from "./throttle";

const SITE_NAMES = {
  hermiteflow: "HermiteFlow",
  hermitelabs: "Hermite Labs",
  hermitecut: "HermiteCut",
  gaffystudios: "Gaffy Studios",
} as const;

const ALLOWED_ORIGINS = new Set([
  "https://hermitelabs.com",
  "https://www.hermitelabs.com",
  "https://cut.hermitelabs.com",
  "https://flow.hermitelabs.com",
  "https://gaffystudios.com",
  "https://www.gaffystudios.com",
]);

export function originAllowed(origin: string): boolean {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  return (
    process.env.NODE_ENV !== "production" &&
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  );
}

function clientIp(req: Request): string {
  // Vercel overwrites x-real-ip, so callers can't spoof it there.
  const real = req.headers["x-real-ip"];
  return (typeof real === "string" && real) || req.socket.remoteAddress || "?";
}

const cors: RequestHandler = (req, res, next) => {
  const origin = req.headers.origin;
  res.vary("Origin");
  if (origin && originAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  next();
};

export function createContactRouter(): Router {
  const router = Router();
  const throttled = createThrottle({ max: 5, windowMs: 10 * 60_000 });
  router.use(cors);
  router.options("/", (_req, res) => void res.sendStatus(204));

  router.post("/", async (req, res) => {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return void res.status(400).json({
        ok: false,
        error: "invalid",
        field: issue?.path.join("."),
        message: issue?.message ?? "Please check the form and try again.",
      });
    }
    const m = parsed.data;

    // A bot filled in the hidden field. Look successful; deliver nothing.
    if (m.website) return void res.json({ ok: true });

    if (throttled(clientIp(req))) {
      return void res.status(429).json({
        ok: false,
        error: "rate-limited",
        message: `You've sent a few messages already. Please wait ten minutes, or email ${CONTACT_EMAIL}.`,
      });
    }

    const site = SITE_NAMES[m.site];
    const rows: [string, string][] = [
      ["Name", m.name],
      ["Email", m.email],
      ...(m.company ? [["Company", m.company] as [string, string]] : []),
      ["About", m.topic],
      ["Site", site],
    ];
    try {
      await sendMail({
        to: process.env.CONTACT_TO_EMAIL || CONTACT_EMAIL,
        fromName: `${site} contact form`,
        replyTo: m.email,
        subject: `[${site}] ${m.topic} — ${m.name}`,
        text: `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${m.message}`,
        html: `<table>${rows
          .map(
            ([k, v]) =>
              `<tr><td style="padding:2px 16px 2px 0;color:#666">${k}</td><td>${escapeHtml(v)}</td></tr>`
          )
          .join(
            ""
          )}</table><p style="white-space:pre-wrap">${escapeHtml(m.message)}</p>`,
      });
      res.json({ ok: true });
    } catch (err) {
      console.error("[contact] delivery failed:", err);
      res.status(503).json({
        ok: false,
        error: "unavailable",
        message: `Your message wasn't sent: our mail service is having trouble. Please email ${CONTACT_EMAIL} instead.`,
      });
    }
  });
  return router;
}
