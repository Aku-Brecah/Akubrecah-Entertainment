'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ShieldAlert,
  UserPlus,
  KeyRound,
  Activity,
  Mail,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import type { EnterpriseClientBranding } from '../lib/client-branding';
import type { EnterpriseActor } from '../lib/auth';

interface AdminWorkbenchProps {
  brand: EnterpriseClientBranding;
  actor: EnterpriseActor;
  etimsEnvironment: string;
  etimsChannel: string;
}

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  role: string;
  adminScope: string;
  totpEnabled: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
}

interface InviteRow {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string;
  role: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
}

interface GrantRow {
  id: string;
  scope: string;
  reason: string;
  expiresAt: string;
  revokedAt: string | null;
  grantee: { id: string; email: string; fullName: string };
  approvedBy: { email: string };
}

interface AuditRow {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  resource: string;
  resourceId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export function AdminWorkbench({
  brand,
  actor,
  etimsEnvironment,
  etimsChannel,
}: AdminWorkbenchProps) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [inviteForm, setInviteForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'CLIENT_FIELD_OFFICER',
  });
  const [createdInvite, setCreatedInvite] = useState<{
    inviteUrl: string;
    inviteToken: string;
    otpCode: string;
  } | null>(null);

  const [grantForm, setGrantForm] = useState({
    granteeUserId: '',
    scope: 'FARMER_PII_READ',
    reason: '',
    durationHours: '4',
  });

  const [testEmail, setTestEmail] = useState(actor.email);

  const loadAll = useCallback(async () => {
    const [uRes, gRes, aRes, tRes] = await Promise.all([
      fetch('/api/admin/users'),
      fetch('/api/admin/support-grants'),
      fetch('/api/admin/audit-logs?limit=40'),
      fetch('/api/auth/totp'),
    ]);
    if (uRes.ok) {
      const j = await uRes.json();
      setUsers(j.users || []);
      setInvites(j.invites || []);
    }
    if (gRes.ok) {
      const j = await gRes.json();
      setGrants(j.grants || []);
    }
    if (aRes.ok) {
      const j = await aRes.json();
      setAuditLogs(j.logs || []);
    }
    if (tRes.ok) {
      const j = await tRes.json();
      setTotpEnabled(Boolean(j.totpEnabled));
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function handleInviteUser(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setCreatedInvite(null);
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(inviteForm),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setNotice({ type: 'err', text: json.error || 'Could not create invitation.' });
      return;
    }
    setCreatedInvite({
      inviteUrl: json.inviteUrl,
      inviteToken: json.inviteToken,
      otpCode: json.otpCode,
    });
    setNotice({ type: 'ok', text: 'Expiring invitation & 6-digit OTP created. Share via secure channel.' });
    setInviteForm({ fullName: '', email: '', phone: '', role: 'CLIENT_FIELD_OFFICER' });
    await loadAll();
  }

  async function handleCreateGrant(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const res = await fetch('/api/admin/support-grants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...grantForm,
        durationHours: Number(grantForm.durationHours),
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setNotice({ type: 'err', text: json.error || 'Could not approve support grant.' });
      return;
    }
    setNotice({ type: 'ok', text: 'Time-boxed Support Access Grant approved and audit-logged.' });
    setGrantForm({ granteeUserId: '', scope: 'FARMER_PII_READ', reason: '', durationHours: '4' });
    await loadAll();
  }

  async function handleRevokeGrant(grantId: string) {
    const res = await fetch('/api/admin/support-grants', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grantId }),
    });
    if (res.ok) {
      setNotice({ type: 'ok', text: 'Support Access Grant revoked immediately.' });
      await loadAll();
    }
  }

  async function handleStartTotpEnroll() {
    const res = await fetch('/api/auth/totp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'enroll' }),
    });
    const json = await res.json();
    if (res.ok && json.success) {
      setTotpSetup({ secret: json.secret, otpauthUri: json.otpauthUri });
    }
  }

  async function handleConfirmTotp(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/auth/totp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'confirm', code: totpCode }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setNotice({ type: 'err', text: json.error || 'Invalid TOTP code.' });
      return;
    }
    setTotpEnabled(true);
    setTotpSetup(null);
    setTotpCode('');
    setNotice({ type: 'ok', text: 'TOTP MFA enabled on your enterprise admin account.' });
  }

  async function handleTestSmtp(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/admin/smtp-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel: 'EMAIL', recipient: testEmail }),
    });
    const json = await res.json();
    setNotice({
      type: json.success ? 'ok' : 'err',
      text: json.success ? `Test email sent to ${testEmail}.` : json.error || 'SMTP test failed.',
    });
  }

  async function handleLogout() {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    window.location.href = '/login?surface=admin';
  }

  const akubrecahAdmins = users.filter((u) => u.role === 'AKUBRECAH_PROJECT_ADMIN' && u.isActive);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <header className="bg-slate-950 text-slate-50 rounded-xl p-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold text-red-400 tracking-wide mb-1">
            PRODUCT C ADMINISTRATION · farmers-admin.akubrecah.com
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            Dual-Scope Enterprise Administration — {brand.organizationName}
          </h1>
          <p className="text-xs text-slate-300 mt-1">
            Signed in as <strong>{actor.fullName}</strong> ({actor.role}) · Data Controller: {brand.dataControllerName} · Data Processor: {brand.dataProcessorName}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white inline-flex items-center"
          >
            Client Portal
          </Link>
          <button
            onClick={handleLogout}
            className="h-9 px-3 rounded-lg bg-[#BA1A1A] hover:bg-[#9C1414] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* SCOPE A: CLIENT ORG ADMIN — INVITES & USERS */}
        <section
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
          style={{ borderTop: `4px solid ${brand.primaryColor}` }}
        >
          <div className="text-[11px] font-bold text-emerald-900">
            SCOPE A · CLIENT ORGANIZATION ADMINISTRATOR
          </div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#14532D]" /> Invite Enterprise Personnel
          </h2>

          {actor.role === 'CLIENT_ORG_ADMIN' ? (
            <form onSubmit={handleInviteUser} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  placeholder="Full Name"
                  value={inviteForm.fullName}
                  onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  required
                  type="email"
                  placeholder="Work Email"
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  placeholder="Phone (+254...)"
                  value={inviteForm.phone}
                  onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
                />
                <select
                  value={inviteForm.role}
                  onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="CLIENT_FIELD_OFFICER">Field Officer</option>
                  <option value="CLIENT_PROCUREMENT_OFFICER">Procurement Officer</option>
                  <option value="CLIENT_FINANCE_OFFICER">Finance Officer (No Identity PII)</option>
                  <option value="CLIENT_COMPLIANCE_OFFICER">Compliance Officer</option>
                  <option value="AUTHORIZED_AUDITOR">Authorized Auditor</option>
                  <option value="CLIENT_ORG_ADMIN">Client Org Admin</option>
                </select>
              </div>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-xs font-semibold cursor-pointer"
              >
                Generate Expiring Invite + OTP
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-500">
              Only Client Organization Administrators may provision or invite client personnel.
            </p>
          )}

          {createdInvite && (
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs space-y-1 font-mono-tabular">
              <div className="font-sans font-bold text-emerald-950">One-Time Invitation Credentials</div>
              <div>Token: {createdInvite.inviteToken}</div>
              <div>6-Digit OTP: {createdInvite.otpCode}</div>
              <div className="break-all">Link: {createdInvite.inviteUrl}</div>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100">
            <h3 className="text-xs font-bold text-slate-700 mb-2">
              Provisioned Users ({users.length}) · Pending Invites ({invites.filter((i) => !i.acceptedAt && !i.revokedAt).length})
            </h3>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {users.map((u) => (
                <div
                  key={u.id}
                  className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 border border-slate-100"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{u.fullName}</div>
                    <div className="text-[11px] text-slate-500">
                      {u.email} · {u.role}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                      u.isActive ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'
                    }`}
                  >
                    {u.isActive ? 'ACTIVE' : 'DISABLED'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SCOPE B & PII SUPPORT ACCESS GOVERNANCE */}
        <section
          className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
          style={{ borderTop: `4px solid ${brand.accentColor}` }}
        >
          <div className="text-[11px] font-bold text-[#BA1A1A]">
            SCOPE B · AKUBRECAH OPS &amp; TIME-BOXED PII SUPPORT GRANTS
          </div>
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-950 flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>PII Guardrail:</strong> Akubrecah Project Admins have zero default access to unmasked farmer PII. Unmasked access requires a Client Org Admin-approved expiring grant below.
            </span>
          </div>

          {actor.role === 'CLIENT_ORG_ADMIN' && (
            <form onSubmit={handleCreateGrant} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <select
                  required
                  value={grantForm.granteeUserId}
                  onChange={(e) => setGrantForm({ ...grantForm, granteeUserId: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="">Select Akubrecah Project Admin...</option>
                  {akubrecahAdmins.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.fullName} ({a.email})
                    </option>
                  ))}
                </select>
                <select
                  value={grantForm.scope}
                  onChange={(e) => setGrantForm({ ...grantForm, scope: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  <option value="FARMER_PII_READ">FARMER_PII_READ</option>
                  <option value="BATCH_IMPORT_ASSIST">BATCH_IMPORT_ASSIST</option>
                  <option value="ETIMS_DIAGNOSTICS">ETIMS_DIAGNOSTICS</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  required
                  placeholder="Audit reason (min 10 chars)"
                  value={grantForm.reason}
                  onChange={(e) => setGrantForm({ ...grantForm, reason: e.target.value })}
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={grantForm.durationHours}
                  onChange={(e) => setGrantForm({ ...grantForm, durationHours: e.target.value })}
                  className="w-20 h-9 px-2 rounded-lg border border-slate-300 text-xs font-mono-tabular"
                  title="Duration in hours"
                />
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-[#BA1A1A] hover:bg-[#9C1414] text-white text-xs font-semibold cursor-pointer"
                >
                  Approve Grant
                </button>
              </div>
            </form>
          )}

          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {grants.length === 0 ? (
              <p className="text-xs text-slate-500">No support access grants issued.</p>
            ) : (
              grants.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-50 border border-slate-200"
                >
                  <div>
                    <div className="font-semibold">
                      {g.grantee.email} · <span className="font-mono-tabular">{g.scope}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Expires: {new Date(g.expiresAt).toLocaleString()} · {g.reason}
                    </div>
                  </div>
                  {!g.revokedAt && actor.role === 'CLIENT_ORG_ADMIN' ? (
                    <button
                      onClick={() => handleRevokeGrant(g.id)}
                      className="px-2 py-1 rounded border border-red-300 text-red-900 text-[11px] font-semibold cursor-pointer"
                    >
                      Revoke
                    </button>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-500">
                      {g.revokedAt ? 'REVOKED' : 'ACTIVE'}
                    </span>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* TOTP MFA + SMTP HEALTH ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#14532D]" /> Administrator TOTP MFA Security
          </h2>
          <p className="text-xs text-slate-600">
            Status: <strong>{totpEnabled ? 'ENABLED (RFC 6238)' : 'NOT ENROLLED'}</strong>
          </p>
          {!totpEnabled && !totpSetup && (
            <button
              onClick={handleStartTotpEnroll}
              className="h-9 px-4 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Enroll Authenticator App
            </button>
          )}
          {totpSetup && (
            <form onSubmit={handleConfirmTotp} className="space-y-2.5 p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="text-xs font-mono-tabular break-all">
                <strong>Secret:</strong> {totpSetup.secret}
              </div>
              <div className="flex gap-2">
                <input
                  required
                  maxLength={6}
                  placeholder="6-digit code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular w-40"
                />
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-[#14532D] text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm &amp; Enable
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Mail className="w-4 h-4 text-[#14532D]" /> Dedicated Enterprise SMTP &amp; eTIMS Runtime
          </h2>
          <p className="text-xs text-slate-600 font-mono-tabular">
            eTIMS: {etimsEnvironment.toUpperCase()} ({etimsChannel}) · Strict TLS SMTP
          </p>
          <form onSubmit={handleTestSmtp} className="flex gap-2">
            <input
              type="email"
              required
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              className="flex-1 h-9 px-3 rounded-lg border border-slate-300 text-xs"
            />
            <button
              type="submit"
              className="h-9 px-4 rounded-lg bg-[#14532D] text-white text-xs font-semibold cursor-pointer"
            >
              Send Test Email
            </button>
          </form>
        </section>
      </div>

      {/* AUDIT LOG VIEWER */}
      <section className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#BA1A1A]" /> Immutable Enterprise Audit Trail ({auditLogs.length})
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <th className="py-2 pr-3">Timestamp</th>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Resource</th>
                <th className="py-2">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 pr-3 font-mono-tabular text-slate-500">
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                  <td className="py-2 pr-3">
                    {l.actorEmail} <span className="text-[10px] text-slate-400">({l.actorRole})</span>
                  </td>
                  <td className="py-2 pr-3 font-mono-tabular font-semibold">{l.action}</td>
                  <td className="py-2 pr-3 font-mono-tabular">{l.resource}</td>
                  <td className="py-2 font-mono-tabular text-slate-500">{l.ipAddress || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
