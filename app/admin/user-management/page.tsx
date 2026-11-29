"use client";

import { useState, useEffect, useCallback } from "react";
import { Users, Plus, ShieldCheck, RefreshCw } from "lucide-react";

interface StaffUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  totpEnabled: boolean;
  lastLogin: string;
  initials: string;
}

const BUSINESS_ROLES = [
  "Platform Owner",
  "Main Super Administrator",
  "Business Administrator",
  "Sales Manager",
  "Content Editor",
  "Customer Support",
  "Finance Officer",
];

export default function BusinessStaffManagementPage() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("All Roles");
  const [toast, setToast] = useState<string | null>(null);

  // Create Staff form
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("Business Administrator");
  const [submitting, setSubmitting] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const fetchStaff = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(data.error || "Failed to load Business Admin staff accounts.");
        return;
      }
      setUsers(data.users || []);
    } catch {
      notify("Network error loading staff accounts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_staff",
          fullName,
          email,
          password,
          role,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(data.error || "Failed to provision staff account.");
        return;
      }
      setFullName("");
      setEmail("");
      setPassword("");
      notify(`Provisioned staff account for ${data.staff?.email}`);
      await fetchStaff();
    } catch {
      notify("Failed to create staff account.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(staff: StaffUser) {
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: staff.id,
          isActive: staff.status !== "Active",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(data.error || "Failed to update staff status.");
        return;
      }
      notify(`${staff.email} updated.`);
      await fetchStaff();
    } catch {
      notify("Error updating staff status.");
    }
  }

  const filtered = users.filter((u) => {
    const matchesSearch =
      !search.trim() ||
      u.name.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase());
    const matchesRole = roleFilter === "All Roles" || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-on-surface flex items-center gap-2">
            <Users className="w-6 h-6 text-primary" />
            <span>Business Staff Accounts</span>
          </h1>
          <p className="text-xs text-on-surface-variant mt-1">
            Manage first-party staff credentials for admin.akubrecah.com (isolated from KRA Customer Portal users).
          </p>
        </div>
        <button
          type="button"
          onClick={fetchStaff}
          className="h-9 px-3.5 rounded-lg border border-outline-variant bg-surface text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {toast && (
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 text-xs font-semibold text-primary">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Create Staff Form */}
        <form
          onSubmit={handleCreateStaff}
          className="lg:col-span-4 rounded-xl border border-outline-variant bg-surface p-5 space-y-3 h-fit"
        >
          <div className="flex items-center gap-2 pb-2 border-b border-outline-variant/60">
            <Plus className="w-4 h-4 text-primary" />
            <h2 className="text-sm font-bold text-on-surface">Provision Staff Account</h2>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Full Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Jane Doe"
              className="w-full h-9 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Staff Email *</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@akubrecah.com"
              className="w-full h-9 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars) *</label>
            <input
              required
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Strong password"
              className="w-full h-9 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Business Role *</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs"
            >
              {BUSINESS_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-9 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary/90 cursor-pointer disabled:opacity-50"
          >
            {submitting ? "Provisioning..." : "Create Business Staff"}
          </button>
        </form>

        {/* Staff Directory */}
        <div className="lg:col-span-8 rounded-xl border border-outline-variant bg-surface p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by staff name or email..."
              className="flex-1 h-9 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-9 px-3 rounded-lg border border-outline-variant bg-surface-container-lowest text-xs"
            >
              <option value="All Roles">All Roles</option>
              {BUSINESS_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-hidden rounded-2xl border border-outline-variant bg-surface-container-lowest">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-separate border-spacing-0">
                <thead>
                  <tr className="bg-surface-container-low border-b border-outline-variant text-on-surface-variant">
                    <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Staff Member</th>
                    <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Role</th>
                    <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Status</th>
                    <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px]">Last Login</th>
                    <th className="py-3 px-4 font-bold uppercase tracking-wider text-[11px] text-right">Action</th>
                  </tr>
                </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-on-surface-variant">
                      Loading Business Staff directory...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-on-surface-variant">
                      No staff accounts match your filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-on-surface">{u.name}</p>
                        <p className="font-mono text-[11px] text-on-surface-variant">{u.email}</p>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                          {u.role}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            u.status === "Active"
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                              : "bg-red-500/15 text-red-700 dark:text-red-400"
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-on-surface-variant">{u.lastLogin}</td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleActive(u)}
                          className="h-7 px-2.5 rounded border border-outline-variant text-[11px] font-semibold hover:bg-surface-container cursor-pointer"
                        >
                          {u.status === "Active" ? "Suspend" : "Activate"}
                        </button>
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
    </div>
  );
}
