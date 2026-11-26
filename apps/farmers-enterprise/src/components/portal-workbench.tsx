'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Upload,
  ShieldCheck,
  ShoppingBasket,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Send,
  FileText,
} from 'lucide-react';
import type { EnterpriseClientBranding } from '../lib/client-branding';
import type { EnterpriseActor } from '../lib/auth';

interface PortalWorkbenchProps {
  brand: EnterpriseClientBranding;
  actor: EnterpriseActor;
  etimsEnvironment: string;
  etimsChannel: string;
  etimsAllowed: boolean;
  etimsGateReason?: string;
}

type TabKey = 'overview' | 'farmers' | 'consents' | 'etims' | 'reports';

interface DashboardMetrics {
  targetFarmers: number;
  totalFarmers: number;
  validatedFarmers: number;
  existingPins: number;
  requiringPinAssist: number;
  pinAppsPending: number;
  pinsConfirmed: number;
  awaitingDualConsent: number;
  readyForEtims: number;
  activeSellers: number;
  purchasesCount: number;
  invoicesAccepted: number;
  invoicesPending: number;
  invoicesFailed: number;
  creditNotesCount: number;
}

interface FarmerRow {
  id: string;
  farmerCode: string;
  fullName?: string;
  nationalIdMasked?: string;
  kraPinMasked?: string | null;
  phoneNumber?: string;
  county: string;
  cooperative: string | null;
  pinCategory: string;
  onboardingStatus: string;
  dataProcessingConsent: string;
  reverseInvoicingConsent: string;
  supplierProfile?: {
    id: string;
    sellerCode: string;
    invoiceEligible: boolean;
    onboardingStatus: string;
  } | null;
}

interface SupplierRow {
  id: string;
  sellerCode: string;
  county: string;
  invoiceEligible: boolean;
  onboardingStatus: string;
  farmer: {
    id: string;
    farmerCode: string;
    fullName: string;
    kraPinMasked: string | null;
    dataProcessingConsent: string;
    reverseInvoicingConsent: string;
  };
  agreements: Array<{ id: string; agreementNumber: string; status: string }>;
  secondaryDevices: Array<{
    id: string;
    kraDeviceReference: string | null;
    etimsChannel: string;
    provisioningStatus: string;
  }>;
  eligibility: { eligible: boolean; blockingReasons: string[] };
}

interface PurchaseRow {
  id: string;
  purchaseRef: string;
  commodity: string;
  quantity: string;
  unitOfMeasurement: string;
  grossAmountKes: string;
  purchaseLocation: string;
  purchaseDate: string;
  supplier: { sellerCode: string; farmer: { farmerCode: string; fullName: string } };
  invoiceRecord: {
    id: string;
    invoiceNumber: string;
    lifecycleStatus: string;
    kraReceiptNumber: string | null;
    lockedImmutable: boolean;
  } | null;
}

interface FinancialReport {
  generatedAt: string;
  piiStripped: boolean;
  totals: {
    totalFarmersOnboarded: number;
    verifiedPinsCount: number;
    pendingPinApplicationsCount: number;
    totalSellers: number;
    totalPurchasedValueKes: number;
    acceptedInvoicesCount: number;
    rejectedInvoicesCount: number;
    creditNotesCount: number;
  };
  byCounty: Record<string, { farmers: number; totalPurchasesKes: number }>;
  byCooperative: Record<string, { farmers: number; totalPurchasesKes: number }>;
}

