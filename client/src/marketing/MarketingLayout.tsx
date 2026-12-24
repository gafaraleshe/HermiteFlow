import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { getLoginUrl, getSignupUrl } from "@/const";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Container, MButton } from "./primitives";
import { HermiteMark } from "@/brand/HermiteMark";
import { CONTACT_EMAIL } from "@shared/contact";
import type { ReactNode } from "react";

const toggleMkt =
  "text-[var(--mkt-ink-subtle)] hover:text-[var(--mkt-ink)] hover:bg-[var(--mkt-surface-3)]";

const navLinks = [
  { label: "Features", href: "/features" },
  { label: "Pricing", href: "/pricing" },
  { label: "Docs", href: "/docs" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
];

const footerColumns: {
  title: string;
  links: { label: string; href: string }[];
}[] = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "/features" },
      { label: "Pricing", href: "/pricing" },
      { label: "Docs", href: "/docs" },
      { label: "API", href: "/docs#api" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Contact", href: "/contact" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Sign in", href: "/login" },
      { label: "Create account", href: "/signup" },
      { label: "Dashboard", href: "/dashboard" },
    ],
  },
  {
    title: "Family",
    links: [
      { label: "Hermite Labs", href: "https://hermitelabs.com" },
      { label: "HermiteCut", href: "https://cut.hermitelabs.com" },
      { label: "Gaffy Studios", href: "https://gaffystudios.com" },
    ],
  },
];

function Wordmark() {
  return (
    <Link
      href="/"
      className="flex items-center gap-[11px] text-[19px] font-semibold tracking-[-0.035em] text-[var(--mkt-ink)]"
    >
      {/* Accent lands on the right crossbar segment only — never the whole mark. */}
      <HermiteMark size={22} product="flow" title="HermiteFlow" />
      <span>
        Hermite<span className="text-[var(--accent)]">Flow</span>
      </span>
    </Link>
  );
}

function TopNav() {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [location] = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location]);

  return (
    <header
      className={cn(
        "sticky top-0 z-50 border-b transition-colors duration-200",
        scrolled
          ? "border-[var(--mkt-hairline-soft)] bg-[var(--mkt-canvas)]/80 backdrop-blur-xl"
          : "border-transparent bg-transparent"
      )}
    >
      <Container className="flex h-14 items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Wordmark />
          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map(link => {
              const active = location === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-[14px] transition-colors",
                    active
                      ? "text-[var(--mkt-ink)]"
                      : "text-[var(--mkt-ink-subtle)] hover:text-[var(--mkt-ink)]"
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden items-center gap-2 md:flex">
          <ThemeToggle className={toggleMkt} />
          <MButton variant="ghost" size="sm" href={getLoginUrl()}>
            Sign in
          </MButton>
          {/* Paper, not accent: the hero CTA is the single accent on the page.
              Two accent buttons would blow the ~5% budget. */}
          <MButton variant="inverse" size="sm" href={getSignupUrl()}>
            Get started
          </MButton>
        </div>

        <div className="flex items-center gap-1 md:hidden">
          <ThemeToggle className={toggleMkt} />
          <button
            className="flex h-9 w-9 items-center justify-center rounded-md text-[var(--mkt-ink-muted)] hover:bg-[var(--mkt-surface-3)]"
            onClick={() => setMobileOpen(v => !v)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? (
              <X className="h-5 w-5" />
            ) : (
              <Menu className="h-5 w-5" />
            )}
          </button>
        </div>
      </Container>

      {mobileOpen ? (
        <div className="border-t border-[var(--mkt-hairline-soft)] bg-[var(--mkt-canvas)] md:hidden">
          <Container className="flex flex-col gap-1 py-4">
            {navLinks.map(link => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-md px-3 py-2.5 text-[15px] text-[var(--mkt-ink-muted)] hover:bg-[var(--mkt-surface-3)]"
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-2 flex flex-col gap-2">
              <MButton variant="secondary" size="md" href={getLoginUrl()}>
                Sign in
              </MButton>
              <MButton variant="primary" size="md" href={getSignupUrl()}>
                Get started
              </MButton>
            </div>
          </Container>
        </div>
      ) : null}
    </header>
  );
}

function Footer() {
  return (
    <footer className="border-t border-[var(--mkt-hairline-soft)] bg-[var(--mkt-canvas)] pt-16 pb-10">
      <Container>
        <div className="grid grid-cols-2 gap-10 md:grid-cols-6">
          <div className="col-span-2">
            <Wordmark />
            <p className="mt-4 max-w-[34ch] text-[14px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              Invoicing for photographers, filmmakers and studios. Made by
              Hermite Labs.
            </p>
          </div>
          {footerColumns.map(col => (
            <div key={col.title}>
              <div className="mb-3 text-[13px] font-medium text-[var(--mkt-ink-muted)]">
                {col.title}
              </div>
              <ul className="space-y-2.5">
                {col.links.map((link, i) => {
                  const external = link.href.startsWith("http");
                  const cls =
                    "text-[13px] text-[var(--mkt-ink-subtle)] transition-colors hover:text-[var(--mkt-ink)]";
                  return (
                    <li key={`${link.label}-${i}`}>
                      {external ? (
                        <a href={link.href} className={cls}>
                          {link.label}
                        </a>
                      ) : (
                        <Link href={link.href} className={cls}>
                          {link.label}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-[var(--mkt-hairline-soft)] pt-6 sm:flex-row">
          <span className="text-[12px] text-[var(--mkt-ink-subtle)]">
            © {new Date().getFullYear()} Hermite Labs
          </span>
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="text-[12px] text-[var(--mkt-ink-subtle)] hover:text-[var(--mkt-ink)]"
          >
            {CONTACT_EMAIL}
          </a>
        </div>
      </Container>
    </footer>
  );
}

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    // HermiteFlow surfaces carry the product accent. Setting `data-product` is
    // the entire theming mechanism — it flips `--accent` in brand/tokens.css.
    <div className="mkt min-h-screen" data-product="flow">
      <TopNav />
      <main>{children}</main>
      <Footer />
    </div>
  );
}
