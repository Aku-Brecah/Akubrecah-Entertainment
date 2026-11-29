"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Building2,
  Users,
  Mail,
  BookOpen,
  FolderGit2,
  RefreshCw,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Link2,
  Receipt,
  ShieldCheck,
  Server,
} from "lucide-react";

export default function BusinessAdminOverviewPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load Business Admin overview.");
      }
      setData(json);
    } catch (err: any) {
      setError(err?.message || "Unable to load Business Admin data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const stats = data?.stats || {};
  const kraPortal = data?.ecosystem?.kraPortal;

  return (
    <div className="space-y-6 pb-10 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-on-surface tracking-tight">
            Business Command Center
          </h1>
          <p className="text-xs text-on-surface-variant mt-1">
            Main website CMS, client CRM, orders &amp; invoices, plus live health of connected standalone portals.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="h-9 px-3.5 rounded-lg border border-outline-variant bg-surface text-xs font-semibold text-on-surface hover:bg-surface-container transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          <Link
            href="/admin/crm"
            className="h-9 px-4 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-primary/90 transition-colors flex items-center gap-1.5"
          >
            <span>Open CRM &amp; Invoices</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-xs font-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-surface border border-outline-variant space-y-1">
          <div className="flex items-center justify-between text-on-surface-variant text-xs">
            <span>CRM Customers &amp; Leads</span>
            <Building2 className="w-4 h-4 text-primary" />
          </div>
          <p className="text-2xl font-bold text-on-surface">
            {(stats.customersCount || 0) + (stats.leadsCount || 0)}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {stats.customersCount || 0} clients · {stats.leadsCount || 0} leads
          </p>
        </div>

        <div className="p-4 rounded-xl bg-surface border border-outline-variant space-y-1">
          <div className="flex items-center justify-between text-on-surface-variant text-xs">
            <span>Collected Revenue</span>
            <Receipt className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-on-surface">
            KES {Number(stats.totalCollectedKes || 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {stats.ordersCount || 0} orders · KES {Number(stats.totalInvoicedKes || 0).toLocaleString()} invoiced
          </p>
        </div>

        <div className="p-4 rounded-xl bg-surface border border-outline-variant space-y-1">
          <div className="flex items-center justify-between text-on-surface-variant text-xs">
            <span>Website CMS Content</span>
            <BookOpen className="w-4 h-4 text-primary" />
          </div>
          <p className="text-2xl font-bold text-on-surface">
            {(stats.publishedArticlesCount || 0) + (stats.projectsCount || 0)}
          </p>
          <p className="text-[11px] text-on-surface-variant">
            {stats.publishedArticlesCount || 0} articles · {stats.projectsCount || 0} portfolio items
          </p>
        </div>

        <div className="p-4 rounded-xl bg-surface border border-outline-variant space-y-1">
          <div className="flex items-center justify-between text-on-surface-variant text-xs">
            <span>Inquiries &amp; Staff</span>
            <Mail className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold text-on-surface">{stats.inquiriesCount || 0}</p>
          <p className="text-[11px] text-on-surface-variant">
            {stats.unreadInquiriesCount || 0} unread · {stats.staffCount || 0} active staff
          </p>
        </div>
      </div>

      {/* Connected Standalone Ecosystem API Card */}
      <div className="rounded-xl border border-outline-variant bg-surface p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-outline-variant pb-3">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-bold text-on-surface">
              Connected Standalone Ecosystem APIs (Zero Monorepo Coupling)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-on-surface-variant">
            HMAC-SHA256 Signed Partner Summary
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Repo 2: KRA Portal API Card */}
          <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold text-on-surface">KRA Certificate Portal</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                  kraPortal?.status === "connected"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                    : kraPortal?.status === "unconfigured"
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                    : "bg-red-500/15 text-red-700 dark:text-red-400"
                }`}
              >
                {kraPortal?.status || "checking"}
              </span>
            </div>

            {kraPortal?.status === "connected" && kraPortal?.metrics ? (
              <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                <div>
                  <span className="text-on-surface-variant text-[11px]">Requests / Downloads</span>
                  <p className="font-bold">
                    {kraPortal.metrics.totalRequestsCount} / {kraPortal.metrics.totalDownloads}
                  </p>
                </div>
                <div>
                  <span className="text-on-surface-variant text-[11px]">Service Fee / Active Links</span>
                  <p className="font-bold">
                    KES {kraPortal.metrics.ordinaryCustomerPriceKes} · {kraPortal.metrics.activePartnersCount} partners
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-on-surface-variant leading-relaxed">
                {kraPortal?.error ||
                  "Configure KRA_PORTAL_KEY_ID and KRA_PORTAL_HMAC_SECRET (provisioned via kra-admin.akubrecah.com) to display live aggregate metrics."}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <a
                href="https://kra.akubrecah.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary font-semibold hover:underline inline-flex items-center gap-1"
              >
                <span>Open KRA Portal</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://kra-admin.akubrecah.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-on-surface-variant hover:text-primary font-semibold inline-flex items-center gap-1"
              >
                <span>KRA Admin</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* Repo 3: Farmers Enterprise Portal Card */}
          <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold text-on-surface">Farmers Enterprise Platform</span>
              </div>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> Isolated Repo
              </span>
            </div>
            <p className="text-[11px] text-on-surface-variant leading-relaxed">
              Standalone 10,000-farmer onboarding &amp; KRA PIN verification portal linked directly to{" "}
              <code className="font-mono">kra.akubrecah.com/api/enterprise/v1/*</code>. Zero farmer PII enters Main Website Admin.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
              <a
                href={data?.ecosystem?.farmersEnterprise?.portalUrl || "https://farmers.akubrecah.com"}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary font-semibold hover:underline inline-flex items-center gap-1"
              >
                <span>Farmers Portal</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={data?.ecosystem?.farmersEnterprise?.adminUrl || "https://farmers-admin.akubrecah.com"}
                target="_blank"
                rel="noopener noreferrer"
                className="text-on-surface-variant hover:text-primary font-semibold inline-flex items-center gap-1"
              >
                <span>Farmers Admin</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Inquiries */}
        <div className="lg:col-span-6 rounded-xl border border-outline-variant bg-surface p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-on-surface">Recent Agency Inquiries</h2>
            <Link href="/admin/inquiries" className="text-xs font-semibold text-primary hover:underline">
              View All
            </Link>
          </div>
          {(data?.recentInquiries || []).length === 0 ? (
            <p className="text-xs text-on-surface-variant py-4">No inquiries received yet.</p>
          ) : (
            <div className="divide-y divide-outline-variant/60 text-xs">
              {(data?.recentInquiries || []).map((inq: any) => (
                <div key={inq.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-on-surface truncate">
                      {inq.name} {inq.company ? `(${inq.company})` : ""}
                    </p>
                    <p className="text-[11px] text-on-surface-variant truncate">
                      {inq.projectType} · {inq.email}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-surface-container border border-outline-variant text-[10px] font-semibold uppercase shrink-0">
                    {inq.status || "new"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Invoices / CRM */}
        <div className="lg:col-span-6 rounded-xl border border-outline-variant bg-surface p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-on-surface">Recent CRM Invoices</h2>
            <Link href="/admin/crm" className="text-xs font-semibold text-primary hover:underline">
              Manage CRM
            </Link>
          </div>
          {(data?.recentInvoices || []).length === 0 ? (
            <p className="text-xs text-on-surface-variant py-4">No invoices issued yet.</p>
          ) : (
            <div className="divide-y divide-outline-variant/60 text-xs">
              {(data?.recentInvoices || []).map((inv: any) => (
                <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-on-surface">{inv.invoiceNumber}</p>
                    <p className="text-[11px] text-on-surface-variant truncate">
                      KES {Number(inv.totalKes || 0).toLocaleString()}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-surface-container border border-outline-variant text-[10px] font-semibold uppercase shrink-0">
                    {inv.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* CMS & Governance Shortcuts */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <Link href="/admin/articles" className="p-4 rounded-xl bg-surface border border-outline-variant hover:border-primary/40 transition-colors flex items-center gap-2.5 font-semibold">
          <BookOpen className="w-4 h-4 text-primary shrink-0" />
          <span>Articles &amp; Blog</span>
        </Link>
        <Link href="/admin/projects" className="p-4 rounded-xl bg-surface border border-outline-variant hover:border-primary/40 transition-colors flex items-center gap-2.5 font-semibold">
          <FolderGit2 className="w-4 h-4 text-primary shrink-0" />
          <span>Projects Portfolio</span>
        </Link>
        <Link href="/admin/user-management" className="p-4 rounded-xl bg-surface border border-outline-variant hover:border-primary/40 transition-colors flex items-center gap-2.5 font-semibold">
          <Users className="w-4 h-4 text-primary shrink-0" />
          <span>Staff Accounts</span>
        </Link>
        <Link href="/admin/system-health" className="p-4 rounded-xl bg-surface border border-outline-variant hover:border-primary/40 transition-colors flex items-center gap-2.5 font-semibold">
          <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
          <span>System &amp; SMTP</span>
        </Link>
      </div>
    </div>
  );
}
