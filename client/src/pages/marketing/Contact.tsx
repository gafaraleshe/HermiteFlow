import { useRef, useState } from "react";
import { Check } from "lucide-react";
import { CONTACT_EMAIL } from "@shared/contact";
import { Container, MButton } from "@/marketing/primitives";

const inputClass =
  "w-full rounded-[var(--radius-action)] border border-[var(--mkt-hairline-strong)] bg-[var(--mkt-canvas)] px-3.5 py-2.5 text-[16px] text-[var(--mkt-ink)] placeholder:text-[var(--mkt-ink-tertiary)] transition-colors focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)] aria-[invalid=true]:border-[var(--danger)]";
const labelClass =
  "mb-1.5 block text-[14px] font-medium text-[var(--mkt-ink-muted)]";

const TOPICS = [
  "Getting started",
  "Pricing and billing",
  "Something isn't working",
  "Connecting my booking site",
  "Something else",
];

type Status =
  | { kind: "idle" | "sending" | "sent" }
  | { kind: "error"; message: string; field?: string };

export default function Contact() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const form = useRef<HTMLFormElement>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status.kind === "sending") return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setStatus({ kind: "sending" });
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, site: "hermiteflow" }),
      });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        message?: string;
        field?: string;
      } | null;
      if (res.ok && body?.ok) return setStatus({ kind: "sent" });
      setStatus({
        kind: "error",
        message:
          body?.message ??
          `Your message wasn't sent. Please email ${CONTACT_EMAIL} instead.`,
        field: body?.field,
      });
      if (body?.field)
        form.current
          ?.querySelector<HTMLElement>(`[name="${body.field}"]`)
          ?.focus();
    } catch {
      setStatus({
        kind: "error",
        message: `We couldn't reach the server, so your message wasn't sent. Check your connection, or email ${CONTACT_EMAIL}.`,
      });
    }
  }

  const invalid = (name: string) =>
    status.kind === "error" && status.field === name
      ? { "aria-invalid": true, "aria-describedby": "contact-error" }
      : {};

  return (
    <section className="pt-16 pb-28 sm:pt-24">
      <Container className="grid gap-12 lg:grid-cols-[1fr_1.2fr] lg:gap-20">
        <div>
          <h1 className="mkt-display max-w-[12ch] text-[clamp(36px,6vw,60px)] text-[var(--mkt-ink)]">
            Ask us anything
          </h1>
          <p className="mt-5 max-w-[44ch] text-[17px] leading-relaxed text-[var(--mkt-ink-subtle)]">
            Your message goes straight to the person who builds HermiteFlow, and
            the reply comes to your inbox.
          </p>
          <p className="mt-10 text-[14px] text-[var(--mkt-ink-subtle)]">
            Prefer email?
          </p>
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="mt-1 inline-block text-[17px] text-[var(--mkt-ink)] underline decoration-[var(--accent)] underline-offset-4"
          >
            {CONTACT_EMAIL}
          </a>
        </div>

        <div className="mkt-panel rounded-[var(--radius-surface)] p-6 sm:p-9">
          {status.kind === "sent" ? (
            <div
              role="status"
              className="flex min-h-[420px] flex-col items-start justify-center"
            >
              <Check className="h-8 w-8 text-[var(--accent)]" />
              <h2 className="mkt-display mt-5 text-[28px] text-[var(--mkt-ink)]">
                Message sent
              </h2>
              <p className="mt-3 max-w-[40ch] text-[16px] text-[var(--mkt-ink-subtle)]">
                Thanks for writing. We&apos;ll reply to the email address you
                gave.
              </p>
              <MButton
                variant="secondary"
                className="mt-7"
                onClick={() => setStatus({ kind: "idle" })}
              >
                Send another
              </MButton>
            </div>
          ) : (
            <form ref={form} onSubmit={submit} className="space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label className={labelClass} htmlFor="name">
                    Your name
                  </label>
                  <input
                    id="name"
                    name="name"
                    required
                    maxLength={120}
                    autoComplete="name"
                    className={inputClass}
                    {...invalid("name")}
                  />
                </div>
                <div>
                  <label className={labelClass} htmlFor="email">
                    Email
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="email"
                    className={inputClass}
                    {...invalid("email")}
                  />
                </div>
              </div>
              <div>
                <label className={labelClass} htmlFor="topic">
                  What&apos;s it about?
                </label>
                <select id="topic" name="topic" className={inputClass}>
                  {TOPICS.map(t => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass} htmlFor="message">
                  Message
                </label>
                <textarea
                  id="message"
                  name="message"
                  required
                  minLength={10}
                  maxLength={5000}
                  rows={6}
                  className={`${inputClass} resize-y`}
                  {...invalid("message")}
                />
              </div>
              {/* Honeypot: off-screen, skipped by keyboards and screen readers. */}
              <div className="absolute -left-[9999px]" aria-hidden="true">
                <label htmlFor="website">Leave this empty</label>
                <input
                  id="website"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>
              {status.kind === "error" && (
                <p
                  id="contact-error"
                  role="alert"
                  className="border-l-2 border-[var(--danger)] pl-3 text-[14px] text-[var(--mkt-ink)]"
                >
                  {status.message}
                </p>
              )}
              <MButton
                size="lg"
                className="w-full"
                disabled={status.kind === "sending"}
              >
                {status.kind === "sending" ? "Sending…" : "Send message"}
              </MButton>
              <p className="text-[13px] text-[var(--mkt-ink-subtle)]">
                We use your details only to reply. See the{" "}
                <a href="/privacy" className="underline underline-offset-4">
                  privacy policy
                </a>
                .
              </p>
            </form>
          )}
        </div>
      </Container>
    </section>
  );
}