export function PortalWorkbench({
  brand,
  actor,
  etimsEnvironment,
  etimsChannel,
  etimsAllowed,
  etimsGateReason,
}: PortalWorkbenchProps) {
  const [tab, setTab] = useState<TabKey>('overview');
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [farmers, setFarmers] = useState<FarmerRow[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [report, setReport] = useState<FinancialReport | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Single farmer form
  const [newFarmer, setNewFarmer] = useState({
    fullName: '',
    nationalId: '',
    phoneNumber: '',
    county: '',
    cooperative: '',
    existingKraPin: '',
  });

  // Bulk CSV upload state
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [importErrorCsv, setImportErrorCsv] = useState<string | null>(null);

  // Purchase form
  const [newPurchase, setNewPurchase] = useState({
    supplierId: '',
    commodity: 'Fresh Milk / Tea / Maize',
    quantity: '100',
    unitOfMeasurement: 'KG',
    unitPriceKes: '65',
    taxClassificationCode: 'A',
    purchaseLocation: 'Nyeri Collection Center',
    weighingOrDeliveryRef: '',
  });

  const showNotice = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const fetchMetrics = useCallback(async () => {
    const res = await fetch('/api/dashboard/metrics');
    if (res.ok) {
      const json = await res.json();
      if (json.success) setMetrics(json.metrics);
    }
  }, []);

  const fetchFarmers = useCallback(async (q = '') => {
    const url = q ? `/api/farmers?search=${encodeURIComponent(q)}&limit=50` : '/api/farmers?limit=50';
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      if (json.success) setFarmers(json.farmers || []);
    }
  }, []);

  const fetchSuppliers = useCallback(async () => {
    const res = await fetch('/api/suppliers');
    if (res.ok) {
      const json = await res.json();
      if (json.success) setSuppliers(json.suppliers || []);
    }
  }, []);

  const fetchPurchases = useCallback(async () => {
    const res = await fetch('/api/purchases');
    if (res.ok) {
      const json = await res.json();
      if (json.success) setPurchases(json.purchases || []);
    }
  }, []);

  const fetchReport = useCallback(async () => {
    const res = await fetch('/api/reports');
    if (res.ok) {
      const json = await res.json();
      if (json.success) setReport(json.report);
    }
  }, []);

  const refreshActiveTab = useCallback(async () => {
    setLoading(true);
    try {
      await fetchMetrics();
      if (tab === 'farmers') await fetchFarmers(search);
      if (tab === 'consents') {
        await Promise.all([fetchFarmers(search), fetchSuppliers()]);
      }
      if (tab === 'etims') {
        await Promise.all([fetchSuppliers(), fetchPurchases()]);
      }
      if (tab === 'reports') await fetchReport();
    } finally {
      setLoading(false);
    }
  }, [tab, search, fetchMetrics, fetchFarmers, fetchSuppliers, fetchPurchases, fetchReport]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void refreshActiveTab();
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshActiveTab]);

  async function handleLogout() {
    await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    window.location.href = '/login';
  }

  async function handleCreateFarmer(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const res = await fetch('/api/farmers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newFarmer),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || 'Could not register farmer.');
      return;
    }
    showNotice('ok', `Farmer ${json.farmer.farmerCode} registered.`);
    setNewFarmer({ fullName: '', nationalId: '', phoneNumber: '', county: '', cooperative: '', existingKraPin: '' });
    await Promise.all([fetchFarmers(search), fetchMetrics()]);
  }

  async function handleCsvUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!csvFile) return;
    setNotice(null);
    setImportErrorCsv(null);
    const form = new FormData();
    form.append('file', csvFile);
    const res = await fetch('/api/farmers/import', { method: 'POST', body: form });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || 'Bulk CSV import failed.');
      return;
    }
    const s = json.summary;
    showNotice(
      'ok',
      `Batch ${json.batchCode} processed: ${s.validRows} imported, ${s.duplicateRows} duplicates skipped, ${s.invalidRows} invalid.`
    );
    if (json.errorReportCsv) setImportErrorCsv(json.errorReportCsv);
    setCsvFile(null);
    await Promise.all([fetchFarmers(search), fetchMetrics()]);
  }

  async function handleQuickConsent(
    farmerId: string,
    purpose: 'DATA_PROCESSING_AND_PIN_ASSISTANCE' | 'ETIMS_REVERSE_INVOICING',
    status: 'GRANTED' | 'WITHDRAWN'
  ) {
    const res = await fetch('/api/consents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ farmerId, purpose, status, channel: 'ASSISTED_FIELD' }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || 'Failed to record consent.');
      return;
    }
    showNotice('ok', `Recorded ${purpose} → ${status}.`);
    await Promise.all([fetchFarmers(search), fetchSuppliers(), fetchMetrics()]);
  }

  async function handleProvisionSupplier(farmerId: string) {
    const res = await fetch('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create_supplier', farmerId }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || 'Could not create supplier profile.');
      return;
    }
    showNotice('ok', `Supplier profile ${json.supplier?.sellerCode || ''} ready.`);
    await fetchSuppliers();
  }

  async function handleAddAgreement(supplierId: string) {
    const res = await fetch('/api/suppliers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'add_agreement', supplierId }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || 'Could not create supplier agreement.');
      return;
    }
    showNotice('ok', `Active Supplier Agreement ${json.agreement?.agreementNumber} recorded.`);
    await fetchSuppliers();
  }

  async function handleRecordPurchase(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...newPurchase,
        quantity: Number(newPurchase.quantity),
        unitPriceKes: Number(newPurchase.unitPriceKes),
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || 'Purchase validation failed.');
      return;
    }
    showNotice('ok', `Purchase ${json.purchase.purchaseRef} recorded (KES ${Number(json.purchase.grossAmountKes).toLocaleString()}).`);
    setNewPurchase((prev) => ({ ...prev, weighingOrDeliveryRef: '' }));
    await Promise.all([fetchPurchases(), fetchMetrics()]);
  }

  async function handleSubmitEtimsInvoice(purchaseId: string) {
    const res = await fetch('/api/etims/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit_reverse_invoice', purchaseId }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showNotice('err', json.error || json.blockingReasons?.[0] || 'eTIMS submission blocked or rejected.');
      await fetchPurchases();
      return;
    }
    showNotice('ok', `Reverse Invoice ${json.invoice?.invoiceNumber} accepted by KRA eTIMS.`);
    await Promise.all([fetchPurchases(), fetchMetrics()]);
  }

  const kpiCards = [
    { label: 'Target Farmers', value: (metrics?.targetFarmers ?? 10000).toLocaleString(), sub: 'Contracted Capacity' },
    { label: 'Farmers Imported', value: (metrics?.totalFarmers ?? 0).toLocaleString(), sub: 'Live DB Count' },
    { label: 'Farmers Validated', value: (metrics?.validatedFarmers ?? 0).toLocaleString(), sub: 'ID & Phone Verified' },
    { label: 'Existing PINs', value: (metrics?.existingPins ?? 0).toLocaleString(), sub: 'Category 1–3' },
    { label: 'Need PIN Assist', value: (metrics?.requiringPinAssist ?? 0).toLocaleString(), sub: 'Category 5–6' },
    { label: 'PIN Apps Pending', value: (metrics?.pinAppsPending ?? 0).toLocaleString(), sub: 'Official Cases' },
    { label: 'PINs Confirmed', value: (metrics?.pinsConfirmed ?? 0).toLocaleString(), sub: 'Verified by KRA' },
    { label: 'Awaiting Consent', value: (metrics?.awaitingDualConsent ?? 0).toLocaleString(), sub: 'KDPA Dual Consent' },
    { label: 'Ready for eTIMS', value: (metrics?.readyForEtims ?? 0).toLocaleString(), sub: 'Invoice Eligible' },
    { label: 'Active Sellers', value: (metrics?.activeSellers ?? 0).toLocaleString(), sub: 'Secondary Device Active' },
    { label: 'Purchases Recorded', value: (metrics?.purchasesCount ?? 0).toLocaleString(), sub: 'Verified Deliveries' },
    { label: 'Invoices Accepted', value: (metrics?.invoicesAccepted ?? 0).toLocaleString(), sub: `Env: ${etimsEnvironment.toUpperCase()}` },
    { label: 'Pending eTIMS', value: (metrics?.invoicesPending ?? 0).toLocaleString(), sub: `Channel: ${etimsChannel}` },
    { label: 'Failed / Rejected', value: (metrics?.invoicesFailed ?? 0).toLocaleString(), sub: 'Exception Queue' },
    { label: 'Credit Notes', value: (metrics?.creditNotesCount ?? 0).toLocaleString(), sub: 'Immutable Trail' },
  ];

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'overview', label: 'Overview', icon: <ShieldCheck className="w-4 h-4" /> },
    { key: 'farmers', label: 'Farmers & Bulk Import', icon: <Users className="w-4 h-4" /> },
    { key: 'consents', label: 'Consents & Suppliers', icon: <FileText className="w-4 h-4" /> },
    { key: 'etims', label: 'Purchases & eTIMS', icon: <ShoppingBasket className="w-4 h-4" /> },
    { key: 'reports', label: 'Reports & Export', icon: <FileSpreadsheet className="w-4 h-4" /> },
  ];

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <header
        className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4"
        style={{ borderTop: `4px solid ${brand.primaryColor}` }}
      >
        <div>
          <div className="flex flex-wrap gap-2 mb-2">
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded bg-emerald-50 text-emerald-900 border border-emerald-200">
              PRIVATE ENTERPRISE · {brand.projectCode}
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded bg-slate-100 text-slate-700">
              {brand.operatorAttribution}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {brand.organizationName} — Farmer Onboarding &amp; eTIMS Reverse Invoicing
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            Signed in as <strong>{actor.fullName}</strong> ({actor.role}) · Isolated DB · Buyer-borne commercial contract (KES 0 farmer fee)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(actor.role === 'CLIENT_ORG_ADMIN' || actor.role === 'AKUBRECAH_PROJECT_ADMIN') && (
            <a
              href="/admin"
              className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 inline-flex items-center"
            >
              Admin Console
            </a>
          )}
          <button
            onClick={refreshActiveTab}
            className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            onClick={handleLogout}
            className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-900 hover:bg-red-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      {!etimsAllowed && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            <strong>KRA eTIMS Compliance Gate Active:</strong> {etimsGateReason} Live transmission remains locked until buyer KYC, TIS approval, and production OSCU/VSCU credentials are verified.
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-red-50 border-red-200 text-red-950'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {notice.text}
          </span>
          <button onClick={() => setNotice(null)} className="text-[11px] underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`h-10 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              tab === t.key
                ? 'bg-[#14532D] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>

      {/* TAB 1: OVERVIEW */}
      {tab === 'overview' && (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {kpiCards.map((kpi) => (
            <div key={kpi.label} className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold text-slate-500">{kpi.label}</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-tabular mt-1">{kpi.value}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{kpi.sub}</div>
            </div>
          ))}
        </section>
      )}

      {/* TAB 2: FARMERS & BULK IMPORT */}
      {tab === 'farmers' && (
        <section className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Bulk CSV Import */}
            <form onSubmit={handleCsvUpload} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Upload className="w-4 h-4 text-[#14532D]" /> 10,000+ Farmer Bulk CSV Import
                </h2>
                <button
                  type="button"
                  onClick={() => window.open('/api/farmers/import?template=1', '_blank', 'noopener,noreferrer')}
                  className="text-xs font-semibold text-emerald-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> CSV Template
                </button>
              </div>
              <p className="text-xs text-slate-600">
                Chunked, cross-batch deduplicated ingestion. National IDs and KRA PINs are encrypted with AES-256-GCM at rest.
              </p>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-emerald-50 file:text-emerald-900 hover:file:bg-emerald-100"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={!csvFile}
                  className="h-9 px-4 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Run Chunked Import
                </button>
                {importErrorCsv && (
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([importErrorCsv], { type: 'text/csv;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'farmer_import_errors.csv';
                      a.click();
                    }}
                    className="h-9 px-3 rounded-lg border border-red-300 text-red-900 text-xs font-semibold cursor-pointer"
                  >
                    Download Error CSV
                  </button>
                )}
              </div>
            </form>

            {/* Single Farmer Registration */}
            <form onSubmit={handleCreateFarmer} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#14532D]" /> Register Individual Farmer
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  placeholder="Full Legal Name"
                  value={newFarmer.fullName}
                  onChange={(e) => setNewFarmer({ ...newFarmer, fullName: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  required
                  placeholder="National ID (7-9 digits)"
                  value={newFarmer.nationalId}
                  onChange={(e) => setNewFarmer({ ...newFarmer, nationalId: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
                />
                <input
                  required
                  placeholder="Phone (07XXXXXXXX)"
                  value={newFarmer.phoneNumber}
                  onChange={(e) => setNewFarmer({ ...newFarmer, phoneNumber: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
                />
                <input
                  required
                  placeholder="County (e.g. Nyeri)"
                  value={newFarmer.county}
                  onChange={(e) => setNewFarmer({ ...newFarmer, county: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  placeholder="Cooperative (optional)"
                  value={newFarmer.cooperative}
                  onChange={(e) => setNewFarmer({ ...newFarmer, cooperative: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  placeholder="Existing KRA PIN (optional)"
                  value={newFarmer.existingKraPin}
                  onChange={(e) => setNewFarmer({ ...newFarmer, existingKraPin: e.target.value })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular uppercase"
                />
              </div>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-xs font-semibold cursor-pointer"
              >
                Save Farmer Record
              </button>
            </form>
          </div>

          {/* Farmers Directory Table */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">Farmer Directory ({farmers.length})</h2>
              <input
                placeholder="Search by code, name, phone, cooperative..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs w-full sm:w-72"
              />
            </div>
            {farmers.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No farmers imported yet. Upload a CSV batch or register an individual farmer above.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">ID / PIN (Masked)</th>
                      <th className="py-2 pr-3">County</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2">KDPA Consents</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {farmers.map((f) => (
                      <tr key={f.id}>
                        <td className="py-2.5 pr-3 font-mono-tabular font-semibold">{f.farmerCode}</td>
                        <td className="py-2.5 pr-3">{f.fullName || '[MASKED]'}</td>
                        <td className="py-2.5 pr-3 font-mono-tabular text-slate-600">
                          {f.nationalIdMasked || '****'} / {f.kraPinMasked || 'NONE'}
                        </td>
                        <td className="py-2.5 pr-3">{f.county}</td>
                        <td className="py-2.5 pr-3">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[11px] font-medium">
                            {f.onboardingStatus}
                          </span>
                        </td>
                        <td className="py-2.5 text-[11px] space-x-1">
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-900">
                            DP: {f.dataProcessingConsent}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900">
                            RI: {f.reverseInvoicingConsent}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: CONSENTS & SUPPLIERS */}
      {tab === 'consents' && (
        <section className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">
              Dual-Purpose KDPA Consent &amp; Supplier Provisioning
            </h2>
            <p className="text-xs text-slate-600">
              Data Processing &amp; PIN Assistance consent is strictly separated from eTIMS Reverse Invoicing consent.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                    <th className="py-2 pr-3">Farmer</th>
                    <th className="py-2 pr-3">Data Processing</th>
                    <th className="py-2 pr-3">Reverse Invoicing</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {farmers.slice(0, 20).map((f) => (
                    <tr key={f.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold">{f.fullName || f.farmerCode}</div>
                        <div className="text-[11px] text-slate-500 font-mono-tabular">{f.farmerCode}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">{f.dataProcessingConsent}</td>
                      <td className="py-2.5 pr-3 font-semibold">{f.reverseInvoicingConsent}</td>
                      <td className="py-2.5 flex flex-wrap gap-1.5">
                        <button
                          onClick={() => handleQuickConsent(f.id, 'DATA_PROCESSING_AND_PIN_ASSISTANCE', 'GRANTED')}
                          className="px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-semibold cursor-pointer"
                        >
                          Grant DP
                        </button>
                        <button
                          onClick={() => handleQuickConsent(f.id, 'ETIMS_REVERSE_INVOICING', 'GRANTED')}
                          className="px-2.5 py-1 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer"
                        >
                          Grant Reverse Inv.
                        </button>
                        {!f.supplierProfile && (
                          <button
                            onClick={() => handleProvisionSupplier(f.id)}
                            className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Create Supplier
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Supplier Profiles &amp; eTIMS Eligibility ({suppliers.length})</h2>
            {suppliers.length === 0 ? (
              <p className="text-xs text-slate-500">No supplier profiles provisioned yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-3">Seller Code</th>
                      <th className="py-2 pr-3">Farmer</th>
                      <th className="py-2 pr-3">Agreements</th>
                      <th className="py-2 pr-3">Secondary Device</th>
                      <th className="py-2 pr-3">Invoice Eligible</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suppliers.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5 pr-3 font-mono-tabular font-semibold">{s.sellerCode}</td>
                        <td className="py-2.5 pr-3">{s.farmer.fullName}</td>
                        <td className="py-2.5 pr-3">{s.agreements.length}</td>
                        <td className="py-2.5 pr-3 font-mono-tabular">
                          {s.secondaryDevices[0]?.kraDeviceReference || 'Not Provisioned'}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              s.invoiceEligible
                                ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                                : 'bg-red-50 text-red-900 border border-red-200'
                            }`}
                          >
                            {s.invoiceEligible ? 'ELIGIBLE' : 'BLOCKED'}
                          </span>
                        </td>
                        <td className="py-2.5">
                          <button
                            onClick={() => handleAddAgreement(s.id)}
                            className="px-2.5 py-1 rounded border border-slate-300 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                          >
                            + Add Agreement
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: PURCHASES & eTIMS */}
      {tab === 'etims' && (
        <section className="space-y-6">
          <form onSubmit={handleRecordPurchase} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Record Verified Agricultural Purchase</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                required
                value={newPurchase.supplierId}
                onChange={(e) => setNewPurchase({ ...newPurchase, supplierId: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="">Select Supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sellerCode} — {s.farmer.fullName}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Commodity"
                value={newPurchase.commodity}
                onChange={(e) => setNewPurchase({ ...newPurchase, commodity: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
              />
              <input
                required
                type="number"
                step="0.01"
                placeholder="Quantity"
                value={newPurchase.quantity}
                onChange={(e) => setNewPurchase({ ...newPurchase, quantity: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
              />
              <input
                required
                type="number"
                step="0.01"
                placeholder="Unit Price (KES)"
                value={newPurchase.unitPriceKes}
                onChange={(e) => setNewPurchase({ ...newPurchase, unitPriceKes: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
              />
              <input
                required
                placeholder="Collection Center / Location"
                value={newPurchase.purchaseLocation}
                onChange={(e) => setNewPurchase({ ...newPurchase, purchaseLocation: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs"
              />
              <input
                required
                placeholder="Weighing / Delivery Slip Ref"
                value={newPurchase.weighingOrDeliveryRef}
                onChange={(e) => setNewPurchase({ ...newPurchase, weighingOrDeliveryRef: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono-tabular"
              />
              <select
                value={newPurchase.taxClassificationCode}
                onChange={(e) => setNewPurchase({ ...newPurchase, taxClassificationCode: e.target.value })}
                className="h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="A">A — Exempt Agricultural Produce (0%)</option>
                <option value="B">B — Standard VAT (16%)</option>
                <option value="C">C — Zero-Rated (0%)</option>
                <option value="D">D — Non-VAT (0%)</option>
              </select>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-xs font-semibold cursor-pointer"
              >
                Record Purchase
              </button>
            </div>
          </form>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">Recorded Purchases &amp; eTIMS Reverse Invoices ({purchases.length})</h2>
            {purchases.length === 0 ? (
              <p className="text-xs text-slate-500">No purchases recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                      <th className="py-2 pr-3">Purchase Ref</th>
                      <th className="py-2 pr-3">Supplier</th>
                      <th className="py-2 pr-3">Commodity</th>
                      <th className="py-2 pr-3">Gross (KES)</th>
                      <th className="py-2 pr-3">eTIMS Status</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchases.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-3 font-mono-tabular font-semibold">{p.purchaseRef}</td>
                        <td className="py-2.5 pr-3">{p.supplier.sellerCode}</td>
                        <td className="py-2.5 pr-3">
                          {p.commodity} ({p.quantity} {p.unitOfMeasurement})
                        </td>
                        <td className="py-2.5 pr-3 font-mono-tabular">
                          KES {Number(p.grossAmountKes).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-3">
                          {p.invoiceRecord ? (
                            <span className="font-mono-tabular text-[11px] font-semibold">
                              {p.invoiceRecord.lifecycleStatus}{' '}
                              {p.invoiceRecord.kraReceiptNumber ? `(${p.invoiceRecord.kraReceiptNumber})` : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">Not Prepared</span>
                          )}
                        </td>
                        <td className="py-2.5">
                          {!p.invoiceRecord?.lockedImmutable && (
                            <button
                              onClick={() => handleSubmitEtimsInvoice(p.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#BA1A1A] hover:bg-[#9C1414] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <Send className="w-3 h-3" /> Transmit eTIMS
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 5: REPORTS */}
      {tab === 'reports' && (
        <section className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Enterprise Financial &amp; Onboarding Report</h2>
              <p className="text-xs text-slate-500">
                PII Protection Mode: {report?.piiStripped ? 'Identity Columns Stripped (Finance/Restricted Role)' : 'Masked Identity Columns Included'}
              </p>
            </div>
            <a
              href="/api/reports?format=csv"
              className="h-9 px-4 rounded-lg bg-[#14532D] hover:bg-emerald-900 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV Report
            </a>
          </div>

          {report ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 font-semibold">Total Purchased Value</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">
                  KES {report.totals.totalPurchasedValueKes.toLocaleString()}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 font-semibold">Verified KRA PINs</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">{report.totals.verifiedPinsCount}</div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 font-semibold">Accepted Reverse Invoices</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">{report.totals.acceptedInvoicesCount}</div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500 font-semibold">Credit Notes Issued</div>
                <div className="text-xl font-bold font-mono-tabular mt-1">{report.totals.creditNotesCount}</div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Loading financial summary...</p>
          )}
        </section>
      )}
    </main>
  );
}
