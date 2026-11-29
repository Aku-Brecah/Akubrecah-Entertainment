"use client";

import { useState, useEffect, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  LayoutDashboard,
  Mail,
  FolderGit2,
  BookOpen,
  FileCheck2,
  Activity,
  Users,
  ShieldCheck,
  Terminal,
  Settings,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Plus,
  ArrowLeft,
  LogOut,
  Search,
  Bell,
  HelpCircle,
  Shield,
  KeyRound,
  Lock,
  ExternalLink,
  Palette,
  Globe,
  Building2,
  Smartphone,
  Server
} from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  icon: any;
  isExternal?: boolean;
  badge?: string;
}

interface NavSection {
  title: string;
  badge?: string;
  badgeClass?: string;
  items: NavItem[];
}

const navSections: NavSection[] = [
  {
    title: "Executive & CRM",
    badge: "Business",
    badgeClass: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
    items: [
      { href: "/admin", label: "Business Overview", icon: LayoutDashboard },
      { href: "/admin/crm", label: "CRM, Orders & Invoices", icon: Building2, badge: "Core" },
      { href: "/admin/inquiries", label: "Leads & Inquiries Inbox", icon: Mail },
    ],
  },
  {
    title: "Website CMS Engine",
    badge: "Content",
    badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    items: [
      { href: "/admin/articles", label: "Articles & Announcements", icon: BookOpen },
      { href: "/admin/projects", label: "Projects & Portfolio", icon: FolderGit2 },
      { href: "/admin/brand", label: "Brand & Graphic Identity", icon: Palette },
      { href: "/admin/settings", label: "Business & SEO Settings", icon: Settings },
    ],
  },
  {
    title: "Staff & Operations",
    badge: "Governance",
    badgeClass: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
    items: [
      { href: "/admin/user-management", label: "Staff Accounts & Access", icon: Users },
      { href: "/admin/role-access", label: "Role & RBAC Access", icon: ShieldCheck },
      { href: "/admin/system-health", label: "System Health & SMTP", icon: Activity },
      { href: "/admin/system-logs", label: "Activity & Audit Logs", icon: Terminal },
    ],
  },
  {
    title: "Connected Ecosystem",
    badge: "APIs",
    badgeClass: "bg-stone-500/10 text-stone-700 dark:text-stone-300 border-stone-500/20",
    items: [
      { href: "https://akubrecah.com", label: "Main Business Website", icon: Globe, isExternal: true },
      { href: "https://kra-admin.akubrecah.com", label: "KRA Admin Portal (Isolated)", icon: FileCheck2, isExternal: true },
      { href: "https://farmers-admin.akubrecah.com", label: "Farmers Admin (Isolated)", icon: Server, isExternal: true },
    ],
  },
];

interface AdminStaffSession {
  userId?: string;
  email: string;
  fullName?: string;
  role: string;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(256);
  const [isResizing, setIsResizing] = useState(false);

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [staffSession, setStaffSession] = useState<AdminStaffSession | null>(null);
  const [bootstrapAvailable, setBootstrapAvailable] = useState(false);
  const [portalHref, setPortalHref] = useState("/");
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [unreadInquiriesCount, setUnreadInquiriesCount] = useState<number>(0);

