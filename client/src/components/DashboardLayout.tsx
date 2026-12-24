import { useAuth } from "@/_core/hooks/useAuth";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/useMobile";
import {
  LayoutDashboard,
  FileText,
  Users,
  CalendarCheck,
  Plug,
  Repeat,
  Settings,
  CreditCard,
  LogOut,
  PanelLeft,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "./ui/button";

const toggleDash =
  "text-muted-foreground hover:bg-accent hover:text-foreground";
const menuItems = [
  { icon: LayoutDashboard, label: "Dashboard", path: "/dashboard" },
  { icon: CalendarCheck, label: "Bookings", path: "/bookings" },
  { icon: FileText, label: "Invoices", path: "/invoices" },
  { icon: Repeat, label: "Repeating", path: "/invoices/repeating" },
  { icon: Users, label: "Clients", path: "/clients" },
  { icon: Plug, label: "Integrations", path: "/settings/integrations" },
  { icon: CreditCard, label: "Billing", path: "/settings/billing" },
  { icon: Settings, label: "Settings", path: "/settings" },
];
/** /invoices/123 belongs to Invoices, but /settings/billing is not Settings. */
const isActivePath = (location: string, path: string) =>
  location === path ||
  (path !== "/settings" &&
    location !== "/invoices/repeating" &&
    location.startsWith(`${path}/`));
const SIDEBAR_WIDTH_KEY = "sidebar-width";
const DEFAULT_WIDTH = 260;
const MIN_WIDTH = 200;
const MAX_WIDTH = 480;

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
    return saved ? parseInt(saved, 10) : DEFAULT_WIDTH;
  });
  const { loading, user, session, error, refresh, logout } = useAuth({
    redirectOnUnauthenticated: true,
  });
  useEffect(() => {
    // Lets /i/<token> tell the seller from the client: see PublicInvoice.tsx.
    if (user) localStorage.setItem("hermiteflow:member", "1");
  }, [user]);
  useEffect(() => {
    localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebarWidth.toString());
  }, [sidebarWidth]);
  if (loading) return <DashboardLayoutSkeleton />;
  if (!user) {
    if (!session) return <DashboardLayoutSkeleton />;
    return (
      <WorkspaceLoadError
        message={error?.message}
        onRetry={() => refresh()}
        onSignOut={() => logout()}
      />
    );
  }
  return (
    <SidebarProvider
      style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}
    >
      <DashboardLayoutContent setSidebarWidth={setSidebarWidth}>
        {children}
      </DashboardLayoutContent>
    </SidebarProvider>
  );
}

