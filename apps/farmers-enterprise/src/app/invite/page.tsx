'use client';

import { useState } from 'react';

export default function EnterpriseInvitePage() {
  const [inviteToken, setInviteToken] = useState('');
  const [otpCode, setOtpCode] = useState('');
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
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json.error || 'Invitation verification failed.');
        return;
      }
      setStatusMessage('Invitation verified! Redirecting to your private portal...');
      window.location.href = '/';
    } catch {
      setError('Unable to reach invitation verification service.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: '#0F172A' }}>
      <div style={{ width: '100%', maxWidth: 460, background: '#FFFFFF', borderRadius: 14, padding: 32, border: '1px solid #E2E8F0' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#14532D', marginBottom: 6 }}>
          EXPIRING INVITATION &amp; OTP VERIFICATION
        </div>
        <h1 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800, color: '#0F172A' }}>
          Activate Your Private Access
        </h1>
        <p style={{ margin: '0 0 20px', fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
          Enter the expiring invitation token sent by your organization administrator together with your 6-digit SMS/Email OTP verification code. Farmers only ever see their own personal profile, consent actions, and invoice notifications.
        </p>

        <form onSubmit={handleAcceptInvite} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Invitation Token</label>
            <input
              required
              value={inviteToken}
              onChange={(e) => setInviteToken(e.target.value)}
              placeholder="finv_..."
              style={{ width: '100%', height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, fontFamily: 'monospace', boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>6-Digit OTP Verification Code</label>
            <input
              required
              maxLength={6}
              pattern="\d{6}"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              placeholder="123456"
              style={{ width: '100%', height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 14, fontFamily: 'monospace', letterSpacing: 4, boxSizing: 'border-box' }}
            />
          </div>

          {error && (
            <div style={{ padding: 10, borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 12 }}>
              {error}
            </div>
          )}
          {statusMessage && (
            <div style={{ padding: 10, borderRadius: 8, background: '#DCFCE7', border: '1px solid #86EFAC', color: '#14532D', fontSize: 12 }}>
              {statusMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              height: 42,
              borderRadius: 8,
              border: 'none',
              background: '#14532D',
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            {submitting ? 'Verifying Invitation...' : 'Verify Invitation & OTP'}
          </button>
        </form>
      </div>
    </main>
  );
}
