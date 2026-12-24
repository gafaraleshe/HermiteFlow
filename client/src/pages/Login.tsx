import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { SignIn, SignUp, useAuth } from "@clerk/clerk-react";
import { Check } from "lucide-react";
import { HermiteMark } from "@/brand/HermiteMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { devAuthEnabled } from "@/lib/auth";
import { DevSignIn } from "@/_core/DevSignIn";
import { FREE_CLIENT_LIMIT, FREE_INVOICES_PER_MONTH } from "@shared/plans";

type Mode = "signin" | "signup";

const COPY = {
  signin: {
    title: "Welcome back",
    subtitle: "Sign in to your workspace.",
  },
  signup: {
    title: "Create your account",
    subtitle: "Free to start. No card needed.",
  },
};

const POINTS = [
  "VAT, totals and invoice numbers worked out for you",
  "Invoices emailed with a PDF and your payment details",
  "Enquiries from your booking site turned into invoices",
];

export function LoginShell({
  mode,
  children,
}: {
  mode: Mode;
  children: React.ReactNode;
}) {
  return (
    <div
      className="mkt grid min-h-screen lg:grid-cols-[1fr_1.1fr]"
      data-product="flow"
    >
      <main className="flex min-w-0 flex-col px-5 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-[11px] text-[19px] font-semibold tracking-[-0.035em] text-[var(--mkt-ink)]"
          >
            <HermiteMark size={22} product="flow" title="HermiteFlow" />
            <span>
              Hermite<span className="text-[var(--accent)]">Flow</span>
            </span>
          </Link>
          <ThemeToggle className="text-[var(--mkt-ink-subtle)] hover:bg-[var(--mkt-surface-3)] hover:text-[var(--mkt-ink)]" />
        </div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col justify-center py-10">
          <h1 className="mkt-display text-[32px] text-[var(--mkt-ink)]">
            {COPY[mode].title}
          </h1>
          <p className="mt-2 text-[15px] text-[var(--mkt-ink-subtle)]">
            {COPY[mode].subtitle}
          </p>
          <div className="mt-8 min-w-0">{children}</div>
        </div>
        <p className="text-[13px] text-[var(--mkt-ink-subtle)]">
          Trouble signing in?{" "}
          <Link
            href="/contact"
            className="text-[var(--mkt-ink)] underline underline-offset-4"
          >
            Contact us
          </Link>
        </p>
      </main>
      <aside className="hidden flex-col justify-center border-l border-[var(--mkt-hairline)] bg-[var(--mkt-surface-1)] px-16 lg:flex">
        <h2 className="mkt-display max-w-[16ch] text-[40px] text-[var(--mkt-ink)]">
          Turn the booking into a paid invoice.
        </h2>
        <ul className="mt-8 space-y-4">
          {POINTS.map(point => (
            <li
              key={point}
              className="flex gap-3 text-[15px] text-[var(--mkt-ink-muted)]"
            >
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
              {point}
            </li>
          ))}
        </ul>
        <p className="mt-10 border-t border-[var(--mkt-hairline)] pt-6 text-[13px] text-[var(--mkt-ink-subtle)]">
          Free for up to {FREE_CLIENT_LIMIT} clients and{" "}
          {FREE_INVOICES_PER_MONTH} invoices a month.
        </p>
      </aside>
    </div>
  );
}

function ClerkLogin({ mode }: { mode: Mode }) {
  const [, setLocation] = useLocation();
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    if (isLoaded && isSignedIn) setLocation("/dashboard");
  }, [isLoaded, isSignedIn, setLocation]);

  const shared = {
    routing: "virtual",
    fallbackRedirectUrl: "/dashboard",
    signInUrl: "/login",
    signUpUrl: "/signup",
  } as const;
  return (
    <LoginShell mode={mode}>
      {!isLoaded && (
        <div
          role="status"
          className="h-64 animate-pulse rounded-lg bg-[var(--mkt-surface-2)]"
        >
          <span className="sr-only">Loading sign-in</span>
        </div>
      )}
      {mode === "signin" ? <SignIn {...shared} /> : <SignUp {...shared} />}
    </LoginShell>
  );
}

/**
 * Which sign-in to render is decided by build-time env and never changes at
 * runtime. ClerkLogin calls Clerk hooks and so must not mount when Clerk has no
 * provider (see ClerkGate) — hence two components rather than one with a branch.
 */
export default function Login({ mode = "signin" }: { mode?: Mode }) {
  return devAuthEnabled ? (
    <LoginShell mode={mode}>
      <DevSignIn />
    </LoginShell>
  ) : (
    <ClerkLogin mode={mode} />
  );
}