function WorkspaceLoadError({
  message,
  onRetry,
  onSignOut,
}: {
  message?: string;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-5 bg-background px-6 text-center"
      role="alert"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border bg-muted text-amber-500">
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      </div>
      <div className="max-w-[440px] space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">
          We couldn&apos;t load your workspace
        </h1>
        <p className="text-sm text-muted-foreground">
          You&apos;re signed in, but the app couldn&apos;t reach your account
          data. This is usually a temporary hiccup — try again in a moment.
        </p>
        {message ? (
          <p className="mt-1 rounded-md border bg-muted/50 px-3 py-2 font-mono text-[12px] text-muted-foreground">
            {message}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        <Button onClick={onRetry} size="sm">
          <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
        <Button onClick={onSignOut} size="sm" variant="outline">
          Sign out
        </Button>
      </div>
    </div>
  );
}

type DashboardLayoutContentProps = {
  children: React.ReactNode;
  setSidebarWidth: (width: number) => void;
};
function DashboardLayoutContent({
  children,
  setSidebarWidth,
}: DashboardLayoutContentProps) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const { state, toggleSidebar, setOpenMobile } = useSidebar();
  const isCollapsed = state === "collapsed";
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const activeMenuItem = menuItems.find(item =>
    isActivePath(location, item.path)
  );
  const isMobile = useIsMobile();
  useEffect(() => {
    if (isCollapsed) setIsResizing(false);
  }, [isCollapsed]);
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;
      const sidebarLeft = sidebarRef.current?.getBoundingClientRect().left ?? 0;
      const newWidth = e.clientX - sidebarLeft;
      if (newWidth >= MIN_WIDTH && newWidth <= MAX_WIDTH)
        setSidebarWidth(newWidth);
    };
    const handleMouseUp = () => setIsResizing(false);
    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    }
    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, [isResizing, setSidebarWidth]);
  return (
    <>
      <div className="relative" ref={sidebarRef}>
        <Sidebar
          collapsible="icon"
          className="border-r-0"
          disableTransition={isResizing}
        >
          <SidebarHeader className="h-16 justify-center">
            <div className="flex items-center gap-3 px-2 transition-all w-full">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label={
                  isCollapsed ? "Expand navigation" : "Collapse navigation"
                }
                className="h-8 w-8 flex items-center justify-center hover:bg-accent rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
              >
                <PanelLeft
                  className="h-4 w-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </button>
              {!isCollapsed ? (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold tracking-tight truncate text-primary">
                    HermiteFlow
                  </span>
                </div>
              ) : null}
            </div>
          </SidebarHeader>
          <SidebarContent className="gap-0">
            <SidebarMenu className="px-2 py-1">
              {menuItems.map(item => {
                const isActive = isActivePath(location, item.path);
                return (
                  <SidebarMenuItem key={item.path}>
                    <SidebarMenuButton
                      isActive={isActive}
                      onClick={() => {
                        setLocation(item.path);
                        if (isMobile) setOpenMobile(false);
                      }}
                      tooltip={item.label}
                      className="h-10 transition-all font-normal"
                      aria-current={isActive ? "page" : undefined}
                    >
                      <item.icon
                        className={`h-4 w-4 ${isActive ? "text-primary" : ""}`}
                        aria-hidden="true"
                      />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarContent>
          <SidebarFooter className="p-3">
            <div className="mb-1 flex px-1 group-data-[collapsible=icon]:justify-center">
              <ThemeToggle className={toggleDash} />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Open account menu for ${user?.name || "User"}`}
                  className="flex items-center gap-3 rounded-lg px-1 py-1 hover:bg-accent/50 transition-colors w-full text-left group-data-[collapsible=icon]:justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Avatar className="h-9 w-9 border shrink-0">
                    <AvatarFallback className="text-xs font-medium bg-primary/10 text-primary">
                      {user?.name?.charAt(0).toUpperCase() || "U"}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                    <p className="text-sm font-medium truncate leading-none">
                      {user?.name || "User"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate mt-1.5">
                      {user?.email || "—"}
                    </p>
                  </div>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem
                  onClick={logout}
                  className="cursor-pointer text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
                  <span>Sign out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarFooter>
        </Sidebar>
        <div
          aria-hidden="true"
          className={`absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-primary/20 transition-colors ${isCollapsed ? "hidden" : ""}`}
          onMouseDown={() => {
            if (!isCollapsed) setIsResizing(true);
          }}
          style={{ zIndex: 50 }}
        />
      </div>
      <SidebarInset>
        {isMobile && (
          <div className="flex border-b h-14 items-center justify-between bg-background/95 px-2 backdrop-blur supports-[backdrop-filter]:backdrop-blur sticky top-0 z-40">
            <div className="flex items-center gap-2">
              <SidebarTrigger
                className="h-9 w-9 rounded-lg bg-background"
                aria-label="Open navigation"
              />
              <div className="flex items-center gap-3">
                <div className="flex flex-col gap-1">
                  <span
                    className="tracking-tight text-foreground font-medium"
                    aria-current="page"
                  >
                    {activeMenuItem?.label ?? "HermiteFlow"}
                  </span>
                </div>
              </div>
            </div>
            <ThemeToggle className={toggleDash} />
          </div>
        )}
        <main id="main-content" className="min-w-0 flex-1 p-4 sm:p-6">
          {children}
        </main>
      </SidebarInset>
    </>
  );
}
