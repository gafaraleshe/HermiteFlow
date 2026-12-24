import { getSignupUrl } from "@/const";
import { Container, MButton } from "@/marketing/primitives";

const rules = [
  {
    title: "Only claim what works",
    body: "If a feature isn't finished, this site doesn't sell it. The invoice on the home page is the real one, not a picture.",
  },
  {
    title: "Your money goes to you",
    body: "Clients pay you directly using the details on your invoice. HermiteFlow never holds the payment or takes a percentage.",
  },
  {
    title: "Nothing locked in",
    body: "Every invoice downloads as a PDF, and everything in your workspace can be read through the API.",
  },
];

export default function About() {
  return (
    <>
      <section className="pt-16 pb-20 sm:pt-24">
        <Container>
          <h1 className="mkt-display max-w-[18ch] text-[clamp(36px,6vw,60px)] text-[var(--mkt-ink)]">
            Made by a studio that has to send invoices too
          </h1>
          <div className="mt-8 grid max-w-[900px] gap-6 text-[17px] leading-relaxed text-[var(--mkt-ink-subtle)] md:grid-cols-2">
            <p>
              HermiteFlow began behind SHOTBYGAFAR, a photography and film
              business. Enquiries came in through the website, then got retyped
              into a spreadsheet, a document and an email.
            </p>
            <p>
              So the booking became the invoice. HermiteFlow is that system,
              opened up for other photographers, filmmakers and small studios.
              It is made by Gafar Aleshe at Hermite Labs.
            </p>
          </div>
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20">
        <Container className="grid gap-10 md:grid-cols-3">
          {rules.map(r => (
            <div key={r.title}>
              <h2 className="text-[19px] font-medium text-[var(--mkt-ink)]">
                {r.title}
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[var(--mkt-ink-subtle)]">
                {r.body}
              </p>
            </div>
          ))}
        </Container>
      </section>

      <section className="border-t border-[var(--mkt-hairline)] py-20 pb-28">
        <Container className="flex flex-col items-start gap-7 md:flex-row md:items-center md:justify-between">
          <h2 className="mkt-display max-w-[20ch] text-[clamp(26px,4vw,40px)] text-[var(--mkt-ink)]">
            Send your next invoice from here
          </h2>
          <div className="flex flex-wrap gap-3">
            <MButton size="lg" href={getSignupUrl()}>
              Create free account
            </MButton>
            <MButton variant="secondary" size="lg" href="/contact">
              Ask a question
            </MButton>
          </div>
        </Container>
      </section>
    </>
  );
}
