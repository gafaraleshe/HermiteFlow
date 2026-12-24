import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import { lazy, Suspense, useEffect } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import MarketingLayout from "./marketing/MarketingLayout";
import Landing from "./pages/marketing/Landing";
import { isLabsHost } from "./lib/host";
import NotFoundMarketing from "./pages/marketing/NotFoundMarketing";

// The landing page ships in the first download; everything else loads when it
// is opened, so visitors never download the app (or Clerk) to read about it.
const DashboardLayout = lazy(() => import("./components/DashboardLayout"));
const ClerkGate = lazy(() =>
  import("./_core/ClerkGate").then(m => ({ default: m.ClerkGate }))
);
const Home = lazy(() => import("./pages/Home"));
const BookingsPage = lazy(() => import("./pages/Bookings"));
const InvoicesPage = lazy(() => import("./pages/Invoices"));
const InvoiceDetailPage = lazy(() => import("./pages/InvoiceDetail"));
const CreateInvoicePage = lazy(() => import("./pages/CreateInvoice"));
const EditInvoicePage = lazy(() => import("./pages/EditInvoice"));
const ClientsPage = lazy(() => import("./pages/Clients"));
const ClientDetailPage = lazy(() => import("./pages/ClientDetail"));
const CreateClientPage = lazy(() => import("./pages/CreateClient"));
const EditClientPage = lazy(() => import("./pages/EditClient"));
const IntegrationsPage = lazy(() => import("./pages/Integrations"));
const HermiteLabsHome = lazy(() => import("./pages/marketing/labs/Home"));
const HermiteFlowProduct = lazy(() => import("./pages/marketing/labs/Flow"));
const Pricing = lazy(() => import("./pages/marketing/Pricing"));
const Features = lazy(() => import("./pages/marketing/Features"));
const About = lazy(() => import("./pages/marketing/About"));
const Contact = lazy(() => import("./pages/marketing/Contact"));
const Docs = lazy(() => import("./pages/marketing/Docs"));
const Login = lazy(() => import("./pages/Login"));
const PublicInvoice = lazy(() => import("./pages/PublicInvoice"));
const RecurringPage = lazy(() => import("./pages/Recurring"));
const SettingsPage = lazy(() => import("./pages/Settings"));
const BillingPage = lazy(() => import("./pages/Billing"));
const Legal = lazy(() => import("./pages/marketing/Legal"));

// Path prefixes that belong to the authenticated dashboard app. Everything
// else is served by the public marketing site.
const APP_PREFIXES = [
  "/dashboard",
  "/bookings",
  "/invoices",
  "/clients",
  "/settings",
];

function isAppPath(location: string) {
  return APP_PREFIXES.some(
    prefix => location === prefix || location.startsWith(`${prefix}/`)
  );
}

/** Scroll to top on every navigation — marketing pages are long. */
function ScrollToTop() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location]);
  return null;
}

function LabsArea() {
  // The Hermite Labs parent site (hermitelabs.com). It has its own multi-page
  // Composio chrome; `/flow` is the full Hermite Flow product page. Preview
  // routes are mirrored under `/labs/*` so any host (localhost, Vercel
  // previews) can browse the parent site.
  return (
    <Switch>
      <Route path="/" component={HermiteLabsHome} />
      <Route path="/flow" component={HermiteFlowProduct} />
      <Route path="/labs" component={HermiteLabsHome} />
      <Route path="/labs/flow" component={HermiteFlowProduct} />
      <Route component={HermiteLabsHome} />
    </Switch>
  );
}

function MarketingArea() {
  // hermitelabs.com (apex) serves the Hermite Labs parent site; flow.hermitelabs.com
  // (and everything else) serves the HermiteFlow product. `/labs` forces the
  // parent site on any host.
  const [location] = useLocation();
  if (isLabsHost() || location === "/labs" || location.startsWith("/labs/")) {
    return <LabsArea />;
  }
  return (
    <MarketingLayout>
      <Suspense fallback={<div className="min-h-[80vh]" aria-busy="true" />}>
        <Switch>
          <Route path="/" component={Landing} />
          <Route path="/features" component={Features} />
          <Route path="/pricing" component={Pricing} />
          <Route path="/about" component={About} />
          <Route path="/contact" component={Contact} />
          <Route path="/docs" component={Docs} />
          <Route path="/privacy">
            <Legal page="privacy" />
          </Route>
          <Route path="/terms">
            <Legal page="terms" />
          </Route>
          <Route component={NotFoundMarketing} />
        </Switch>
      </Suspense>
    </MarketingLayout>
  );
}

function AppArea() {
  return (
    <DashboardLayout>
      <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
        <Switch>
          <Route path="/dashboard" component={Home} />
          <Route path="/bookings" component={BookingsPage} />
          <Route path="/invoices" component={InvoicesPage} />
          <Route path="/invoices/repeating" component={RecurringPage} />
          <Route path="/invoices/new" component={CreateInvoicePage} />
          <Route path="/invoices/:id/edit" component={EditInvoicePage} />
          <Route path="/invoices/:id" component={InvoiceDetailPage} />
          <Route path="/clients" component={ClientsPage} />
          <Route path="/clients/new" component={CreateClientPage} />
          <Route path="/clients/:id/edit" component={EditClientPage} />
          <Route path="/clients/:id" component={ClientDetailPage} />
          <Route path="/settings" component={SettingsPage} />
          <Route path="/settings/billing" component={BillingPage} />
          <Route path="/settings/integrations" component={IntegrationsPage} />
          <Route component={NotFound} />
        </Switch>
      </Suspense>
    </DashboardLayout>
  );
}

function Router() {
  const [location] = useLocation();
  // A client opening their invoice needs no account, so no Clerk and no nav.
  if (location.startsWith("/i/"))
    return (
      <Switch>
        <Route path="/i/:token" component={PublicInvoice} />
      </Switch>
    );
  // Clerk only wraps the authenticated app and the login page; marketing pages
  // render without it so the public site never depends on auth being configured.
  if (location === "/login" || location === "/signup")
    return (
      <ClerkGate>
        <Login mode={location === "/signup" ? "signup" : "signin"} />
      </ClerkGate>
    );
  return isAppPath(location) ? (
    <ClerkGate>
      <AppArea />
    </ClerkGate>
  ) : (
    <MarketingArea />
  );
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider defaultTheme="dark" switchable>
        <TooltipProvider>
          <Toaster />
          <ScrollToTop />
          <Suspense
            fallback={<div className="min-h-screen" aria-busy="true" />}
          >
            <Router />
          </Suspense>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
