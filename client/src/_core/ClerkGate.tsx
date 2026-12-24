import { ClerkProvider } from "@clerk/clerk-react";
import { Link } from "wouter";
import {
  clerkConfigured,
  clerkPublishableKey,
  devAuthEnabled,
} from "@/lib/auth";
import { CONTACT_EMAIL } from "@shared/contact";
import { useTheme } from "@/contexts/ThemeContext";

/**
 * Wraps the authenticated app (and the /login page) with Clerk. Marketing pages
 * render outside this, so the public site keeps working even if Clerk env vars
 * aren't set. When unconfigured we show a friendly notice instead of throwing.
 */
export function ClerkGate({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  // Dev sign-in replaces Clerk entirely — no provider, so nothing below this
  // point may call a Clerk hook (see useAuth and Login, which both branch).
  if (devAuthEnabled) return <>{children}</>;

  if (!clerkConfigured) {
    return (
      <div
        data-product="flow"
        className="mkt flex min-h-screen items-center justify-center px-5 py-12 text-center"
      >
        <div className="mkt-panel max-w-[420px] rounded-2xl p-8">
          <h1 className="mkt-display text-[22px] text-[var(--mkt-ink)]">
            Sign-in isn&apos;t available right now
          </h1>
          <p className="mt-3 text-[14px] leading-relaxed text-[var(--mkt-ink-subtle)]">
            Email{" "}
            <a
              className="text-[var(--mkt-ink)] underline"
              href={`mailto:${CONTACT_EMAIL}`}
            >
              {CONTACT_EMAIL}
            </a>{" "}
            and we&apos;ll help.
          </p>
          {import.meta.env.DEV && (
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--mkt-ink-subtle)]">
              Set VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY, or DEV_AUTH=1
              and VITE_DEV_AUTH=1 for local sign-in. See docs/SETUP_GUIDE.md.
            </p>
          )}
          <Link
            href="/"
            className="mt-6 inline-block text-[13px] font-medium text-[var(--mkt-primary-hover)] hover:underline"
          >
            ← Back to home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <ClerkProvider
      publishableKey={clerkPublishableKey!}
      afterSignOutUrl="/"
      appearance={{
        // NOTE: Clerk parses these into color scales, so they must be real
        // color values — CSS var() references break the widget.
        variables: {
          colorPrimary: isDark ? "#3adcc8" : "#0b7f72",
          colorTextOnPrimaryBackground: isDark ? "#04201c" : "#ffffff",
          colorBackground: isDark ? "#08090a" : "#fafafa",
          colorInputBackground: isDark ? "#08090a" : "#ffffff",
          colorText: isDark ? "#edf0f1" : "#16191b",
          colorTextSecondary: isDark ? "#9aa1a6" : "#4a5155",
          colorInputText: isDark ? "#edf0f1" : "#16191b",
          colorNeutral: isDark ? "#edf0f1" : "#16191b",
          borderRadius: "0.25rem",
        },
        elements: {
          // The page supplies the frame, so the widget must fill it exactly.
          rootBox: { width: "100%" },
          cardBox: {
            width: "100%",
            maxWidth: "100%",
            boxShadow: "none",
            border: "none",
          },
          card: {
            padding: "2px",
            background: "transparent",
            boxShadow: "none",
          },
          footer: { background: "transparent" },
          // GitHub's mark is black, so it disappears on the dark canvas.
          providerIcon__github: { filter: isDark ? "invert(1)" : "none" },
          headerTitle: { display: "none" },
          headerSubtitle: { display: "none" },
        },
      }}
    >
      {children}
    </ClerkProvider>
  );
}
