/**
 * The one place that talks to Resend. Throws when mail cannot be delivered:
 * callers must never tell someone a message was sent when it was not.
 */
export type Mail = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string | null;
  /** Display name, e.g. "Jane's Studio via HermiteFlow". */
  fromName?: string;
  attachments?: { filename: string; content: Buffer }[];
};

export class MailNotConfiguredError extends Error {
  constructor() {
    super("Email isn't set up on this server (RESEND_API_KEY is missing).");
    this.name = "MailNotConfiguredError";
  }
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strip anything that could break out of a header or display name. */
export function headerSafe(value: string): string {
  return value
    .replace(/[\r\n"<>\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "HermiteFlow <billing@x.com>" → "billing@x.com" */
function bareAddress(from: string): string {
  return from.match(/<([^>]+)>/)?.[1] ?? from.trim();
}

export async function sendMail(mail: Mail): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    if (process.env.NODE_ENV === "production")
      throw new MailNotConfiguredError();
    console.warn(
      `[mail] RESEND_API_KEY not set — not sending "${mail.subject}"`
    );
    return;
  }

  const configured =
    process.env.RESEND_FROM_EMAIL || "HermiteFlow <onboarding@resend.dev>";
  const from = mail.fromName
    ? `"${headerSafe(mail.fromName)}" <${bareAddress(configured)}>`
    : configured;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [mail.to],
      subject: headerSafe(mail.subject),
      html: mail.html,
      ...(mail.text ? { text: mail.text } : {}),
      ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
      ...(mail.attachments?.length
        ? {
            attachments: mail.attachments.map(a => ({
              filename: a.filename,
              content: a.content.toString("base64"),
            })),
          }
        : {}),
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Resend API error (${response.status}): ${body}`);
  }
}
