"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Building2,
  Users,
  Briefcase,
  FileText,
  Receipt,
  Package,
  Megaphone,
  ShieldCheck,
  Plus,
  RefreshCw,
  CheckCircle2,
  Lock,
  Layers,
  TrendingUp,
} from "lucide-react";
import { toast } from "react-hot-toast";

type CrmTab =
  | "overview"
  | "customers"
  | "leads"
  | "catalogue"
  | "orders"
  | "quotations"
  | "invoices"
  | "announcements"
  | "staff"
  | "contracts";

export default function BusinessCrmAdminPage() {
  const [activeTab, setActiveTab] = useState<CrmTab>("overview");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [data, setData] = useState<any>(null);
  const [staffData, setStaffData] = useState<any>(null);

  // Quick-add form states
  const [custName, setCustName] = useState("");
  const [custCompany, setCustCompany] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custCategory, setCustCategory] = useState("corporate");

  const [leadName, setLeadName] = useState("");
  const [leadCompany, setLeadCompany] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadService, setLeadService] = useState("software_dev");
  const [leadValue, setLeadValue] = useState("45000");

  const [docCustomer, setDocCustomer] = useState("");
  const [docEmail, setDocEmail] = useState("");
  const [docService, setDocService] = useState("computer_printer");
  const [docSubtotal, setDocSubtotal] = useState("15000");
  const [docNotes, setDocNotes] = useState("");

  const [annTitle, setAnnTitle] = useState("");
  const [annSummary, setAnnSummary] = useState("");
  const [annCategory, setAnnCategory] = useState("company");

  const [staffEmail, setStaffEmail] = useState("");
  const [staffFullName, setStaffFullName] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole, setStaffRole] = useState("Business Administrator");
  const [staffEnableTotp, setStaffEnableTotp] = useState(true);
  const [provisionedTotp, setProvisionedTotp] = useState<{ secret: string; otpauthUri: string } | null>(null);

  const loadCrmData = useCallback(async () => {
    setLoading(true);
    try {
      const [crmRes, authRes] = await Promise.all([
        fetch("/api/admin/crm"),
        fetch("/api/admin/auth"),
      ]);
      if (crmRes.ok) {
        setData(await crmRes.json());
      }
      if (authRes.ok) {
        setStaffData(await authRes.json());
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to load Business CRM");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCrmData();
  }, [loadCrmData]);

  async function handleCreateEntity(entity: string, payload: Record<string, any>) {
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/crm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entity, ...payload }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || `Failed to create ${entity}`);
        return;
      }
      toast.success(`Saved ${entity} record`);
      await loadCrmData();
    } catch (err: any) {
      toast.error(err?.message || "Operation failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setProvisionedTotp(null);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_staff",
          email: staffEmail,
          fullName: staffFullName,
          password: staffPassword,
          role: staffRole,
          enableTotp: staffEnableTotp,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        toast.error(json.error || "Failed to provision staff user");
        return;
      }
      toast.success(`Provisioned ${json.staff.role}: ${json.staff.email}`);
      if (json.totpProvisioning) {
        setProvisionedTotp(json.totpProvisioning);
      }
      setStaffEmail("");
      setStaffFullName("");
      setStaffPassword("");
      await loadCrmData();
    } catch (err: any) {
      toast.error(err?.message || "Staff provisioning failed");
    } finally {
      setSubmitting(false);
    }
  }

  const summary = data?.summary || {
    totalCustomers: 0,
    totalLeads: 0,
    websiteInquiries: 0,
    activeOrders: 0,
    openQuotations: 0,
    totalInvoices: 0,
    totalPaidInvoicesKes: 0,
    openPipelineKes: 0,
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded bg-[#BA1A1A]/10 text-[#BA1A1A] text-xs font-mono font-bold uppercase">
              PRODUCT A · admin.akubrecah.com
            </span>
            <span className="px-2.5 py-0.5 rounded bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-mono">
              Zero Farmer PII / Isolated from Public KRA DB
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 dark:text-zinc-100">
            Akubrecah Business Operations, CRM &amp; Commercial Suite
          </h1>
          <p className="text-xs sm:text-sm text-stone-600 dark:text-zinc-400">
            Manage customers, leads, service catalogue, orders, quotations, commercial invoices, announcements, staff RBAC, and high-level enterprise contract status.
          </p>
        </div>
        <button
          onClick={loadCrmData}
          disabled={loading}
          className="inline-flex items-center gap-2 h-10 px-4 rounded-lg border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-800 text-xs font-semibold hover:bg-stone-100 transition-colors shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh Suite</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-stone-200 dark:border-zinc-800 pb-3">
        {[
          { id: "overview", label: "Business Overview", icon: TrendingUp },
          { id: "customers", label: "Customers", icon: Users },
          { id: "leads", label: "Leads & CRM", icon: Briefcase },
          { id: "catalogue", label: "Service Catalogue", icon: Package },
          { id: "orders", label: "Orders", icon: Layers },
          { id: "quotations", label: "Quotations", icon: FileText },
          { id: "invoices", label: "Invoices", icon: Receipt },
          { id: "announcements", label: "Announcements", icon: Megaphone },
          { id: "staff", label: "Staff & RBAC", icon: ShieldCheck },
          { id: "contracts", label: "Enterprise Contracts (Commercial)", icon: Building2 },
        ].map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id as CrmTab)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? "bg-[#BA1A1A] text-white"
                  : "bg-white dark:bg-zinc-900 text-stone-700 dark:text-zinc-300 border border-stone-200 dark:border-zinc-800 hover:bg-stone-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-xs text-stone-500">CRM Customers</span>
          <p className="text-2xl font-bold mt-1">{summary.totalCustomers}</p>
          <span className="text-[11px] text-stone-400">Active accounts</span>
        </div>
        <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-xs text-stone-500">Leads &amp; Inquiries</span>
          <p className="text-2xl font-bold mt-1">{summary.totalLeads + summary.websiteInquiries}</p>
          <span className="text-[11px] text-emerald-600">
            Pipeline: KES {Number(summary.openPipelineKes || 0).toLocaleString()}
          </span>
        </div>
        <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-xs text-stone-500">Orders &amp; Quotations</span>
          <p className="text-2xl font-bold mt-1">
            {summary.activeOrders} / {summary.openQuotations}
          </p>
          <span className="text-[11px] text-stone-400">Active orders / Open quotes</span>
        </div>
        <div className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
          <span className="text-xs text-stone-500">Invoiced Revenue (Paid)</span>
          <p className="text-2xl font-bold mt-1">
            KES {Number(summary.totalPaidInvoicesKes || 0).toLocaleString()}
          </p>
          <span className="text-[11px] text-stone-400">{summary.totalInvoices} commercial invoices</span>
        </div>
      </div>

      {/* TAB: OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <h2 className="text-base font-bold">Core Service Divisions (Product A)</h2>
            <div className="divide-y divide-stone-200 dark:divide-zinc-800">
              {(data?.catalogue || []).map((item: any) => (
                <div key={item.code} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-mono text-[#BA1A1A] font-bold">{item.code}</span>
                    <p className="text-sm font-semibold">{item.name}</p>
                    <p className="text-xs text-stone-500">{item.description}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs font-bold">
                      KES {Number(item.basePriceKes).toLocaleString()}
                    </span>
                    <p className="text-[10px] text-stone-400">{item.billingUnit}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-[#BA1A1A]" />
              <h2 className="text-base font-bold">Data &amp; Domain Isolation Boundary</h2>
            </div>
            <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">
              This Main Business Administration console (<code className="font-mono">admin.akubrecah.com</code>) manages Akubrecah&apos;s agency, IT hardware, software, branding, printing, and eCitizen support operations.
            </p>
            <ul className="space-y-2 text-xs text-stone-600 dark:text-zinc-400">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Public KRA Certificate Service</strong> is administered separately at{" "}
                  <code className="font-mono">kra-admin.akubrecah.com</code>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Private 10,000-Farmer Enterprise Platform</strong> is isolated at{" "}
                  <code className="font-mono">farmers.akubrecah.com</code> and{" "}
                  <code className="font-mono">farmers-admin.akubrecah.com</code>. Only commercial contract summaries are visible here.
                </span>
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* TAB: CUSTOMERS */}
      {activeTab === "customers" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateEntity("customer", {
                name: custName,
                companyName: custCompany,
                email: custEmail,
                phone: custPhone,
                category: custCategory,
              });
              setCustName("");
              setCustCompany("");
              setCustEmail("");
              setCustPhone("");
            }}
            className="lg:col-span-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Plus className="h-4 w-4 text-[#BA1A1A]" />
              <span>Register Business Customer</span>
            </h2>
            <input
              required
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="Contact Full Name *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              value={custCompany}
              onChange={(e) => setCustCompany(e.target.value)}
              placeholder="Company / Organization"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="email"
              value={custEmail}
              onChange={(e) => setCustEmail(e.target.value)}
              placeholder="Email Address"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              value={custPhone}
              onChange={(e) => setCustPhone(e.target.value)}
              placeholder="Phone Number"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <select
              value={custCategory}
              onChange={(e) => setCustCategory(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              <option value="corporate">Corporate Client</option>
              <option value="sme">SME / Retail Business</option>
              <option value="institution">Institution / NGO</option>
              <option value="individual">Individual Walk-In</option>
            </select>
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold hover:bg-[#BA1A1A]/90"
            >
              {submitting ? "Saving..." : "Save Customer"}
            </button>
          </form>

          <div className="lg:col-span-8 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
            <h2 className="text-sm font-bold mb-3">Customer Directory</h2>
            <div className="overflow-hidden rounded-2xl border border-outline-variant">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-separate border-spacing-0">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant text-on-surface-variant">
                      <th className="py-3 px-3">Code</th>
                      <th className="py-3 px-3">Name / Company</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Contact</th>
                      <th className="py-3 px-3">Status</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(data?.customers || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-stone-400">
                        No customers recorded yet. Use the form to add your first customer.
                      </td>
                    </tr>
                  ) : (
                    (data?.customers || []).map((c: any) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 font-mono font-semibold">{c.customerCode}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold">{c.name}</div>
                          {c.companyName && <div className="text-[11px] text-stone-400">{c.companyName}</div>}
                        </td>
                        <td className="py-2.5 pr-3 capitalize">{c.category}</td>
                        <td className="py-2.5 pr-3">{c.email || c.phone || "—"}</td>
                        <td className="py-2.5">
                          <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 text-[11px] font-semibold">
                            {c.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: LEADS */}
      {activeTab === "leads" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateEntity("lead", {
                name: leadName,
                company: leadCompany,
                phone: leadPhone,
                serviceCategory: leadService,
                estimatedValue: Number(leadValue || 0),
              });
              setLeadName("");
              setLeadCompany("");
              setLeadPhone("");
            }}
            className="lg:col-span-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold">Capture Sales Lead</h2>
            <input
              required
              value={leadName}
              onChange={(e) => setLeadName(e.target.value)}
              placeholder="Prospect Name *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              value={leadCompany}
              onChange={(e) => setLeadCompany(e.target.value)}
              placeholder="Organization"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              value={leadPhone}
              onChange={(e) => setLeadPhone(e.target.value)}
              placeholder="Phone / WhatsApp"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <select
              value={leadService}
              onChange={(e) => setLeadService(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              <option value="computer_printer">Computer &amp; Printer Services</option>
              <option value="software_dev">Custom Software Development</option>
              <option value="software_install">Software Installation</option>
              <option value="branding_design">Branding &amp; Graphic Design</option>
              <option value="printing">Commercial Printing</option>
              <option value="ecitizen">eCitizen Assistance</option>
            </select>
            <input
              type="number"
              value={leadValue}
              onChange={(e) => setLeadValue(e.target.value)}
              placeholder="Estimated Deal Value (KES)"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold"
            >
              Add to CRM Pipeline
            </button>
          </form>

          <div className="lg:col-span-8 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
            <h2 className="text-sm font-bold mb-3">Sales &amp; Lead Generation Pipeline</h2>
            <div className="overflow-hidden rounded-2xl border border-outline-variant">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-separate border-spacing-0">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant text-on-surface-variant">
                      <th className="py-3 px-3">Prospect</th>
                      <th className="py-3 px-3">Service Vertical</th>
                      <th className="py-3 px-3">Stage</th>
                      <th className="py-3 px-3">Est. Value</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(data?.leads || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-stone-400">
                        No CRM leads recorded yet.
                      </td>
                    </tr>
                  ) : (
                    (data?.leads || []).map((l: any) => (
                      <tr key={l.id}>
                        <td className="py-2.5 pr-3 font-semibold">
                          {l.name} {l.company ? `(${l.company})` : ""}
                        </td>
                        <td className="py-2.5 pr-3">{l.serviceCategory}</td>
                        <td className="py-2.5 pr-3 uppercase font-mono text-[11px]">{l.stage}</td>
                        <td className="py-2.5 font-semibold">
                          KES {Number(l.estimatedValue || 0).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: CATALOGUE */}
      {activeTab === "catalogue" && (
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
          <h2 className="text-base font-bold">Official Akubrecah Service Catalogue</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(data?.catalogue || []).map((srv: any) => (
              <div
                key={srv.code}
                className="p-4 rounded-xl border border-stone-200 dark:border-zinc-800 space-y-2"
              >
                <span className="text-[11px] font-mono font-bold text-[#BA1A1A]">{srv.code}</span>
                <h3 className="text-sm font-bold">{srv.name}</h3>
                <p className="text-xs text-stone-500">{srv.description}</p>
                <div className="pt-2 border-t border-stone-100 dark:border-zinc-800 flex items-center justify-between text-xs">
                  <span className="font-bold">From KES {Number(srv.basePriceKes).toLocaleString()}</span>
                  <span className="text-stone-400">{srv.billingUnit}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TABS: ORDERS / QUOTATIONS / INVOICES */}
      {(activeTab === "orders" || activeTab === "quotations" || activeTab === "invoices") && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const entityType =
                activeTab === "orders"
                  ? "order"
                  : activeTab === "quotations"
                    ? "quotation"
                    : "invoice";
              handleCreateEntity(entityType, {
                customerName: docCustomer,
                customerEmail: docEmail,
                serviceCategory: docService,
                subtotal: Number(docSubtotal || 0),
                notes: docNotes,
              });
              setDocCustomer("");
              setDocEmail("");
              setDocNotes("");
            }}
            className="lg:col-span-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold capitalize">
              Create {activeTab.slice(0, -1)} (16% VAT Auto-Calculated)
            </h2>
            <input
              required
              value={docCustomer}
              onChange={(e) => setDocCustomer(e.target.value)}
              placeholder="Customer / Organization Name *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="email"
              value={docEmail}
              onChange={(e) => setDocEmail(e.target.value)}
              placeholder="Customer Email"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <select
              value={docService}
              onChange={(e) => setDocService(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              <option value="computer_printer">Computer &amp; Printer Services</option>
              <option value="software_dev">Software Development</option>
              <option value="software_install">Software Installation</option>
              <option value="branding_design">Branding &amp; Graphic Design</option>
              <option value="printing">Printing Services</option>
              <option value="ecitizen">eCitizen Assistance</option>
            </select>
            <input
              type="number"
              required
              value={docSubtotal}
              onChange={(e) => setDocSubtotal(e.target.value)}
              placeholder="Net Subtotal (KES)"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <textarea
              value={docNotes}
              onChange={(e) => setDocNotes(e.target.value)}
              placeholder="Line items / scope notes"
              rows={3}
              className="w-full p-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold"
            >
              Generate {activeTab.slice(0, -1)}
            </button>
          </form>

          <div className="lg:col-span-8 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
            <h2 className="text-sm font-bold mb-3 capitalize">{activeTab} Ledger</h2>
            <div className="overflow-hidden rounded-2xl border border-outline-variant">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-separate border-spacing-0">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant text-on-surface-variant">
                      <th className="py-3 px-3">Reference</th>
                      <th className="py-3 px-3">Customer</th>
                      <th className="py-3 px-3">Subtotal</th>
                      <th className="py-3 px-3">VAT (16%)</th>
                      <th className="py-3 px-3">Total (KES)</th>
                      <th className="py-3 px-3">Status</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(data?.[activeTab] || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-stone-400">
                        No {activeTab} recorded yet.
                      </td>
                    </tr>
                  ) : (
                    (data?.[activeTab] || []).map((row: any) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold">
                          {row.orderNumber || row.quoteNumber || row.invoiceNumber}
                        </td>
                        <td className="py-2.5 pr-3">{row.customerName}</td>
                        <td className="py-2.5 pr-3">{Number(row.subtotal).toLocaleString()}</td>
                        <td className="py-2.5 pr-3">{Number(row.taxAmount).toLocaleString()}</td>
                        <td className="py-2.5 pr-3 font-bold">{Number(row.totalAmount).toLocaleString()}</td>
                        <td className="py-2.5 uppercase font-mono text-[11px]">{row.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ANNOUNCEMENTS */}
      {activeTab === "announcements" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCreateEntity("announcement", {
                title: annTitle,
                summary: annSummary,
                category: annCategory,
              });
              setAnnTitle("");
              setAnnSummary("");
            }}
            className="lg:col-span-4 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold">Publish Website Announcement</h2>
            <input
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Announcement Headline *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <select
              value={annCategory}
              onChange={(e) => setAnnCategory(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              <option value="company">Company Update</option>
              <option value="service">New Business Service</option>
              <option value="notice">Customer Notice</option>
            </select>
            <textarea
              required
              value={annSummary}
              onChange={(e) => setAnnSummary(e.target.value)}
              placeholder="Announcement details..."
              rows={4}
              className="w-full p-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold"
            >
              Publish Announcement
            </button>
          </form>

          <div className="lg:col-span-8 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
            <h2 className="text-sm font-bold">Active Business Announcements</h2>
            {(data?.announcements || []).length === 0 ? (
              <p className="text-xs text-stone-400 py-4">No announcements published yet.</p>
            ) : (
              (data?.announcements || []).map((a: any) => (
                <div key={a.id} className="p-3.5 rounded-lg border border-stone-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">{a.title}</span>
                    <span className="text-[10px] font-mono uppercase text-[#BA1A1A]">{a.category}</span>
                  </div>
                  <p className="text-xs text-stone-500 mt-1">{a.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: STAFF & RBAC */}
      {activeTab === "staff" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateStaff}
            className="lg:col-span-5 rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3"
          >
            <h2 className="text-sm font-bold">Provision Product A Business Staff Account</h2>
            <p className="text-[11px] text-stone-500">
              Scoped strictly to <code className="font-mono">admin.akubrecah.com</code>. Does not grant access to{" "}
              <code className="font-mono">kra-admin</code> or <code className="font-mono">farmers-admin</code>.
            </p>
            <input
              required
              value={staffFullName}
              onChange={(e) => setStaffFullName(e.target.value)}
              placeholder="Staff Full Name *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="email"
              required
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="Staff Email *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <input
              type="password"
              required
              minLength={8}
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              placeholder="Initial Password (min 8 chars) *"
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-transparent text-xs"
            />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-stone-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              <option value="Platform Owner">Platform Owner</option>
              <option value="Main Super Administrator">Main Super Administrator</option>
              <option value="Business Administrator">Business Administrator</option>
              <option value="Sales Manager">Sales Manager</option>
              <option value="Content Editor">Content Editor</option>
              <option value="Customer Support">Customer Support</option>
              <option value="Finance Officer">Finance Officer</option>
            </select>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={staffEnableTotp}
                onChange={(e) => setStaffEnableTotp(e.target.checked)}
              />
              <span>Enforce RFC 6238 TOTP Authenticator MFA</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-lg bg-[#BA1A1A] text-white text-xs font-semibold"
            >
              Provision Staff Account
            </button>

            {provisionedTotp && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
                <p className="font-bold text-amber-800 dark:text-amber-300">
                  Save TOTP Secret Now (Shown Once):
                </p>
                <p className="font-mono break-all text-[11px]">{provisionedTotp.secret}</p>
              </div>
            )}
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-outline-variant bg-surface-container-lowest p-5">
            <h2 className="text-sm font-bold mb-3">Business Staff Roster &amp; RBAC</h2>
            <div className="overflow-hidden rounded-2xl border border-outline-variant">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-separate border-spacing-0">
                  <thead>
                    <tr className="bg-surface-container-low border-b border-outline-variant text-on-surface-variant">
                      <th className="py-3 px-3">Name</th>
                      <th className="py-3 px-3">Email</th>
                      <th className="py-3 px-3">Role</th>
                      <th className="py-3 px-3">MFA</th>
                    </tr>
                  </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-zinc-800">
                  {(staffData?.staff || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-stone-400">
                        No dedicated staff rows provisioned yet. Active session: {staffData?.caller?.email} ({staffData?.caller?.role})
                      </td>
                    </tr>
                  ) : (
                    (staffData?.staff || []).map((s: any) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 font-semibold">{s.fullName}</td>
                        <td className="py-2.5 pr-3 font-mono">{s.email}</td>
                        <td className="py-2.5 pr-3">{s.role}</td>
                        <td className="py-2.5">{s.totpEnabled ? "TOTP Active" : "Password"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB: ENTERPRISE CONTRACTS (COMMERCIAL SUMMARY ONLY — ZERO FARMER PII) */}
      {activeTab === "contracts" && (
        <div className="rounded-xl border border-stone-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-200 dark:border-zinc-800 pb-4">
            <div>
              <h2 className="text-base font-bold">
                Commissioned Enterprise Contracts (Commercial Status Only)
              </h2>
              <p className="text-xs text-stone-500">
                Per Section 3.2 &amp; 10: Displays non-sensitive commercial contract milestones without exposing underlying client farmer databases or KRA PIN records.
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 text-xs font-mono font-semibold">
              PII Firewall Enforced
            </span>
          </div>

          {(data?.enterpriseContracts || []).map((c: any) => (
            <div
              key={c.contractCode}
              className="p-5 rounded-xl border border-stone-200 dark:border-zinc-800 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-mono font-bold text-[#BA1A1A]">{c.contractCode}</span>
                  <h3 className="text-lg font-bold">{c.projectTitle}</h3>
                  <p className="text-xs text-stone-500">{c.clientDisplayName}</p>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded bg-emerald-500/10 text-emerald-700 text-xs font-bold uppercase">
                    {c.contractStatus}
                  </span>
                  <p className="text-[11px] font-mono text-stone-400 mt-1">
                    Isolated Host: {c.dedicatedDomain}
                  </p>
                </div>
              </div>

              <p className="text-xs text-stone-600 dark:text-zinc-400 leading-relaxed">{c.scopeSummary}</p>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-zinc-800/60">
                  <span className="text-[11px] text-stone-500">Contracted Farmer Capacity</span>
                  <p className="text-base font-bold">{Number(c.farmerTargetCount).toLocaleString()} Farmers</p>
                </div>
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-zinc-800/60">
                  <span className="text-[11px] text-stone-500">Integration Fee</span>
                  <p className="text-base font-bold">KES {Number(c.integrationFeeKes).toLocaleString()}</p>
                </div>
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-zinc-800/60">
                  <span className="text-[11px] text-stone-500">Recurring Maintenance</span>
                  <p className="text-base font-bold">KES {Number(c.recurringMaintenanceKes).toLocaleString()}/mo</p>
                </div>
                <div className="p-3 rounded-lg bg-stone-50 dark:bg-zinc-800/60">
                  <span className="text-[11px] text-stone-500">Billing Model</span>
                  <p className="text-xs font-bold text-emerald-700">Buyer-Borne (KES 0 Farmer Charge)</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
