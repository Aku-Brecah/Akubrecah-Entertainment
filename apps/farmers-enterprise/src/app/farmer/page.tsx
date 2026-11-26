'use client';

import { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, FileText, LogOut, CheckCircle2, AlertTriangle } from 'lucide-react';

interface ConsentNotice {
  purpose: string;
  version: string;
  wording: string;
}

interface FarmerSelfProfile {
  id: string;
  farmerCode: string;
  fullName: string;
  nationalIdMasked: string;
  kraPinMasked: string | null;
  county: string;
  cooperative: string | null;
  onboardingStatus: string;
  dataProcessingConsent: string;
  reverseInvoicingConsent: string;
}

interface SelfInvoice {
  id: string;
  invoiceNumber: string;
  lifecycleStatus: string;
  grossAmountKes: string;
  kraReceiptNumber: string | null;
  createdAt: string;
  purchase: {
    commodity: string;
    quantity: string;
    unitOfMeasurement: string;
    purchaseDate: string;
  };
}

export default function InvitedFarmerSelfServicePage() {
  const [farmer, setFarmer] = useState<FarmerSelfProfile | null>(null);
  const [notices, setNotices] = useState<{
    dataProcessingAndPinAssistance: ConsentNotice;
    etimsReverseInvoicing: ConsentNotice;
  } | null>(null);
  const [invoices, setInvoices] = useState<SelfInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyPurpose, setBusyPurpose] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const meRes = await fetch('/api/auth');
      if (!meRes.ok) {
        window.location.href = '/login';
        return;
      }
      const me = await meRes.json();
      const farmerId = me.user?.farmerId;
      if (!farmerId) {
        setError('This self-service portal is exclusively for invited farmers.');
        setLoading(false);
        return;
      }

      const [farmerRes, consentRes, invRes] = await Promise.all([
        fetch(`/api/farmers/${farmerId}`),
        fetch(`/api/consents?farmerId=${farmerId}`),
        fetch('/api/etims/invoices'),
      ]);

      const [fJson, cJson, iJson] = await Promise.all([
        farmerRes.json(),
        consentRes.json(),
        invRes.json(),
      ]);

      setError(null);
      if (fJson.success) setFarmer(fJson.farmer);
      if (cJson.success) setNotices(cJson.notices);
      if (iJson.success) setInvoices(iJson.invoices || []);
    } catch {
      setError('Failed to load your farmer profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  async function handleConsent(
    purpose: 'DATA_PROCESSING_AND_PIN_ASSISTANCE' | 'ETIMS_REVERSE_INVOICING',
    status: 'GRANTED' | 'WITHDRAWN'
  ) {
    if (!farmer) return;
    setBusyPurpose(purpose);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/consents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          farmerId: farmer.id,
          purpose,
          status,
          channel: 'EMAIL',
          evidenceType: 'WEB_INVITE_LINK',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || 'Could not update consent.');
        return;
      }
      setFeedback(`Consent updated: ${purpose.replace(/_/g, ' ')} → ${status}.`);
      await loadData();
    } catch {
      setError('Network error while recording consent.');
    } finally {
      setBusyPurpose(null);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    window.location.href = '/login';
  }

  if (loading) {
    return (
      <main className="max-w-4xl mx-auto p-6">
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-sm text-slate-600">
          Loading your private farmer profile...
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
      <header className="bg-white rounded-xl border border-slate-200 border-t-4 border-t-[#14532D] p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded">
            <ShieldCheck className="w-3.5 h-3.5" />
            FARMER SELF-SERVICE · PERSONAL RECORD ONLY
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-2">
            {farmer ? farmer.fullName : 'Farmer Self-Service Portal'}
          </h1>
          {farmer && (
            <p className="text-xs text-slate-600 mt-1 font-mono-tabular">
              Code: {farmer.farmerCode} · County: {farmer.county} · ID: {farmer.nationalIdMasked} · PIN:{' '}
              {farmer.kraPinMasked || 'Pending'}
            </p>
          )}
        </div>
        <button
          onClick={handleLogout}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </header>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs font-medium flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}
      {feedback && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {feedback}
        </div>
      )}

      {farmer && notices && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              purpose: 'DATA_PROCESSING_AND_PIN_ASSISTANCE' as const,
              title: '1. Data Processing & PIN Assistance Consent',
              status: farmer.dataProcessingConsent,
              notice: notices.dataProcessingAndPinAssistance,
            },
            {
              purpose: 'ETIMS_REVERSE_INVOICING' as const,
              title: '2. Separate eTIMS Reverse Invoicing Consent',
              status: farmer.reverseInvoicingConsent,
              notice: notices.etimsReverseInvoicing,
            },
          ].map((item) => (
            <div key={item.purpose} className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h2 className="text-sm font-bold text-slate-900">{item.title}</h2>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                      item.status === 'GRANTED'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : item.status === 'WITHDRAWN'
                          ? 'bg-red-50 text-red-800 border border-red-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {item.notice.wording}
                </pre>
              </div>
              <div className="flex gap-2">
                <button
                  disabled={busyPurpose === item.purpose}
                  onClick={() => handleConsent(item.purpose, 'GRANTED')}
                  className="flex-1 h-9 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Grant Consent
                </button>
                <button
                  disabled={busyPurpose === item.purpose}
                  onClick={() => handleConsent(item.purpose, 'WITHDRAWN')}
                  className="flex-1 h-9 rounded-lg border border-red-300 text-red-800 hover:bg-red-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Withdraw
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="bg-white rounded-xl border border-slate-200 p-6">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2 mb-4">
          <FileText className="w-4 h-4 text-[#14532D]" /> Your Reverse Invoice Notifications (KES 0 Fee to You)
        </h2>
        {invoices.length === 0 ? (
          <p className="text-xs text-slate-500">No reverse invoices have been issued for your deliveries yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2 pr-4">Invoice Ref</th>
                  <th className="py-2 pr-4">Commodity</th>
                  <th className="py-2 pr-4">Amount (KES)</th>
                  <th className="py-2 pr-4">KRA Receipt</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 pr-4 font-mono-tabular font-semibold">{inv.invoiceNumber}</td>
                    <td className="py-2.5 pr-4">
                      {inv.purchase.commodity} ({inv.purchase.quantity} {inv.purchase.unitOfMeasurement})
                    </td>
                    <td className="py-2.5 pr-4 font-mono-tabular">
                      KES {Number(inv.grossAmountKes).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 font-mono-tabular">{inv.kraReceiptNumber || '—'}</td>
                    <td className="py-2.5 font-semibold">{inv.lifecycleStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
