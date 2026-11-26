'use client';

import { useState } from 'react';

export default function EnterpriseLoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
        body: JSON.stringify({ action: 'login', email, password, surface }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json.error || 'Authentication failed. Check your invited enterprise credentials.');
        return;
      }
      window.location.href = surface === 'FARMERS_ADMIN' ? '/admin' : '/';
    } catch {
      setError('Unable to reach enterprise authentication service.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: '#0F172A' }}>
      <div style={{ width: '100%', maxWidth: 440, background: '#FFFFFF', borderRadius: 14, padding: 32, border: '1px solid #E2E8F0' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#14532D', marginBottom: 6 }}>
          PRIVATE ENTERPRISE ACCESS · INVITE-ONLY
        </div>
        <h1 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800, color: '#0F172A' }}>
          Enterprise Farmer &amp; eTIMS Sign In
        </h1>
        <p style={{ margin: '0 0 20px', fontSize: 12, color: '#475569', lineHeight: 1.5 }}>
          Public self-registration is permanently disabled. Only authorized client personnel, invited farmers, and Akubrecah project administrators may sign in.
        </p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <button
            type="button"
            onClick={() => setSurface('FARMERS_PORTAL')}
            style={{
              flex: 1,
              height: 36,
              borderRadius: 8,
              border: surface === 'FARMERS_PORTAL' ? '2px solid #14532D' : '1px solid #CBD5E1',
              background: surface === 'FARMERS_PORTAL' ? '#DCFCE7' : '#FFFFFF',
              color: '#0F172A',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Client Portal
          </button>
          <button
            type="button"
            onClick={() => setSurface('FARMERS_ADMIN')}
            style={{
              flex: 1,
              height: 36,
              borderRadius: 8,
              border: surface === 'FARMERS_ADMIN' ? '2px solid #BA1A1A' : '1px solid #CBD5E1',
              background: surface === 'FARMERS_ADMIN' ? '#FEE2E2' : '#FFFFFF',
              color: '#0F172A',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Enterprise Admin
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Work Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="officer@clientdomain.co.ke"
              style={{ width: '100%', height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, boxSizing: 'border-box' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              style={{ width: '100%', height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, boxSizing: 'border-box' }}
            />
          </div>

          {error && (
            <div style={{ padding: 10, borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 12 }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              height: 42,
              borderRadius: 8,
              border: 'none',
              background: surface === 'FARMERS_ADMIN' ? '#BA1A1A' : '#14532D',
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            {submitting ? 'Verifying Credentials...' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #E2E8F0', fontSize: 12, color: '#64748B', display: 'flex', justifyContent: 'space-between' }}>
          <a href="/invite" style={{ color: '#14532D', fontWeight: 600, textDecoration: 'none' }}>
            Have an invitation link + OTP?
          </a>
          <span>Operated by Akubrecah</span>
        </div>
      </div>
    </main>
  );
}
