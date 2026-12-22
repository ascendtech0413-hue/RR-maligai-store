import { useEffect, useState } from 'react';
import AppLayout from '../components/AppLayout.jsx';
import PrintReceipt from '../components/PrintReceipt.jsx';
import api from '../services/api';
import { useAuth } from '../context/AuthContext.jsx';
import { usePwa } from '../components/PwaManager.jsx';
import { getCatalogSyncInfo } from '../services/offlineSync';
import { detectPrinterEnvironment, testWebBluetoothAvailability } from '../services/printService';

export default function Settings() {
  const { settings, saveSettings } = useAuth();
  const pwa = usePwa();
  const [form, setForm] = useState(settings);
  const [health, setHealth] = useState(null);
  const [cacheInfo, setCacheInfo] = useState(null);
  const [msg, setMsg] = useState('');
  const [btResult, setBtResult] = useState(null);
  const [showSampleReceipt, setShowSampleReceipt] = useState(false);
  const printerEnv = detectPrinterEnvironment();

  useEffect(() => {
    api.get('/health').then(({ data }) => setHealth(data)).catch(() => setHealth({ offline: true }));
    getCatalogSyncInfo().then(setCacheInfo).catch(() => {});
  }, []);

  const handleSave = (e) => {
    e.preventDefault();
    saveSettings(form);
    setMsg('Receipt & thermal printer preferences saved on this device.');
  };

  const handleBtTest = async () => {
    setBtResult({ ok: null, message: 'Checking Bluetooth printer availability…' });
    const res = await testWebBluetoothAvailability();
    setBtResult(res);
  };

  const sampleSale = {
    invoice_id: 'TEST-0001',
    date: '2026-12-22',
    time: '19:15',
    cashier_name: 'Test Print',
    subtotal: '355.00',
    discount: '0.00',
    grand_total: '355.00',
    payment_method: 'CASH',
    cash_amount: '355.00',
    upi_amount: '0.00',
    amount_paid: '400.00',
    change_amount: '45.00',
    items: [
      { product_name: 'Rice', billing_quantity: 1, unit: 'piece', unit_price: '250.00', item_total: '250.00' },
      { product_name: 'Milk', billing_quantity: 2, unit: 'piece', unit_price: '30.00', item_total: '60.00' },
      { product_name: 'Tomato', billing_quantity: 1.5, unit: 'kg', unit_price: '30.00', item_total: '45.00' }
    ]
  };

  return (
    <AppLayout title="Settings & Diagnostics">
      {msg && <div className="alert alert-success small py-2 mb-3">{msg}</div>}

      {/* PWA Installation & App Info */}
      <div className="rr-card p-3 mb-3 border-success-subtle">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
          <div>
            <h2 className="h6 fw-bold mb-0">
              <i className="bi bi-phone text-success me-1" />
              App Installation (PWA)
            </h2>
            <div className="small text-muted">Version v{pwa?.appVersion || '2.1.0'}</div>
          </div>
          {pwa?.isStandalone ? (
            <span className="rr-pill-badge bg-success-subtle text-success">
              <i className="bi bi-check-circle-fill" /> Installed (Standalone)
            </span>
          ) : pwa?.canOfferInstall ? (
            <button
              type="button"
              className="btn btn-sm rr-btn-primary px-3"
              style={{ minHeight: 38 }}
              onClick={() => pwa.triggerInstall()}
            >
              <i className="bi bi-download me-1" />
              {pwa.canInstallNative ? 'Install App' : 'How to Install'}
            </button>
          ) : null}
        </div>
        {cacheInfo && (
          <div className="small text-muted">
            Offline product cache: <strong>{cacheInfo.count}</strong> item{cacheInfo.count === 1 ? '' : 's'}
            {cacheInfo.syncedAt
              ? ` · Last synced ${new Date(cacheInfo.syncedAt).toLocaleString('en-IN')}`
              : ' · Not synced yet'}
            {cacheInfo.isStale && <span className="badge bg-warning-subtle text-warning-emphasis ms-2">Stale</span>}
          </div>
        )}
      </div>

      {/* Integration Health */}
      <div className="rr-card p-3 mb-3">
        <h2 className="h6 fw-bold mb-2">System Integration Status</h2>
        {health?.offline ? (
          <div className="small text-danger">Cannot reach backend proxy (`/api/health`).</div>
        ) : health ? (
          <div className="d-flex flex-wrap gap-2 small">
            <span className={`badge ${health.supabase_configured ? 'bg-success-subtle text-success' : 'bg-danger-subtle text-danger'}`}>
              Supabase: {health.supabase_configured ? 'Configured' : 'Missing'}
            </span>
            <span className={`badge ${health.apps_script_configured ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-warning-emphasis'}`}>
              Google Apps Script: {health.apps_script_configured ? 'Configured' : 'Missing'}
            </span>
            <span className={`badge ${health.auto_stock_decrement_enabled ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-secondary'}`}>
              Auto Stock Decrement: {health.auto_stock_decrement_enabled ? 'Enabled' : 'Disabled'}
            </span>
          </div>
        ) : (
          <div className="small text-muted">Checking status…</div>
        )}
      </div>

      <form className="rr-card p-3 mb-3" onSubmit={handleSave}>
        <h2 className="h6 fw-bold mb-3">Thermal Receipt Preferences (This Device)</h2>
        <div className="row g-2">
          <div className="col-12 col-md-6">
            <label className="form-label small fw-semibold mb-1">Store Name</label>
            <input type="text" className="form-control rr-touch-input" value={form.store_name || ''} onChange={(e) => setForm({ ...form, store_name: e.target.value })} />
          </div>
          <div className="col-12 col-md-6">
            <label className="form-label small fw-semibold mb-1">Phone Number</label>
            <input type="text" className="form-control rr-touch-input" value={form.store_phone || ''} onChange={(e) => setForm({ ...form, store_phone: e.target.value })} />
          </div>
          <div className="col-12">
            <label className="form-label small fw-semibold mb-1">Store Address</label>
            <input type="text" className="form-control rr-touch-input" value={form.store_address || ''} onChange={(e) => setForm({ ...form, store_address: e.target.value })} />
          </div>
          <div className="col-6 col-md-4">
            <label className="form-label small fw-semibold mb-1">Paper Width</label>
            <select className="form-select rr-touch-input" value={form.paper_width || '58mm'} onChange={(e) => setForm({ ...form, paper_width: e.target.value })}>
              <option value="58mm">58 mm</option>
              <option value="80mm">80 mm</option>
            </select>
          </div>
          <div className="col-6 col-md-4">
            <label className="form-label small fw-semibold mb-1">GSTIN (Optional)</label>
            <input type="text" className="form-control rr-touch-input" value={form.gstin || ''} onChange={(e) => setForm({ ...form, gstin: e.target.value })} />
          </div>
          <div className="col-12 col-md-4">
            <label className="form-label small fw-semibold mb-1">Display Discount Hint %</label>
            <input type="number" step="0.5" min="0" max="100" className="form-control rr-touch-input" value={form.max_cashier_discount_percent ?? 10} onChange={(e) => setForm({ ...form, max_cashier_discount_percent: e.target.value })} />
          </div>
          <div className="col-12">
            <label className="form-label small fw-semibold mb-1">Receipt Footer</label>
            <textarea rows="2" className="form-control" value={form.receipt_footer || ''} onChange={(e) => setForm({ ...form, receipt_footer: e.target.value })} />
          </div>
        </div>
        <div className="mt-3 text-end">
          <button type="submit" className="btn rr-btn-primary px-4">Save Receipt Settings</button>
        </div>
      </form>

      <div className="rr-card p-3">
        <h2 className="h6 fw-bold mb-2">
          <i className="bi bi-bluetooth text-primary me-1" />
          Thermal Printer & Bluetooth Diagnostics
        </h2>
        <div className="small text-muted mb-2">{printerEnv.bluetoothGuidance}</div>
        <div className="d-flex flex-wrap gap-2 small mb-2">
          <span className="badge bg-light text-dark border">iOS Device: {printerEnv.isIOS ? 'Yes' : 'No'}</span>
          <span className="badge bg-light text-dark border">PWA Mode: {printerEnv.isStandalonePWA ? 'Installed' : 'Browser'}</span>
          <span className="badge bg-light text-dark border">Web Bluetooth: {printerEnv.hasWebBluetooth ? 'Available' : 'Not Supported'}</span>
        </div>
        {btResult && (
          <div className={`alert small py-2 mb-2 ${btResult.ok ? 'alert-success' : 'alert-warning'}`}>
            {btResult.message}
          </div>
        )}
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm btn-outline-primary rounded-3" onClick={handleBtTest}>
            Test Bluetooth Probe
          </button>
          <button type="button" className="btn btn-sm btn-outline-success rounded-3" onClick={() => setShowSampleReceipt(true)}>
            Open Sample Thermal Receipt
          </button>
        </div>
      </div>

      {showSampleReceipt && (
        <PrintReceipt sale={sampleSale} settings={form} isReprint onClose={() => setShowSampleReceipt(false)} />
      )}
    </AppLayout>
  );
}