  // Built-in Business Admin Login / First-Boot Owner Setup states
  const [authMode, setAuthMode] = useState<"login" | "bootstrap">("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authFullName, setAuthFullName] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authTotp, setAuthTotp] = useState("");
  const [requiresMfa, setRequiresMfa] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const isAuthorizedAdmin = Boolean(staffSession?.email);

  // Dynamically load Material Symbols only in Admin view to keep public pages ultra-fast
  useEffect(() => {
    const linkId = "material-symbols-font";
    if (!document.getElementById(linkId)) {
      const link = document.createElement("link");
      link.id = linkId;
      link.rel = "stylesheet";
      link.href = "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200&display=swap";
      document.head.appendChild(link);
    }
    if (typeof window !== "undefined" && window.location.hostname.toLowerCase().startsWith("admin.")) {
      setPortalHref("https://akubrecah.com");
    }
  }, []);

  const verifyBusinessSession = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const res = await fetch("/api/admin/auth", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.authenticated && data?.caller) {
        setStaffSession(data.caller);
        setBootstrapAvailable(false);
      } else {
        setStaffSession(null);
        const canBootstrap = Boolean(data?.bootstrapAvailable);
        setBootstrapAvailable(canBootstrap);
        if (canBootstrap) {
          setAuthMode("bootstrap");
        }
      }
    } catch {
      setStaffSession(null);
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    verifyBusinessSession();
  }, [verifyBusinessSession]);

  useEffect(() => {
    if (!isAuthorizedAdmin) return;
    let active = true;
    const fetchUnread = async () => {
      try {
        const res = await fetch("/api/admin/inquiries?limit=1");
        if (!res.ok) return;
        const data = await res.json();
        if (active && data.success && data.stats) {
          setUnreadInquiriesCount(data.stats.unread || 0);
        }
      } catch {
        // Ignored
      }
    };
    fetchUnread();
    const interval = setInterval(fetchUnread, 30000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [pathname, isAuthorizedAdmin]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthSubmitting(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          authMode === "bootstrap"
            ? {
                action: "bootstrap_owner",
                email: authEmail,
                fullName: authFullName || "Platform Owner",
                password: authPassword,
              }
            : {
                action: "login",
                email: authEmail,
                password: authPassword,
                totpCode: authTotp || undefined,
              }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        if (data.requiresMfa) setRequiresMfa(true);
        setAuthError(data.error || "Authentication failed.");
        return;
      }
      setAuthPassword("");
      setAuthTotp("");
      await verifyBusinessSession();
      if (pathname === "/admin/login") {
        router.replace("/admin");
      }
    } catch (err: any) {
      setAuthError(err?.message || "Unable to reach /api/admin/auth.");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } catch (e) {
      console.error("Logout error:", e);
    }
    setStaffSession(null);
    router.replace("/admin/login");
    router.refresh();
    setIsSigningOut(false);
  };

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname]);

  // Load and persist sidebar state safely
  useEffect(() => {
    setIsMounted(true);
    try {
      const storedCollapsed = localStorage.getItem("admin-sidebar-collapsed");
      if (storedCollapsed) {
        setIsCollapsed(storedCollapsed === "true");
      } else if (typeof window !== "undefined") {
        const width = window.innerWidth;
        if (width >= 768 && width < 1024) {
          setIsCollapsed(true); // Slim by default on tablets
        }
      }

      const storedWidth = localStorage.getItem("admin-sidebar-width");
      if (storedWidth) {
        const parsed = parseInt(storedWidth, 10);
        if (!isNaN(parsed) && parsed >= 180 && parsed <= 320) {
          setSidebarWidth(parsed);
        } else {
          setSidebarWidth(256);
          localStorage.setItem("admin-sidebar-width", "256");
        }
      }
    } catch {
      // Storage unavailable (private browsing / restricted context)
    }
  }, []);

  const toggleSidebar = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    try {
      localStorage.setItem("admin-sidebar-collapsed", String(next));
    } catch {
      // Ignored
    }
  };

  const startResizing = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    setIsResizing(true);
  };

  const resetWidth = () => {
    const defaultWidth = 256;
    setSidebarWidth(defaultWidth);
    try {
      localStorage.setItem("admin-sidebar-width", String(defaultWidth));
    } catch {
      // Ignored
    }
  };

  // Draggable sidebar resizer
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const clientX = e.clientX;
      const minW = 200;
      const maxW = Math.min(320, window.innerWidth * 0.25);
      if (clientX >= minW && clientX <= maxW) {
        setSidebarWidth(clientX);
        localStorage.setItem("admin-sidebar-width", String(clientX));
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 0) return;
      const clientX = e.touches[0].clientX;
      const minW = 200;
      const maxW = Math.min(320, window.innerWidth * 0.25);
      if (clientX >= minW && clientX <= maxW) {
        setSidebarWidth(clientX);
        localStorage.setItem("admin-sidebar-width", String(clientX));
      }
    };

    const stopResizing = () => {
      setIsResizing(false);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", stopResizing);
    window.addEventListener("touchmove", handleTouchMove);
    window.addEventListener("touchend", stopResizing);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", stopResizing);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", stopResizing);
    };
  }, [isResizing]);

  // Render seamless skeleton shell during initial check (NO distorted text ligatures, NO layout jump)
  if (checkingAuth) {
    return (
      <div className="min-h-screen w-full flex bg-surface-container-lowest text-on-surface">
        {/* Desktop Sidebar Skeleton */}
        <aside className="hidden md:flex flex-col w-64 border-r border-outline-variant/60 p-5 space-y-6 bg-surface animate-pulse shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-surface-container-high" />
            <div className="space-y-1.5 flex-1">
              <div className="h-4 bg-surface-container-high rounded w-3/4" />
              <div className="h-2.5 bg-surface-container-high rounded w-1/2" />
            </div>
          </div>
          <div className="h-10 bg-surface-container-high rounded-xl" />
          <div className="space-y-2 flex-1 pt-2">
            {[1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} className="h-9 bg-surface-container-high rounded-xl" />
            ))}
          </div>
        </aside>

        {/* Content Shell Skeleton */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 border-b border-outline-variant/60 bg-surface px-6 flex items-center justify-between animate-pulse">
            <div className="h-8 bg-surface-container-high rounded-full w-64" />
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-surface-container-high" />
              <div className="w-8 h-8 rounded-full bg-surface-container-high" />
            </div>
          </header>
          <main className="p-6 sm:p-8 space-y-6 flex-1 bg-surface-bright animate-pulse">
            <div className="h-8 bg-surface-container rounded-xl w-72" />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-32 bg-surface-container rounded-3xl" />
              ))}
            </div>
            <div className="h-96 bg-surface-container rounded-3xl" />
          </main>
        </div>
      </div>
    );
  }

  // Gate: Independent Business Admin Login & First-Time Owner Bootstrap
  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-surface-container-lowest p-4 relative overflow-hidden font-sans">
        <div className="w-full max-w-md bg-surface border border-outline-variant p-6 sm:p-8 rounded-3xl shadow-2xl relative z-10 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto text-primary">
              <Shield className="w-7 h-7" />
            </div>
            <span className="inline-block text-[10px] font-bold uppercase tracking-widest text-primary bg-primary/10 px-2.5 py-0.5 rounded-full border border-primary/20">
              admin.akubrecah.com · Business Command
            </span>
            <h1 className="text-2xl font-black text-on-surface tracking-tight">
              {authMode === "bootstrap" ? "Create Platform Owner" : "Business Admin Sign In"}
            </h1>
            <p className="text-xs text-on-surface-variant leading-relaxed">
              {authMode === "bootstrap"
                ? "Initialize your independent Business Admin account for akubrecah.com."
                : "Sign in with your Akubrecah staff credentials (independent of Clerk)."}
            </p>
          </div>

          {bootstrapAvailable && (
            <div className="flex rounded-xl bg-surface-container p-1 border border-outline-variant text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setAuthMode("bootstrap");
                  setAuthError(null);
                }}
                className={`flex-1 py-2 rounded-lg transition-colors ${
                  authMode === "bootstrap"
                    ? "bg-primary text-white"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Initial Owner Setup
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode("login");
                  setAuthError(null);
                }}
                className={`flex-1 py-2 rounded-lg transition-colors ${
                  authMode === "login"
                    ? "bg-primary text-white"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Existing Staff Login
              </button>
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs font-semibold text-red-600 dark:text-red-400">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} className="space-y-3.5 text-left">
            {authMode === "bootstrap" && (
              <div className="space-y-1">
                <label className="text-xs font-bold text-on-surface">Full Name *</label>
                <input
                  required
                  type="text"
                  value={authFullName}
                  onChange={(e) => setAuthFullName(e.target.value)}
                  placeholder="Platform Owner"
                  className="w-full h-11 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold text-on-surface">Staff Email *</label>
              <input
                required
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="owner@akubrecah.com"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-on-surface">Password *</label>
              <input
                required
                type="password"
                minLength={authMode === "bootstrap" ? 8 : 1}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder={authMode === "bootstrap" ? "Minimum 8 characters" : "Enter password"}
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
              />
            </div>

            {requiresMfa && authMode === "login" && (
              <div className="space-y-1">
                <label className="text-xs font-bold text-on-surface">6-Digit TOTP Authenticator Code *</label>
                <input
                  required
                  type="text"
                  maxLength={6}
                  value={authTotp}
                  onChange={(e) => setAuthTotp(e.target.value)}
                  placeholder="123456"
                  className="w-full h-11 px-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant text-sm font-mono text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full h-11 rounded-xl bg-primary text-white font-bold text-sm shadow-md hover:bg-primary/90 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-4 h-4" />
              <span>
                {authSubmitting
                  ? "Authenticating..."
                  : authMode === "bootstrap"
                  ? "Create Owner & Enter Admin"
                  : "Sign In to Business Admin"}
              </span>
            </button>
          </form>

          <div className="pt-3 border-t border-outline-variant/60 text-center">
            <a href={portalHref} className="text-xs text-on-surface-variant hover:text-on-surface font-medium">
              ← Return to Public Website
            </a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      className="min-h-screen w-full flex bg-surface-container-lowest text-on-surface font-sans antialiased overflow-x-hidden"
      style={{
        ["--sidebar-width" as any]: isCollapsed ? "80px" : `${sidebarWidth}px`
      }}
    >
      {/* Resizing Guide HUD when dragging sidebar width */}
      {isResizing && (
        <>
          <div className="fixed inset-0 cursor-col-resize z-50 select-none pointer-events-auto" />
          <div 
            className="fixed top-0 bottom-0 w-[2px] bg-primary z-50 pointer-events-none"
            style={{ left: `${sidebarWidth}px` }}
          />
          <div 
            className="fixed top-1/3 z-50 bg-neutral-950 text-white font-mono text-xs px-3.5 py-2 rounded-xl shadow-2xl flex flex-col gap-0.5 select-none pointer-events-none -translate-x-1/2"
            style={{ left: `${sidebarWidth}px` }}
          >
            <span className="font-bold text-[10px] text-zinc-400 uppercase tracking-wider">Width</span>
            <span className="text-white font-black">{sidebarWidth}px</span>
          </div>
        </>
      )}

      {/* =========================================================
          DESKTOP & TABLET SIDEBAR
          ========================================================= */}
      <aside 
        className={`hidden md:flex flex-col sticky top-0 h-screen shrink-0 bg-surface border-r border-outline-variant z-30 select-none overflow-hidden ${
          isResizing ? "" : "transition-all duration-200 ease-out"
        } ${isCollapsed ? "px-2.5 py-5" : "px-4 py-5"}`}
        style={{ width: "var(--sidebar-width)" }}
      >
        {/* Resize Handle */}
        {!isCollapsed && (
          <div
            onMouseDown={startResizing}
            onTouchStart={startResizing}
            onDoubleClick={resetWidth}
            className={`absolute top-0 right-0 w-1.5 h-full cursor-col-resize z-30 transition-colors ${
              isResizing ? "bg-primary" : "hover:bg-primary/40 bg-transparent"
            }`}
            title="Drag to resize, double-click to reset"
          />
        )}

        {/* Toggle Collapse Button */}
        <button
          onClick={toggleSidebar}
          className="absolute top-6 -right-3 w-6 h-6 rounded-full border border-outline-variant bg-surface shadow-md flex items-center justify-center cursor-pointer hover:bg-surface-container-high transition-colors z-40 text-on-surface-variant hover:text-primary focus:outline-none"
          aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {isCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Brand / Logo */}
        <Link href="/admin" className={`mb-6 px-1 flex items-center gap-3 transition-all hover:opacity-90 ${isCollapsed ? "justify-center" : ""}`}>
          {isCollapsed ? (
            <Logo siteIconOnly height={36} />
          ) : (
            <div className="min-w-0 space-y-1">
              <Logo width={132} height={36} className="h-8 w-auto" />
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
                  CMS · cPanel
                </span>
                <p className="text-[10px] font-mono text-on-surface-variant truncate">
                  admin.akubrecah.com
                </p>
              </div>
            </div>
          )}
        </Link>

        {/* Navigation Links Grouped into CMS & cPanel */}
        <nav className="flex-1 overflow-y-auto space-y-4 pr-0.5">
          {navSections.map((section, sIdx) => (
            <div key={section.title} className="space-y-1">
              {!isCollapsed ? (
                <div className="flex items-center justify-between px-3 pt-1 pb-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant/70">
                    {section.title}
                  </span>
                  {section.badge && (
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${section.badgeClass}`}>
                      {section.badge}
                    </span>
                  )}
                </div>
              ) : (
                sIdx > 0 && <div className="h-px bg-outline-variant/60 my-2 mx-2" />
              )}

              {section.items.map((link) => {
                const Icon = link.icon;
                const isExternal = link.isExternal;
                const isActive = !isExternal && (
                  link.href === "/admin" 
                    ? pathname === "/admin" 
                    : pathname === link.href || pathname.startsWith(link.href + "/")
                );

                if (isExternal) {
                  return (
                    <a
                      key={link.href}
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`flex items-center rounded-xl transition-all duration-150 text-xs font-semibold group relative focus:outline-none ${
                        isCollapsed ? "justify-center p-3" : "gap-3 px-3 py-2"
                      } text-on-surface-variant hover:text-on-surface hover:bg-surface-container`}
                      title={isCollapsed ? `${link.label} (External Link)` : undefined}
                    >
                      <Icon className="w-4 h-4 shrink-0 text-on-surface-variant group-hover:text-primary transition-colors" />
                      {!isCollapsed && (
                        <>
                          <span className="truncate whitespace-nowrap">{link.label}</span>
                          <ExternalLink className="w-3 h-3 ml-auto opacity-40 group-hover:opacity-100 transition-opacity" />
                        </>
                      )}
                      {isCollapsed && (
                        <span className="absolute left-full ml-3 px-2.5 py-1.5 rounded-lg bg-neutral-950 text-white text-[11px] font-medium whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 shadow-xl">
                          {link.label} ↗
                        </span>
                      )}
                    </a>
                  );
                }

                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`flex items-center rounded-xl transition-all duration-150 text-xs font-semibold group relative focus:outline-none ${
                      isCollapsed ? "justify-center p-3" : "gap-3 px-3 py-2"
                    } ${
                      isActive
                        ? "bg-primary text-white font-bold shadow-md shadow-primary/20"
                        : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
                    }`}
                    title={isCollapsed ? link.label : undefined}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${isActive ? "text-white" : ""}`} />

                    {!isCollapsed && (
                      <span className="truncate whitespace-nowrap">{link.label}</span>
                    )}

                    {link.href === "/admin/inquiries" && unreadInquiriesCount > 0 && !isCollapsed && (
                      <span
                        className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold shadow-xs ${
                          isActive ? "bg-white text-primary" : "bg-primary text-white"
                        }`}
                      >
                        {unreadInquiriesCount}
                      </span>
                    )}

                    {/* Collapsed Tooltip */}
                    {isCollapsed && (
                      <span className="absolute left-full ml-3 px-2.5 py-1.5 rounded-lg bg-neutral-950 text-white text-[11px] font-medium whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 shadow-xl">
                        {link.label}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Sidebar Footer */}
        <div className="mt-auto pt-4 border-t border-outline-variant/60 space-y-1">
          <a
            href={portalHref}
            className={`flex items-center rounded-xl text-xs font-medium text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors ${
              isCollapsed ? "justify-center p-3" : "gap-3 px-3 py-2"
            }`}
            title="Back to Client Portal"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {!isCollapsed && <span>Back to Portal</span>}
          </a>

          <button
            onClick={handleSignOut}
            disabled={isSigningOut}
            className={`w-full flex items-center rounded-xl text-xs font-medium text-on-surface-variant hover:text-red-600 hover:bg-red-500/10 transition-colors ${
              isCollapsed ? "justify-center p-3" : "gap-3 px-3 py-2"
            } disabled:opacity-50`}
            title="Sign Out"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!isCollapsed && <span>{isSigningOut ? "Signing Out..." : "Sign Out"}</span>}
          </button>
        </div>
      </aside>

      {/* =========================================================
          MOBILE SLIDE-OVER DRAWER (Responsive Sheet)
          ========================================================= */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop Blur */}
          <div 
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
          />

          {/* Drawer Sheet */}
          <div className="relative w-[280px] max-w-[85vw] h-full bg-surface border-r border-outline-variant p-5 shadow-2xl flex flex-col z-10 animate-in slide-in-from-left duration-250">
            {/* Drawer Header */}
            <div className="flex items-center justify-between pb-4 mb-3 border-b border-outline-variant/60">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                  <Server className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-on-surface leading-tight">Admin Console</h2>
                  <p className="text-[10px] font-mono text-on-surface-variant">CMS & cPanel Operations</p>
                </div>
              </div>

              <button
                onClick={() => setMobileDrawerOpen(false)}
                className="p-1.5 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Nav list */}
            <nav className="flex-1 overflow-y-auto space-y-4 pr-1">
              {navSections.map((section) => (
                <div key={section.title} className="space-y-1">
                  <div className="flex items-center justify-between px-3 pt-1 pb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-on-surface-variant/70">
                      {section.title}
                    </span>
                    {section.badge && (
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${section.badgeClass}`}>
                        {section.badge}
                      </span>
                    )}
                  </div>

                  {section.items.map((link) => {
                    const Icon = link.icon;
                    const isExternal = link.isExternal;
                    const isActive = !isExternal && (
                      link.href === "/admin" 
                        ? pathname === "/admin" 
                        : pathname === link.href || pathname.startsWith(link.href + "/")
                    );

                    if (isExternal) {
                      return (
                        <a
                          key={link.href}
                          href={link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => setMobileDrawerOpen(false)}
                          className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-all"
                        >
                          <Icon className="w-4 h-4 shrink-0 text-on-surface-variant" />
                          <span className="truncate">{link.label}</span>
                          <ExternalLink className="w-3.5 h-3.5 ml-auto opacity-50" />
                        </a>
                      );
                    }

                    return (
                      <Link
                        key={link.href}
                        href={link.href}
                        onClick={() => setMobileDrawerOpen(false)}
                        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                          isActive
                            ? "bg-primary text-white shadow-md shadow-primary/20"
                            : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{link.label}</span>
                        {link.href === "/admin/inquiries" && unreadInquiriesCount > 0 && (
                          <span
                            className={`ml-auto px-1.5 py-0.5 rounded-full text-[10px] font-bold shadow-xs ${
                              isActive ? "bg-white text-primary" : "bg-primary text-white"
                            }`}
                          >
                            {unreadInquiriesCount}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>

            {/* Bottom Actions */}
            <div className="pt-4 border-t border-outline-variant/60 space-y-2 mt-auto">
              <a
                href={portalHref}
                onClick={() => setMobileDrawerOpen(false)}
                className="flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium text-on-surface-variant hover:bg-surface-container transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Return to Portal</span>
              </a>
              <button
                onClick={() => {
                  setMobileDrawerOpen(false);
                  handleSignOut();
                }}
                disabled={isSigningOut}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium text-red-600 hover:bg-red-500/10 transition-colors disabled:opacity-50"
              >
                <LogOut className="w-4 h-4" />
                <span>{isSigningOut ? "Signing Out..." : "Sign Out"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================
          MAIN APPLICATION AREA (Responsive Layout)
          ========================================================= */}
      <div 
        className={`flex-1 flex flex-col min-h-screen min-w-0 w-full ${
          isResizing ? "" : "transition-all duration-200 ease-out"
        }`}
      >
        {/* Top Header */}
        <header className="sticky top-0 z-20 h-16 bg-surface border-b border-outline-variant/80 flex items-center justify-between px-4 sm:px-6">
          {/* Mobile: Hamburger Menu + Logo */}
          <div className="flex items-center gap-3 md:hidden">
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="p-2 rounded-lg bg-surface-container border border-outline-variant text-on-surface hover:text-primary transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
              aria-label="Open Navigation Drawer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <Link href="/admin" className="flex items-center gap-2 hover:opacity-90 transition-opacity">
              <Logo width={116} height={32} className="h-7 w-auto" />
            </Link>
            <ThemeToggle />
          </div>

          {/* Desktop: Quick Search — routes to the system logs viewer */}
          <div className="hidden md:flex flex-1 max-w-md">
            <div className="relative w-full">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              <input
                className="w-full bg-surface-container-lowest border border-outline-variant rounded-lg py-2 pl-10 pr-4 text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder="Search CMS posts, CRM leads, invoices, logs..."
                onClick={() => router.push('/admin/system-logs')}
                readOnly
                title="Opens System Logs & Telemetry search"
              />
            </div>
          </div>

          {/* Desktop Status Badges for CMS & cPanel */}
          <div className="hidden xl:flex items-center gap-2 ml-4">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              CMS Engine
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              cPanel Active
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono text-on-surface-variant bg-surface-container border border-outline-variant">
              admin.akubrecah.com
            </span>
          </div>

          {/* Right Header Badges & Actions */}
          <div className="flex items-center gap-2 sm:gap-3 ml-auto">
            <a
              href={portalHref}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-on-surface-variant bg-surface-container hover:bg-surface-container-high transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Public Website</span>
            </a>

            <Link
              href="/admin/inquiries"
              className="p-2 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-lg transition-colors relative"
              title="Messages & Inbox"
            >
              <Mail className="w-4 h-4" />
              {unreadInquiriesCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full bg-primary text-white text-[9px] font-bold leading-none">
                  {unreadInquiriesCount}
                </span>
              )}
            </Link>

            <Link
              href="/admin/system-logs"
              className="p-2 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-xl transition-colors relative"
              title="System Logs & Telemetry"
            >
              <Bell className="w-4 h-4" />
            </Link>

            {staffSession && (
              <span className="hidden lg:inline-flex items-center px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant text-[11px] font-semibold text-on-surface">
                {staffSession.fullName || staffSession.email}
              </span>
            )}
          </div>
        </header>

        {/* Content Body */}
        <main className="flex-1 p-3 sm:p-6 md:p-8 overflow-y-auto bg-surface-bright min-w-0 w-full">
          {children}
        </main>
      </div>
    </div>
  );
}
