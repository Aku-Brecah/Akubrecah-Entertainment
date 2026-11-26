'use client';

import { useState } from 'react';
import { ShieldCheck, Lock, KeyRound, ArrowRight } from 'lucide-react';

export default function EnterpriseLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [surface, setSurface] = useState<'FARMERS_PORTAL' | 'FARMERS_ADMIN'>('FARMERS_PORTAL');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'login',
          email,
          password,
          surface,
          ...(requiresTotp && totpCode ? { totpCode } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (json.requiresTotp && !json.success) {
        setRequiresTotp(true);
        setError(json.error || 'Enter your 6-digit authenticator TOTP code.');
        return;
      }
      if (!res.ok || !json.success) {
        setError(json.error || 'Authentication failed. Check your invited enterprise credentials.');
        return;
      }
      window.location.href = json.redirectTo || (surface === 'FARMERS_ADMIN' ? '/admin' : '/');
    } catch {
      setError('Unable to reach enterprise authentication service.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-slate-950">
      <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-sm p-7 sm:p-8">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md mb-4">
          <ShieldCheck className="w-3.5 h-3.5" />
          PRIVATE ENTERPRISE ACCESS · INVITE-ONLY
        </div>

        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Enterprise Farmer &amp; eTIMS Sign In
        </h1>
        <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
          Public self-registration is permanently disabled. Only authorized client personnel, invited farmers, and Akubrecah project administrators may sign in.
        </p>

        <div className="grid grid-cols-2 gap-2 mt-5 mb-5">
          <button
            type="button"
            onClick={() => setSurface('FARMERS_PORTAL')}
            className={`h-10 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              surface === 'FARMERS_PORTAL'
                ? 'border-emerald-800 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Client Portal
          </button>
          <button
            type="button"
            onClick={() => setSurface('FARMERS_ADMIN')}
            className={`h-10 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              surface === 'FARMERS_ADMIN'
                ? 'border-[#BA1A1A] bg-red-50 text-red-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Enterprise Admin
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Work Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="officer@clientdomain.co.ke"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-emerald-800"
            />
          </div>

          {requiresTotp && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200">
              <label htmlFor="totp" className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 mb-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                Authenticator 6-Digit TOTP Code
              </label>
              <input
                id="totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="123456"
                className="w-full h-11 px-3 rounded-lg border border-amber-300 bg-white text-base font-mono-tabular tracking-[0.35em] text-slate-900 focus:outline-none focus:border-amber-700"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs font-medium"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className={`w-full h-11 rounded-lg text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
              surface === 'FARMERS_ADMIN'
                ? 'bg-[#BA1A1A] hover:bg-[#9C1414]'
                : 'bg-[#14532D] hover:bg-emerald-900'
            }`}
          >
            <Lock className="w-4 h-4" />
            {submitting ? 'Verifying Credentials...' : requiresTotp ? 'Verify TOTP & Sign In' : 'Sign In'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <a href="/invite" className="text-emerald-800 font-semibold hover:underline">
            Activate invitation + OTP
          </a>
          <span>Operated by Akubrecah</span>
        </div>
      </div>
    </main>
  );
}
