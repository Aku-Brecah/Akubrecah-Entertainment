"use client";

import { useState, useEffect, useCallback } from "react";
import {
  ShieldCheck,
  FileCheck2,
  Search,
  Download,
  CreditCard,
  AlertTriangle,
  Users,
  KeyRound,
  Lock,
  Mail,
  Activity,
  RefreshCw,
  CheckCircle2,
  LogOut,
  DollarSign,
  Link2,
} from "lucide-react";
import { toast } from "react-hot-toast";

type KraAdminTab =
  | "requests"
  | "downloads"
  | "payments"
  | "failed"
  | "customers"
  | "revenue"
  | "admin_download"
  | "enterprise_api"
  | "administrators"
  | "email_security";

export default function IndependentKraAdminDashboard() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [adminUser, setAdminUser] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<KraAdminTab>("requests");
  const [overview, setOverview] = useState<any>(null);
  const [adminsList, setAdminsList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Login states
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginTotp, setLoginTotp] = useState("");
  const [requiresMfa, setRequiresMfa] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Step-up Admin Certificate Download states
  const [targetPin, setTargetPin] = useState("");
  const [stepUpMode, setStepUpMode] = useState<"totp" | "rotating">("totp");
  const [stepUpCode, setStepUpCode] = useState("");
  const [stepUpReason, setStepUpReason] = useState("Authorized taxpayer support request");
  const [stepUpLoading, setStepUpLoading] = useState(false);
  const [rotatedCodePreview, setRotatedCodePreview] = useState<string | null>(null);
  const [rotateTotpInput, setRotateTotpInput] = useState("");

  // Configurable KES 20 price state
  const [priceInputKes, setPriceInputKes] = useState("20");
  const [savingPrice, setSavingPrice] = useState(false);

  // New KRA Admin user form
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [newAdminRole, setNewAdminRole] = useState("KRA Operations Admin");
  const [newAdminTotpSecret, setNewAdminTotpSecret] = useState<string | null>(null);

  // Enterprise Partner API Links state
  const [enterprisePartners, setEnterprisePartners] = useState<any[]>([]);
  const [enterpriseAudits, setEnterpriseAudits] = useState<any[]>([]);
  const [partnerCodeInput, setPartnerCodeInput] = useState("FARMERS_ENTERPRISE");
  const [partnerNameInput, setPartnerNameInput] = useState("Akubrecah Farmers Enterprise");
  const [partnerPortalUrl, setPartnerPortalUrl] = useState("https://farmers.akubrecah.com");
  const [partnerWebhookUrl, setPartnerWebhookUrl] = useState(
    "https://farmers.akubrecah.com/api/integrations/kra-portal/webhook"
  );
  const [partnerRateLimit, setPartnerRateLimit] = useState("120");
  const [partnerTotpCode, setPartnerTotpCode] = useState("");
  const [partnerSubmitting, setPartnerSubmitting] = useState(false);
  const [issuedCredentials, setIssuedCredentials] = useState<{
    apiKeyId: string;
    hmacSecret: string;
  } | null>(null);

  const fetchKraAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const authRes = await fetch("/api/kra-admin/auth");
      if (!authRes.ok) {
        setAuthenticated(false);
        setLoading(false);
        return;
      }
      const authJson = await authRes.json();
      setAuthenticated(true);
      setAdminUser(authJson.admin);
      setAdminsList(authJson.administrators || []);

      const [ovRes, epRes] = await Promise.all([
        fetch("/api/kra-admin/overview"),
        fetch("/api/kra-admin/enterprise-partners"),
      ]);
      if (ovRes.ok) {
        const ovJson = await ovRes.json();
        setOverview(ovJson);
        if (ovJson?.pricing?.ordinaryCustomerPriceKes) {
          setPriceInputKes(String(ovJson.pricing.ordinaryCustomerPriceKes));
        }
      }
      if (epRes.ok) {
        const epJson = await epRes.json();
        setEnterprisePartners(epJson.partners || []);
        setEnterpriseAudits(epJson.recentAudits || []);
      }
    } catch {
      setAuthenticated(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchKraAdminData();
  }, [fetchKraAdminData]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthSubmitting(true);
    try {
      const res = await fetch("/api/kra-admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "login",
          email: loginEmail,
          password: loginPassword,
          totpCode: loginTotp || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (json.requiresMfa) {
          setRequiresMfa(true);
          toast.error("Enter your 6-digit TOTP authenticator code.");
        } else {
          toast.error(json.error || "KRA Admin login failed.");
        }
        return;
      }
      toast.success("Signed in to Independent KRA Administration");
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Login failed");
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/kra-admin/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setAuthenticated(false);
    setAdminUser(null);
    setOverview(null);
  }

  async function handleStepUpAdminDownload(e: React.FormEvent) {
    e.preventDefault();
    setStepUpLoading(true);
    try {
      const cleanPin = targetPin.trim().toUpperCase();
      // Step 1: Obtain single-use TOTP / Rotating Code authorization token
      const authRes = await fetch("/api/kra-admin/download-authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetPin: cleanPin,
          ...(stepUpMode === "totp"
            ? { totpCode: stepUpCode.trim() }
            : { rotatingCode: stepUpCode.trim() }),
          reason: stepUpReason,
        }),
      });
      const authJson = await authRes.json();
      if (!authRes.ok || !authJson.success) {
        toast.error(authJson.error || "Step-up verification failed.");
        return;
      }

      // Step 2: Consume single-use token to stream certificate PDF
      const certRes = await fetch("/api/generate-certificate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-kra-admin-download-token": authJson.downloadAuthToken,
        },
        body: JSON.stringify({
          pin: cleanPin,
          adminDownloadToken: authJson.downloadAuthToken,
        }),
      });

      if (!certRes.ok) {
        const errJson = await certRes.json().catch(() => ({}));
        toast.error(errJson.error || "Certificate generation failed.");
        return;
      }

      const blob = await certRes.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `KRA_PIN_Certificate_${cleanPin}.pdf`;
      a.click();
      URL.revokeObjectURL(url);

      toast.success(`Verified & downloaded certificate for ${cleanPin} (Audit Logged)`);
      setStepUpCode("");
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Admin download failed");
    } finally {
      setStepUpLoading(false);
    }
  }

  async function handleRotateBackupCode(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await fetch("/api/kra-admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rotate_download_code",
          totpCode: rotateTotpInput,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to rotate backup download code");
        return;
      }
      setRotatedCodePreview(json.oneTimeCode);
      setRotateTotpInput("");
      toast.success("Rotated single-use download code (expires in 15 minutes)");
    } catch (err: any) {
      toast.error(err?.message || "Rotation failed");
    }
  }

  async function handleUpdatePrice(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrice(true);
    try {
      const res = await fetch("/api/kra-admin/overview", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ordinaryCustomerPriceKes: Number(priceInputKes) }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to update service fee");
        return;
      }
      toast.success(`Updated public KRA certificate service price to KES ${json.pricing.priceKes}`);
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Update failed");
    } finally {
      setSavingPrice(false);
    }
  }

  async function handleProvisionPartner(e: React.FormEvent) {
    e.preventDefault();
    setPartnerSubmitting(true);
    setIssuedCredentials(null);
    try {
      const res = await fetch("/api/kra-admin/enterprise-partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "provision",
          partnerCode: partnerCodeInput,
          name: partnerNameInput,
          portalUrl: partnerPortalUrl,
          webhookUrl: partnerWebhookUrl,
          rateLimitPerMin: Number(partnerRateLimit || 120),
          status: "ACTIVE",
          totpCode: partnerTotpCode || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to provision enterprise partner");
        return;
      }
      if (json.issuedCredentials) {
        setIssuedCredentials(json.issuedCredentials);
      }
      setPartnerTotpCode("");
      toast.success(`Partner ${json.partner?.partnerCode || partnerCodeInput} saved & activated`);
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to provision enterprise partner");
    } finally {
      setPartnerSubmitting(false);
    }
  }

  async function handleTogglePartnerStatus(partnerId: string, nextStatus: "ACTIVE" | "SUSPENDED") {
    setPartnerSubmitting(true);
    try {
      const res = await fetch("/api/kra-admin/enterprise-partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_status",
          partnerId,
          status: nextStatus,
          totpCode: partnerTotpCode || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to update partner status");
        return;
      }
      setPartnerTotpCode("");
      const whNote = json.webhookResult?.delivered
        ? " (Webhook synced)"
        : " (Will sync on partner heartbeat)";
      toast.success(`Partner status updated to ${nextStatus}${whNote}`);
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update partner status");
    } finally {
      setPartnerSubmitting(false);
    }
  }

  async function handleRotatePartnerCredentials(partnerId: string) {
    setPartnerSubmitting(true);
    setIssuedCredentials(null);
    try {
      const res = await fetch("/api/kra-admin/enterprise-partners", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rotate_credentials",
          partnerId,
          totpCode: partnerTotpCode || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to rotate partner credentials");
        return;
      }
      if (json.issuedCredentials) {
        setIssuedCredentials(json.issuedCredentials);
      }
      setPartnerTotpCode("");
      toast.success("Partner API key & HMAC secret rotated (copy now — shown once)");
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Key rotation failed");
    } finally {
      setPartnerSubmitting(false);
    }
  }

  async function handleCreateKraAdmin(e: React.FormEvent) {
    e.preventDefault();
    setNewAdminTotpSecret(null);
    try {
      const res = await fetch("/api/kra-admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_kra_admin",
          fullName: newAdminName,
          email: newAdminEmail,
          password: newAdminPassword,
          role: newAdminRole,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to create KRA Admin");
        return;
      }
      toast.success(`Provisioned ${json.admin.email}`);
      if (json.totpEnrollment?.secret) {
        setNewAdminTotpSecret(json.totpEnrollment.secret);
      }
      setNewAdminName("");
      setNewAdminEmail("");
      setNewAdminPassword("");
      await fetchKraAdminData();
    } catch (err: any) {
      toast.error(err?.message || "Provisioning failed");
    }
  }

  if (loading && authenticated === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-950 text-stone-100 text-xs font-mono">
        Verifying Independent KRA Administration Session (kra-admin.akubrecah.com)...
      </div>
    );
  }

  // Independent KRA Admin Login Gate
  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-950 text-stone-100 p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-800 bg-stone-900 p-8 space-y-6">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#BA1A1A]/20 text-[#ff6b6b] text-[11px] font-mono font-bold uppercase">
              PRODUCT B · kra-admin.akubrecah.com
            </span>
            <h1 className="text-2xl font-bold tracking-tight">
              Independent KRA Portal Administration
            </h1>
            <p className="text-xs text-stone-400 leading-relaxed">
              Isolated administrative boundary for the Public KRA PIN Certificate Portal (<code className="font-mono">kra.akubrecah.com</code>). Requires dedicated KRA Administrator credentials and RFC 6238 TOTP MFA.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-300">KRA Admin Email</label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="kra-admin@akubrecah.com"
                className="w-full h-10 px-3 rounded-lg border border-stone-700 bg-stone-950 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-stone-300">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full h-10 px-3 rounded-lg border border-stone-700 bg-stone-950 text-xs text-white"
              />
            </div>
            {requiresMfa && (
              <div className="space-y-1">
                <label className="text-xs font-semibold text-amber-400">
                  6-Digit TOTP Authenticator Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={loginTotp}
                  onChange={(e) => setLoginTotp(e.target.value)}
                  placeholder="123456"
                  className="w-full h-10 px-3 rounded-lg border border-amber-500 bg-stone-950 text-sm font-mono tracking-widest text-white"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full h-10 rounded-lg bg-[#BA1A1A] hover:bg-[#a01616] text-white text-xs font-bold transition-colors"
            >
              {authSubmitting ? "Authenticating..." : "Sign In to KRA Admin"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const metrics = overview?.metrics || {};

  return (
    <div className="min-h-screen bg-stone-50 dark:bg-zinc-950 text-stone-900 dark:text-zinc-100 p-4 sm:p-6 lg:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded bg-[#BA1A1A]/10 text-[#BA1A1A] text-xs font-mono font-bold">
                PRODUCT B · kra-admin.akubrecah.com
              </span>
              <span className="px-2.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 text-xs font-mono">
                Public Fee: KES {overview?.pricing?.ordinaryCustomerPriceKes ?? 20} / download
              </span>
              <span className="px-2.5 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 text-xs font-mono">
                {adminUser?.email} ({adminUser?.role})
              </span>
            </div>
            <h1 className="text-2xl font-bold">
              Public KRA Certificate Service — Independent Administration
            </h1>
            <p className="text-xs text-stone-500">
              Audit PIN requests, generation &amp; download records, M-Pesa payments, failed callbacks, revenue reports, and TOTP-authorized administrator downloads.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={fetchKraAdminData}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-stone-200 dark:border-zinc-700 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </button>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-stone-900 text-white text-xs font-semibold"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <span className="text-[11px] text-stone-500">PIN Requests</span>
            <p className="text-xl font-bold mt-1">{metrics.totalCertificateRequests || 0}</p>
          </div>
          <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <span className="text-[11px] text-stone-500">Cert Downloads</span>
            <p className="text-xl font-bold mt-1">{metrics.totalDownloads || 0}</p>
          </div>
          <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <span className="text-[11px] text-stone-500">Verified Payments</span>
            <p className="text-xl font-bold mt-1 text-emerald-600">{metrics.completedPaymentsCount || 0}</p>
          </div>
          <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <span className="text-[11px] text-stone-500">Failed / Cancelled</span>
            <p className="text-xl font-bold mt-1 text-amber-600">{metrics.failedTransactionsCount || 0}</p>
          </div>
          <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <span className="text-[11px] text-stone-500">Total Revenue</span>
            <p className="text-xl font-bold mt-1">
              KES {Number(metrics.totalRevenueKes || 0).toLocaleString()}
            </p>
          </div>
          <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
            <span className="text-[11px] text-stone-500">Admin TOTP Downloads</span>
            <p className="text-xl font-bold mt-1">{metrics.adminDownloadsCount || 0}</p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-stone-200 dark:border-zinc-800 pb-3">
          {[
            { id: "requests", label: "PIN Search & Requests", icon: Search },
            { id: "downloads", label: "Generation & Downloads", icon: Download },
            { id: "payments", label: "Payment Records", icon: CreditCard },
            { id: "failed", label: "Failed Transactions", icon: AlertTriangle },
            { id: "customers", label: "Customers & Cyber Pass", icon: Users },
            { id: "revenue", label: "Revenue & KES 20 Pricing", icon: DollarSign },
            { id: "admin_download", label: "Admin Step-Up Download (TOTP)", icon: KeyRound },
            { id: "enterprise_api", label: "Enterprise API Links", icon: Link2 },
            { id: "administrators", label: "KRA Administrators", icon: ShieldCheck },
            { id: "email_security", label: "Email & Security Logs", icon: Activity },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as KraAdminTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[#BA1A1A] text-white"
                    : "bg-white dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 hover:bg-stone-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB: PIN REQUESTS */}
        {activeTab === "requests" && (
          <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
            <h2 className="text-sm font-bold mb-3">Certificate Requests &amp; PIN Search Records</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                    <th className="py-2 pr-3">Lookup Type</th>
                    <th className="py-2 pr-3">Resolved PIN</th>
                    <th className="py-2 pr-3">Taxpayer Name</th>
                    <th className="py-2 pr-3">Channel</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(overview?.certificateRequests || []).map((r: any) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-mono">{r.lookupType}</td>
                      <td className="py-2.5 pr-3 font-mono font-bold">{r.resolvedPin || r.maskedIdentifier}</td>
                      <td className="py-2.5 pr-3">{r.taxpayerName || "—"}</td>
                      <td className="py-2.5 pr-3 uppercase font-mono text-[11px]">{r.channel}</td>
                      <td className="py-2.5 pr-3">{r.status}</td>
                      <td className="py-2.5 text-stone-400">
                        {r.createdAt ? new Date(r.createdAt).toLocaleString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: DOWNLOAD RECORDS */}
        {activeTab === "downloads" && (
          <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
            <h2 className="text-sm font-bold mb-3">Certificate Generation &amp; Download Records</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                    <th className="py-2 pr-3">KRA PIN</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Amount Charged</th>
                    <th className="py-2 pr-3">M-Pesa Receipt</th>
                    <th className="py-2 pr-3">Redemption Status</th>
                    <th className="py-2">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(overview?.downloadRecords || []).map((d: any) => (
                    <tr key={d.id}>
                      <td className="py-2.5 pr-3 font-mono font-bold">{d.pin}</td>
                      <td className="py-2.5 pr-3">{d.downloadType}</td>
                      <td className="py-2.5 pr-3">KES {Number(d.amountCharged || 0).toLocaleString()}</td>
                      <td className="py-2.5 pr-3 font-mono">{d.mpesaReceipt || "—"}</td>
                      <td className="py-2.5 pr-3 font-mono">{d.redemptionStatus}</td>
                      <td className="py-2.5 text-stone-400">
                        {d.createdAt ? new Date(d.createdAt).toLocaleString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: PAYMENT RECORDS */}
        {activeTab === "payments" && (
          <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
            <h2 className="text-sm font-bold mb-3">Verified M-Pesa Payment Ledger</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                    <th className="py-2 pr-3">M-Pesa Receipt</th>
                    <th className="py-2 pr-3">KRA PIN</th>
                    <th className="py-2 pr-3">Amount (KES)</th>
                    <th className="py-2 pr-3">Channel</th>
                    <th className="py-2">Verified At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(overview?.paymentRecords || []).map((p: any) => (
                    <tr key={p.id}>
                      <td className="py-2.5 pr-3 font-mono font-bold text-emerald-700">
                        {p.mpesaReceiptNumber || p.reference}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{p.pin || "—"}</td>
                      <td className="py-2.5 pr-3 font-bold">KES {Number(p.amount).toLocaleString()}</td>
                      <td className="py-2.5 pr-3 uppercase font-mono">{p.channel}</td>
                      <td className="py-2.5 text-stone-400">
                        {p.createdAt ? new Date(p.createdAt).toLocaleString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: FAILED TRANSACTIONS */}
        {activeTab === "failed" && (
          <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
            <h2 className="text-sm font-bold mb-1">Failed, Cancelled &amp; Expired M-Pesa Transactions</h2>
            <p className="text-xs text-stone-500 mb-3">
              Per Section 4.2: Failed, pending, cancelled, or expired payments never unlock certificate downloads.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                    <th className="py-2 pr-3">Checkout ID</th>
                    <th className="py-2 pr-3">PIN</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Daraja Result</th>
                    <th className="py-2">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(overview?.failedTransactions || []).map((f: any) => (
                    <tr key={f.id}>
                      <td className="py-2.5 pr-3 font-mono">{f.checkoutRequestId}</td>
                      <td className="py-2.5 pr-3 font-mono">{f.pin || "—"}</td>
                      <td className="py-2.5 pr-3 font-bold text-amber-600">{f.status}</td>
                      <td className="py-2.5 pr-3">{f.resultDesc || "Not completed"}</td>
                      <td className="py-2.5 text-stone-400">
                        {f.createdAt ? new Date(f.createdAt).toLocaleString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: CUSTOMERS */}
        {activeTab === "customers" && (
          <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
            <h2 className="text-sm font-bold">Public KRA Portal Customers &amp; Cyber Cafe Subscribers</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                    <th className="py-2 pr-3">Email / Cafe</th>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Tier</th>
                    <th className="py-2">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(overview?.customers || []).map((u: any) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3 font-mono">{u.email}</td>
                      <td className="py-2.5 pr-3">
                        {[u.firstName, u.lastName].filter(Boolean).join(" ") || "Taxpayer"}
                      </td>
                      <td className="py-2.5 pr-3">Ordinary Customer (KES {overview?.pricing?.ordinaryCustomerPriceKes ?? 20})</td>
                      <td className="py-2.5 text-stone-400">
                        {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: REVENUE & CONFIGURABLE PRICING */}
        {activeTab === "revenue" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
              <h2 className="text-base font-bold">Public Certificate Service Fee Configuration</h2>
              <p className="text-xs text-stone-500 leading-relaxed">
                Default rule: <strong>Ordinary customer pays KES 20 per certificate download</strong> via server-verified M-Pesa. This is Akubrecah&apos;s service charge, not a KRA statutory fee. And it NEVER applies to the Private 10,000-Farmer Enterprise Platform.
              </p>
              <form onSubmit={handleUpdatePrice} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Ordinary Customer Download Price (KES)</label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    required
                    value={priceInputKes}
                    onChange={(e) => setPriceInputKes(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-sm font-bold"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPrice}
                  className="h-10 px-5 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold"
                >
                  {savingPrice ? "Updating..." : "Save Public Service Price"}
                </button>
              </form>
            </div>

            <div className="lg:col-span-6 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
              <h2 className="text-base font-bold">Revenue Summary (Product B Only)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-4 rounded-lg bg-stone-50 dark:bg-zinc-800">
                  <span className="text-xs text-stone-500">Today</span>
                  <p className="text-lg font-bold mt-1">
                    KES {Number(metrics.todayRevenueKes || 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-stone-50 dark:bg-zinc-800">
                  <span className="text-xs text-stone-500">Last 30 Days</span>
                  <p className="text-lg font-bold mt-1">
                    KES {Number(metrics.thirtyDayRevenueKes || 0).toLocaleString()}
                  </p>
                </div>
                <div className="p-4 rounded-lg bg-stone-50 dark:bg-zinc-800">
                  <span className="text-xs text-stone-500">Cumulative</span>
                  <p className="text-lg font-bold mt-1">
                    KES {Number(metrics.totalRevenueKes || 0).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: ADMIN STEP-UP CERTIFICATE DOWNLOAD (KES 0 WITH TOTP / ROTATING CODE) */}
        {activeTab === "admin_download" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#BA1A1A]" />
                <h2 className="text-base font-bold">Authorized Administrator Certificate Download</h2>
              </div>
              <p className="text-xs text-stone-500 leading-relaxed">
                Authorized KRA Administrators may download a certificate without the KES 20 charge only after passing live step-up verification (individual 6-digit TOTP or 15-minute single-use rotating code). 5 failed attempts trigger a 15-minute lockout.
              </p>

              <form onSubmit={handleStepUpAdminDownload} className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Target KRA PIN *</label>
                  <input
                    required
                    value={targetPin}
                    onChange={(e) => setTargetPin(e.target.value.toUpperCase())}
                    placeholder="A012345678B"
                    maxLength={11}
                    className="w-full h-10 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono uppercase"
                  />
                </div>

                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setStepUpMode("totp")}
                    className={`flex-1 py-2 rounded-lg font-semibold border ${
                      stepUpMode === "totp"
                        ? "border-[#BA1A1A] bg-[#BA1A1A]/10 text-[#BA1A1A]"
                        : "border-stone-200 dark:border-zinc-700"
                    }`}
                  >
                    Individual TOTP (Preferred)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStepUpMode("rotating")}
                    className={`flex-1 py-2 rounded-lg font-semibold border ${
                      stepUpMode === "rotating"
                        ? "border-[#BA1A1A] bg-[#BA1A1A]/10 text-[#BA1A1A]"
                        : "border-stone-200 dark:border-zinc-700"
                    }`}
                  >
                    One-Time Rotating Code
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">
                    {stepUpMode === "totp"
                      ? "6-Digit Authenticator TOTP Code *"
                      : "Rotating One-Time Download Code (KRA-ADM-XXXX-XXXX) *"}
                  </label>
                  <input
                    required
                    value={stepUpCode}
                    onChange={(e) => setStepUpCode(e.target.value)}
                    placeholder={stepUpMode === "totp" ? "123456" : "KRA-ADM-XXXX-XXXX"}
                    className="w-full h-10 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">Audit Reason *</label>
                  <input
                    required
                    value={stepUpReason}
                    onChange={(e) => setStepUpReason(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
                  />
                </div>

                <button
                  type="submit"
                  disabled={stepUpLoading}
                  className="w-full h-10 rounded-lg bg-[#BA1A1A] text-white text-xs font-bold"
                >
                  {stepUpLoading ? "Verifying & Generating PDF..." : "Verify TOTP & Download Certificate"}
                </button>
              </form>

              {/* Rotate backup one-time code */}
              <form
                onSubmit={handleRotateBackupCode}
                className="pt-4 border-t border-stone-200 dark:border-zinc-800 space-y-2"
              >
                <span className="text-xs font-bold block">Rotate One-Time Backup Code</span>
                <div className="flex gap-2">
                  <input
                    required
                    value={rotateTotpInput}
                    onChange={(e) => setRotateTotpInput(e.target.value)}
                    placeholder="Current 6-digit TOTP"
                    maxLength={6}
                    className="flex-1 h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 text-xs font-semibold"
                  >
                    Rotate Code
                  </button>
                </div>
                {rotatedCodePreview && (
                  <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 text-xs font-mono">
                    One-time code (valid 15m, shown once): <strong>{rotatedCodePreview}</strong>
                  </div>
                )}
              </form>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6">
              <h2 className="text-sm font-bold mb-3">Administrator Download Audit Log</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                      <th className="py-2 pr-3">Admin</th>
                      <th className="py-2 pr-3">Target PIN</th>
                      <th className="py-2 pr-3">Method</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">IP</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                    {(overview?.adminDownloadAudits || []).map((a: any) => (
                      <tr key={a.id}>
                        <td className="py-2.5 pr-3 font-mono">{a.adminEmail}</td>
                        <td className="py-2.5 pr-3 font-mono font-bold">{a.targetPin}</td>
                        <td className="py-2.5 pr-3 font-mono">{a.verificationMethod}</td>
                        <td className="py-2.5 pr-3 font-bold">{a.status}</td>
                        <td className="py-2.5 pr-3 font-mono text-stone-400">{a.ipAddress}</td>
                        <td className="py-2.5 text-stone-400">
                          {a.createdAt ? new Date(a.createdAt).toLocaleString() : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB: ENTERPRISE API LINKS (PARTNER ACTIVATION CONTROL PLANE) */}
        {activeTab === "enterprise_api" && (
          <div className="space-y-6">
            {issuedCredentials && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-amber-800 dark:text-amber-300">
                    One-Time Partner API Credentials (Copy to Farmers Enterprise .env Now)
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIssuedCredentials(null)}
                    className="text-xs font-semibold underline"
                  >
                    Dismiss
                  </button>
                </div>
                <pre className="p-3 rounded-lg bg-black/80 text-emerald-300 text-xs font-mono overflow-x-auto">
{`KRA_PORTAL_API_URL=https://kra.akubrecah.com
KRA_PORTAL_KEY_ID=${issuedCredentials.apiKeyId}
KRA_PORTAL_HMAC_SECRET=${issuedCredentials.hmacSecret}`}
                </pre>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleProvisionPartner}
                className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[#BA1A1A]" />
                  <h2 className="text-sm font-bold">Register / Update Enterprise API Link</h2>
                </div>
                <p className="text-xs text-stone-500 leading-relaxed">
                  Host and authorize standalone enterprise apps (e.g. Farmers Enterprise repo) to connect to{" "}
                  <code className="font-mono">kra.akubrecah.com/api/enterprise/v1/*</code> via HMAC-SHA256.
                </p>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Partner Code *</label>
                  <input
                    required
                    value={partnerCodeInput}
                    onChange={(e) => setPartnerCodeInput(e.target.value.toUpperCase())}
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono uppercase"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Organization / App Name *</label>
                  <input
                    required
                    value={partnerNameInput}
                    onChange={(e) => setPartnerNameInput(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Partner Portal URL</label>
                  <input
                    value={partnerPortalUrl}
                    onChange={(e) => setPartnerPortalUrl(e.target.value)}
                    placeholder="https://farmers.akubrecah.com"
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Activation Webhook URL</label>
                  <input
                    value={partnerWebhookUrl}
                    onChange={(e) => setPartnerWebhookUrl(e.target.value)}
                    placeholder="https://farmers.akubrecah.com/api/integrations/kra-portal/webhook"
                    className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Rate Limit / min</label>
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      value={partnerRateLimit}
                      onChange={(e) => setPartnerRateLimit(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">
                      TOTP Step-Up {adminUser?.totpEnabled ? "*" : "(Optional)"}
                    </label>
                    <input
                      value={partnerTotpCode}
                      onChange={(e) => setPartnerTotpCode(e.target.value)}
                      maxLength={6}
                      placeholder="6-digit TOTP"
                      className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={partnerSubmitting}
                  className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-bold"
                >
                  {partnerSubmitting ? "Saving..." : "Provision & Activate Enterprise Link"}
                </button>
              </form>

              <div className="lg:col-span-7 space-y-4">
                <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
                  <h2 className="text-sm font-bold">Linked Enterprise Applications</h2>
                  {enterprisePartners.length === 0 ? (
                    <p className="text-xs text-stone-500">
                      No enterprise partner links provisioned yet. Use the form on the left to issue credentials for Farmers Enterprise.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {enterprisePartners.map((p: any) => {
                        const isActive = p.status === "ACTIVE";
                        return (
                          <div
                            key={p.id}
                            className="p-4 rounded-lg border border-stone-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold">{p.name}</span>
                                <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-zinc-800 font-mono text-[11px]">
                                  {p.partnerCode}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                                    isActive
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                                      : "bg-amber-500/15 text-amber-700 dark:text-amber-400"
                                  }`}
                                >
                                  {p.status}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono text-stone-500">
                                Key ID: {p.apiKeyId} · Limit: {p.rateLimitPerMin}/min · Last Heartbeat:{" "}
                                {p.lastHeartbeatAt ? new Date(p.lastHeartbeatAt).toLocaleString() : "Never"}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={partnerSubmitting}
                                onClick={() =>
                                  handleTogglePartnerStatus(p.id, isActive ? "SUSPENDED" : "ACTIVE")
                                }
                                className={`h-8 px-3 rounded-lg text-xs font-semibold ${
                                  isActive
                                    ? "bg-amber-600 text-white"
                                    : "bg-emerald-700 text-white"
                                }`}
                              >
                                {isActive ? "Deactivate" : "Activate"}
                              </button>
                              <button
                                type="button"
                                disabled={partnerSubmitting}
                                onClick={() => handleRotatePartnerCredentials(p.id)}
                                className="h-8 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 text-xs font-semibold"
                              >
                                Rotate Keys
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
                  <h2 className="text-sm font-bold mb-3">Partner M2M API Audit Log (Masked)</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                          <th className="py-2 pr-3">Partner</th>
                          <th className="py-2 pr-3">Action</th>
                          <th className="py-2 pr-3">Target</th>
                          <th className="py-2 pr-3">Outcome</th>
                          <th className="py-2">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                        {enterpriseAudits.map((a: any) => (
                          <tr key={a.id}>
                            <td className="py-2 pr-3 font-mono">{a.partner?.partnerCode || "—"}</td>
                            <td className="py-2 pr-3 font-mono">{a.action}</td>
                            <td className="py-2 pr-3 font-mono">{a.maskedTarget || "—"}</td>
                            <td className="py-2 pr-3 font-bold">{a.outcome}</td>
                            <td className="py-2 text-stone-400">
                              {a.createdAt ? new Date(a.createdAt).toLocaleString() : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: KRA ADMINISTRATORS */}
        {activeTab === "administrators" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleCreateKraAdmin}
              className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
            >
              <h2 className="text-sm font-bold">Provision Independent KRA Administrator</h2>
              <input
                required
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Administrator Full Name *"
                className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
              />
              <input
                type="email"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="Administrator Email *"
                className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Initial Password (min 8 chars) *"
                className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
              />
              <select
                value={newAdminRole}
                onChange={(e) => setNewAdminRole(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
              >
                <option value="KRA Super Administrator">KRA Super Administrator</option>
                <option value="KRA Operations Admin">KRA Operations Admin</option>
                <option value="KRA Finance Auditor">KRA Finance Auditor</option>
                <option value="KRA Support Officer">KRA Support Officer</option>
              </select>
              <button
                type="submit"
                className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold"
              >
                Create KRA Administrator + Enroll TOTP
              </button>
              {newAdminTotpSecret && (
                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
                  <p className="font-bold">Enroll TOTP Secret Now (Shown Once):</p>
                  <p className="font-mono break-all">{newAdminTotpSecret}</p>
                </div>
              )}
            </form>

            <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
              <h2 className="text-sm font-bold mb-3">Independent KRA Admin Roster</h2>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-zinc-800 text-stone-500">
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2">TOTP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {adminsList.map((a: any) => (
                    <tr key={a.id}>
                      <td className="py-2.5 pr-3 font-semibold">{a.fullName}</td>
                      <td className="py-2.5 pr-3 font-mono">{a.email}</td>
                      <td className="py-2.5 pr-3">{a.role}</td>
                      <td className="py-2.5 text-emerald-600 font-semibold">
                        {a.totpEnabled ? "Enforced" : "Disabled"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB: EMAIL & SECURITY LOGS */}
        {activeTab === "email_security" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#BA1A1A]" />
                <span>Product B SMTP &amp; Email Identity</span>
              </h2>
              <div className="text-xs space-y-1.5">
                <p>
                  <strong>Status:</strong>{" "}
                  {overview?.emailSettings?.smtpConfigured ? "Configured" : "Awaiting Production Env"}
                </p>
                <p>
                  <strong>Host:</strong> <code className="font-mono">{overview?.emailSettings?.smtpHost}</code>
                </p>
                <p>
                  <strong>Sender:</strong> <code className="font-mono">{overview?.emailSettings?.smtpFrom}</code>
                </p>
                <p>
                  <strong>TLS Verification:</strong> Strict (<code className="font-mono">rejectUnauthorized: true</code>)
                </p>
              </div>
            </div>

            <div className="lg:col-span-8 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5">
              <h2 className="text-sm font-bold mb-3">KRA System Activity &amp; Security Logs</h2>
              <div className="space-y-2 max-h-96 overflow-y-auto text-xs font-mono">
                {(overview?.securityLogs || []).map((logItem: any) => (
                  <div
                    key={logItem.id}
                    className="p-2.5 rounded border border-stone-200 dark:border-zinc-800 flex items-start justify-between gap-3"
                  >
                    <div>
                      <span className="font-bold text-[#BA1A1A]">[{logItem.service}]</span>{" "}
                      <span>{logItem.message}</span>
                    </div>
                    <span className="text-stone-400 shrink-0">
                      {logItem.timestamp ? new Date(logItem.timestamp).toLocaleTimeString() : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
