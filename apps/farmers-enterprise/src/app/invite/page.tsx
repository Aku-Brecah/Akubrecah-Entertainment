'use client';

import { useState } from 'react';
import { ShieldCheck, KeyRound, CheckCircle2 } from 'lucide-react';

export default function EnterpriseInvitePage() {
  const [inviteToken, setInviteToken] = useState(() =>
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') ?? '' : ''
  );
  const [otpCode, setOtpCode] = useState('');
  const [password, setPassword] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'accept_invite',
          inviteToken: inviteToken.trim(),
          otpCode: otpCode.trim(),
          password,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json.error || 'Invitation verification failed.');
        return;
      }
      setStatusMessage('Invitation verified and password set! Redirecting to your private portal...');
      window.location.href = json.redirectTo || '/';
    } catch {
      setError('Unable to reach invitation verification service.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-slate-950">
      <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-sm p-7 sm:p-8">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md mb-4">
          <ShieldCheck className="w-3.5 h-3.5" />
          EXPIRING INVITATION &amp; OTP VERIFICATION
        </div>

        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Activate Your Private Access
        </h1>
        <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
          Enter your expiring invitation token, 6-digit OTP verification code, and choose a strong password (minimum 10 characters). Farmers only ever see their own profile, KDPA consent actions, and invoice notifications.
        </p>

        <form onSubmit={handleAcceptInvite} className="space-y-4 mt-5">
          <div>
            <label htmlFor="inviteToken" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Invitation Token
            </label>
            <input
              id="inviteToken"
              required
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="finv_..."
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular text-slate-900 focus:outline-none focus:border-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="otpCode" className="block text-xs font-semibold text-slate-700 mb-1.5">
              6-Digit OTP Verification Code
            </label>
            <input
              id="otpCode"
              required
              maxLength={6}
              inputMode="numeric"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-base font-mono-tabular tracking-[0.35em] text-slate-900 focus:outline-none focus:border-emerald-800"
            />
          </div>

          <div>
            <label htmlFor="newPassword" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Set Your Password (min. 10 characters)
            </label>
            <input
              id="newPassword"
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 10 characters"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-emerald-800"
            />
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs font-medium">
              {error}
            </div>
          )}

          {statusMessage && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {statusMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <KeyRound className="w-4 h-4" />
            {submitting ? 'Activating Account...' : 'Verify Invitation & Activate'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-slate-200 text-xs text-slate-500 flex justify-between">
          <a href="/login" className="text-emerald-800 font-semibold hover:underline">
            Back to Sign In
          </a>
          <span>KDPA 2019 Compliant</span>
        </div>
      </div>
    </main>
  );
}
