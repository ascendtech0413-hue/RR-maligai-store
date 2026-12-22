import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AppLayout from '../components/AppLayout.jsx';
import BarcodeScanner from '../components/BarcodeScanner.jsx';
import api from '../services/api';
import {
  addExtraBarcode,
  createProduct,
  deleteProduct,
  findProductByBarcode,
  formatSupabaseError,
  listCategories,
  listProducts,
  removeExtraBarcode,
  updateProduct
} from '../services/productService';
import { formatMoney, UNIT_TYPES } from '../services/money';
import { playErrorTone, playScanBeep } from '../services/scanner';
import { useAuth } from '../context/AuthContext.jsx';

const EMPTY_FORM = {
  product_name: '',
  barcode: '',
  alternate_barcode: '',
  category_id: '',
  selling_price: '',
  purchase_price: '',
  stock_quantity: '1',
  unit_type: 'packet',
  low_stock_limit: '5',
  is_active: true
};

export default function Products() {
  const { settings } = useAuth();
  const currency = settings.currency_symbol || '₹';
  const [searchParams] = useSearchParams();
  const prefillBarcode = searchParams.get('barcode') || '';

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [search, setSearch] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [lookingUpName, setLookingUpName] = useState(false);
  const [lookupBadge, setLookupBadge] = useState(null);

  // Camera scan mode: { type: 'create' | 'primary' | 'alternate' | 'extra', productId?: string }
  const [scanTarget, setScanTarget] = useState(null);
  const [scanFeedback, setScanFeedback] = useState(null);

  const priceInputRef = useRef(null);
  const nameInputRef = useRef(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [prods, cats] = await Promise.all([
        listProducts({ search, includeInactive }),
        listCategories()
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      setError(formatSupabaseError(err, 'Failed to load products from Supabase.'));
    } finally {
      setLoading(false);
    }
  }, [search, includeInactive]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const lookupProductNameAsync = useCallback(async (barcodeStr) => {
    setLookingUpName(true);
    setLookupBadge(null);
    try {
      const { data } = await api.get(`/barcode-lookup/${encodeURIComponent(barcodeStr)}`);
      if (data?.found && data.product_name) {
        setForm((prev) => ({
          ...prev,
          product_name: prev.product_name || data.product_name,
          unit_type: data.suggested_unit || prev.unit_type
        }));
        setLookupBadge({ type: 'success', text: `Name found automatically (${data.source})` });
        requestAnimationFrame(() => priceInputRef.current?.focus());
      } else {
        setLookupBadge({ type: 'info', text: 'Name not in online database — enter product name & price.' });
        requestAnimationFrame(() => nameInputRef.current?.focus());
      }
    } catch {
      setLookupBadge({ type: 'info', text: 'Auto-name lookup unavailable — enter product name & price.' });
      requestAnimationFrame(() => nameInputRef.current?.focus());
    } finally {
      setLookingUpName(false);
    }
  }, []);

  // Immediately sets scanned barcode string (preserving leading zeros!) & triggers background name lookup
  const startNewProductFromBarcode = useCallback(
    (code) => {
      const barcodeStr = String(code || '').trim();
      setEditing(null);
      setError('');
      setLookupBadge(null);
      setForm({ ...EMPTY_FORM, barcode: barcodeStr });
      setShowModal(true);
      lookupProductNameAsync(barcodeStr);
    },
    [lookupProductNameAsync]
  );

  const openAddModal = () => {
    setEditing(null);
    setError('');
    setLookupBadge(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  useEffect(() => {
    if (prefillBarcode) {
      startNewProductFromBarcode(prefillBarcode);
    }
  }, [prefillBarcode, startNewProductFromBarcode]);

  const openEdit = (product) => {
    setEditing(product);
    setLookupBadge(null);
    setForm({
      product_name: product.product_name,
      barcode: product.barcode || '',
      alternate_barcode: product.alternate_barcode || '',
      category_id: product.category_id || '',
      selling_price: product.selling_price,
      purchase_price: product.purchase_price || '',
      stock_quantity: String(product.stock_quantity),
      unit_type: product.unit_type,
      low_stock_limit: String(product.low_stock_limit),
      is_active: Boolean(product.is_active)
    });
    setError('');
    setShowModal(true);
    requestAnimationFrame(() => priceInputRef.current?.focus());
  };

  const openScanner = (target) => {
    setScanFeedback(null);
    setScanTarget(target);
  };

  const handleBarcodeScanned = useCallback(
    async (rawCode, formatLabel) => {
      const code = String(rawCode || '').trim();
      if (!scanTarget || !code) return;

      if (import.meta.env.DEV) {
        // eslint-disable-next-line no-console
        console.debug('[Products] Barcode callback received:', { target: scanTarget.type, code, formatLabel });
      }

      if (scanTarget.type === 'create') {
        // Close scanner immediately and fill barcode in Add Product form FIRST
        setScanTarget(null);
        try {
          const existing = await findProductByBarcode(code);
          if (existing) {
            playErrorTone();
            setError(`This barcode is already registered to another product ("${existing.product_name}").`);
            openEdit(existing);
            return;
          }
        } catch (err) {
          setError(formatSupabaseError(err, 'Could not verify duplicate barcode — please double-check before saving.'));
        }
        playScanBeep();
        setSuccess(`Scanned barcode: ${code}`);
        startNewProductFromBarcode(code);
        return;
      }

      if (scanTarget.type === 'primary') {
        setScanTarget(null);
        try {
          const existing = await findProductByBarcode(code);
          if (existing && (!editing || existing.id !== editing.id)) {
            playErrorTone();
            setError(`This barcode is already registered to another product ("${existing.product_name}").`);
            return;
          }
        } catch {
          // Proceed and let Supabase UNIQUE constraint guard on save
        }
        playScanBeep();
        setError('');
        setForm((prev) => ({ ...prev, barcode: code }));
        if (!editing && !form.product_name.trim()) {
          lookupProductNameAsync(code);
        }
        return;
      }

      if (scanTarget.type === 'alternate') {
        setScanTarget(null);
        try {
          const existing = await findProductByBarcode(code);
          if (existing && (!editing || existing.id !== editing.id)) {
            playErrorTone();
            setError(`This barcode is already registered to another product ("${existing.product_name}").`);
            return;
          }
        } catch {
          // Proceed and let Supabase UNIQUE constraint guard on save
        }
        playScanBeep();
        setError('');
        setForm((prev) => ({ ...prev, alternate_barcode: code }));
        return;
      }

      if (scanTarget.type === 'extra' && scanTarget.productId) {
        setScanTarget(null);
        try {
          await addExtraBarcode(scanTarget.productId, code);
          playScanBeep();
          setSuccess(`Added extra barcode "${code}".`);
          await loadData();
        } catch (err) {
          playErrorTone();
          setError(formatSupabaseError(err, 'This barcode is already registered to another product.'));
        }
      }
    },
    [scanTarget, editing, form.product_name, loadData, startNewProductFromBarcode, lookupProductNameAsync]
  );

  // Support USB / Bluetooth HID barcode scanners directly on Products page
  useEffect(() => {
    if (showModal || scanTarget) return undefined;
    let buf = '';
    let lastAt = 0;

    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const now = Date.now();
      if (e.key === 'Enter') {
        const scanned = buf.trim();
        buf = '';
        if (scanned.length >= 3) {
          e.preventDefault();
          findProductByBarcode(scanned)
            .then((existing) => {
              if (existing) {
                playErrorTone();
                openEdit(existing);
              } else {
                playScanBeep();
                startNewProductFromBarcode(scanned);
              }
            })
            .catch(() => startNewProductFromBarcode(scanned));
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!buf || now - lastAt <= 80) buf += e.key;
        else buf = e.key;
        lastAt = now;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showModal, scanTarget, startNewProductFromBarcode]);

  const saveProduct = async (scanNextAfter = false) => {
    if (!editing && !form.barcode) {
      setError('Please scan a product barcode first.');
      return;
    }
    if (!form.product_name.trim()) {
      setError('Product name is required.');
      return;
    }
    if (!form.selling_price || Number(form.selling_price) <= 0) {
      setError('Enter a selling price greater than 0.');
      priceInputRef.current?.focus();
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      if (editing) {
        await updateProduct(editing.id, form);
        setSuccess(`Updated "${form.product_name}" in Supabase.`);
      } else {
        await createProduct(form);
        setSuccess(`Saved "${form.product_name}" (${currency}${Number(form.selling_price).toFixed(2)}) to Supabase!`);
      }
      playScanBeep();
      setForm(EMPTY_FORM);
      setLookupBadge(null);
      setShowModal(false);
      await loadData();
      if (scanNextAfter) {
        openScanner({ type: 'create' });
      }
    } catch (err) {
      setError(formatSupabaseError(err, 'Could not save product.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p) => {
    if (!window.confirm(`Permanently delete "${p.product_name}" from Supabase?`)) return;
    try {
      await deleteProduct(p.id);
      setSuccess(`Deleted "${p.product_name}".`);
      await loadData();
    } catch (err) {
      setError(formatSupabaseError(err));
    }
  };

  const handleRemoveExtraBarcode = async (barcodeId) => {
    try {
      await removeExtraBarcode(barcodeId);
      await loadData();
    } catch (err) {
      setError(formatSupabaseError(err));
    }
  };

  return (
    <AppLayout title="Products (Supabase)">
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h1 className="h5 fw-bold mb-0">Products & Barcodes</h1>
          <div className="small text-muted">Scan barcode → auto-fills product name → enter price → saves instantly.</div>
        </div>
        <div className="d-flex gap-2">
          <button
            type="button"
            className="btn rr-btn-primary px-3 d-flex align-items-center gap-2"
            style={{ minHeight: 46 }}
            onClick={() => openScanner({ type: 'create' })}
          >
            <i className="bi bi-upc-scan fs-5" />
            <span>Scan to Add Product</span>
          </button>
          <button
            type="button"
            className="btn btn-outline-success px-3 fw-semibold rounded-3"
            style={{ minHeight: 46 }}
            onClick={openAddModal}
          >
            Add Product
          </button>
        </div>
      </div>

      {success && <div className="alert alert-success small fw-semibold py-2 mb-2">{success}</div>}
      {error && !showModal && <div className="alert alert-danger small py-2 mb-2">{error}</div>}

      <div className="rr-card p-3 mb-3">
        <div className="row g-2 align-items-center">
          <div className="col-12 col-md-8">
            <input
              type="search"
              className="form-control rr-touch-input"
              placeholder="Search existing products by name or barcode…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="col-12 col-md-4">
            <div className="form-check">
              <input
                id="show-inactive-check"
                type="checkbox"
                className="form-check-input"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              <label htmlFor="show-inactive-check" className="form-check-label small fw-semibold">
                Show deactivated products
              </label>
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-center py-5"><div className="spinner-border text-success" /></div>
      ) : (
        <div className="row g-2 g-md-3">
          {products.length === 0 ? (
            <div className="col-12">
              <div className="rr-card p-4 text-center text-muted">
                No products yet. Tap <strong>Scan to Add Product</strong> (or scan with your USB/Bluetooth scanner) — product name fills automatically!
              </div>
            </div>
          ) : (
            products.map((p) => (
              <div key={p.id} className="col-12 col-md-6 col-xl-4">
                <div className={`rr-card p-3 h-100 ${!p.is_active ? 'opacity-75 bg-light' : ''}`}>
                  <div className="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div>
                      <div className="fw-bold">
                        {p.product_name}{' '}
                        {!p.is_active && <span className="badge bg-secondary ms-1">Inactive</span>}
                      </div>
                      <div className="small text-muted">{p.category_name}</div>
                    </div>
                    <div className="d-flex gap-1">
                      <button type="button" className="btn btn-sm btn-outline-primary rounded-3" onClick={() => openEdit(p)}>
                        <i className="bi bi-pencil" />
                      </button>
                      <button type="button" className="btn btn-sm btn-outline-danger rounded-3" onClick={() => handleDelete(p)}>
                        <i className="bi bi-trash" />
                      </button>
                    </div>
                  </div>

                  <div className="d-flex justify-content-between small mb-2">
                    <span>Sell: <strong className="text-success">{formatMoney(p.selling_price, currency)}/{p.unit_type}</strong></span>
                    <span className={p.stock_quantity <= p.low_stock_limit ? 'text-danger fw-bold' : ''}>
                      Stock: {p.stock_quantity} {p.unit_type}
                    </span>
                  </div>

                  <div className="border-top pt-2">
                    <div className="d-flex flex-wrap gap-1 mb-2">
                      {p.barcode && <span className="badge bg-success-subtle text-success border"><i className="bi bi-upc me-1" />{p.barcode}</span>}
                      {p.alternate_barcode && <span className="badge bg-light text-dark border">{p.alternate_barcode}</span>}
                      {p.extra_barcodes.map((b) => (
                        <span key={b.id} className="badge bg-light text-dark border d-inline-flex align-items-center gap-1">
                          {b.barcode}
                          <button
                            type="button"
                            className="btn-close ms-1"
                            style={{ fontSize: '0.55rem' }}
                            onClick={() => handleRemoveExtraBarcode(b.id)}
                          />
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-success w-100 rounded-3"
                      onClick={() => openScanner({ type: 'extra', productId: p.id })}
                    >
                      <i className="bi bi-camera me-1" />
                      Scan Extra Barcode
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {showModal && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
            <form
              className="modal-content rounded-4 border-0 shadow"
              onSubmit={(e) => {
                e.preventDefault();
                saveProduct(false);
              }}
            >
              <div className="modal-header pb-2">
                <div>
                  <h5 className="modal-title fw-bold mb-0">{editing ? 'Edit Product' : 'Quick Add Scanned Product'}</h5>
                  <div className="small text-muted">
                    Barcode: <strong className="text-success">{form.barcode || '—'}</strong>
                  </div>
                </div>
                <button type="button" className="btn-close" onClick={() => setShowModal(false)} />
              </div>
              <div className="modal-body pt-2">
                {error && <div className="alert alert-danger small py-2 mb-2">{error}</div>}

                {lookingUpName && (
                  <div className="alert alert-info small py-2 mb-2 d-flex align-items-center gap-2">
                    <span className="spinner-border spinner-border-sm" />
                    Detecting product name from barcode automatically…
                  </div>
                )}
                {!lookingUpName && lookupBadge && (
                  <div className={`alert small py-2 mb-2 ${lookupBadge.type === 'success' ? 'alert-success' : 'alert-secondary'}`}>
                    <i className={`bi ${lookupBadge.type === 'success' ? 'bi-magic' : 'bi-info-circle'} me-1`} />
                    {lookupBadge.text}
                  </div>
                )}

                <div className="row g-2">
                  {/* Selling price front & center */}
                  <div className="col-12">
                    <label className="form-label small fw-bold text-success mb-1">
                      Selling Price ({currency}) *
                    </label>
                    <input
                      ref={priceInputRef}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="Enter selling price (e.g. 30)"
                      className="form-control rr-touch-input fw-bold fs-5 border-success"
                      value={form.selling_price}
                      onChange={(e) => setForm({ ...form, selling_price: e.target.value })}
                    />
                  </div>

                  <div className="col-12">
                    <label className="form-label small fw-semibold mb-1">Product Name *</label>
                    <input
                      ref={nameInputRef}
                      type="text"
                      className="form-control rr-touch-input"
                      placeholder={lookingUpName ? 'Looking up…' : 'Product name'}
                      required
                      value={form.product_name}
                      onChange={(e) => setForm({ ...form, product_name: e.target.value })}
                    />
                  </div>

                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">Unit</label>
                    <select
                      className="form-select rr-touch-input"
                      value={form.unit_type}
                      onChange={(e) => setForm({ ...form, unit_type: e.target.value })}
                    >
                      {UNIT_TYPES.map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">Opening Stock</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      min="0"
                      className="form-control rr-touch-input"
                      value={form.stock_quantity}
                      onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                    />
                  </div>

                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">Category</label>
                    <select
                      className="form-select rr-touch-input"
                      value={form.category_id}
                      onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className="col-6">
                    <label className="form-label small fw-semibold mb-1">Low Stock Limit</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.001"
                      min="0"
                      className="form-control rr-touch-input"
                      value={form.low_stock_limit}
                      onChange={(e) => setForm({ ...form, low_stock_limit: e.target.value })}
                    />
                  </div>

                  <div className="col-12">
                    <label className="form-label small fw-semibold mb-1">Primary Barcode *</label>
                    <div className="input-group">
                      <input
                        id="product-barcode-input"
                        type="text"
                        readOnly
                        required={!editing}
                        className="form-control rr-touch-input bg-light fw-bold"
                        placeholder="Tap Scan Barcode →"
                        value={form.barcode}
                      />
                      <button
                        type="button"
                        className="btn btn-success fw-semibold px-3"
                        onClick={() => openScanner({ type: 'primary' })}
                      >
                        <i className="bi bi-camera-fill me-1" /> Scan Barcode
                      </button>
                    </div>
                  </div>
                  <div className="col-12">
                    <label className="form-label small fw-semibold mb-1">Alternate Barcode (Optional)</label>
                    <div className="input-group input-group-sm">
                      <input type="text" readOnly className="form-control bg-light" placeholder="Tap Scan →" value={form.alternate_barcode} />
                      <button type="button" className="btn btn-outline-success" onClick={() => openScanner({ type: 'alternate' })}>
                        <i className="bi bi-camera me-1" /> Scan
                      </button>
                      {form.alternate_barcode && (
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          onClick={() => setForm((prev) => ({ ...prev, alternate_barcode: '' }))}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="col-12 mt-2">
                    <div className="form-check">
                      <input
                        id="prod-active"
                        type="checkbox"
                        className="form-check-input"
                        checked={form.is_active}
                        onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                      />
                      <label htmlFor="prod-active" className="form-check-label small fw-semibold">
                        Active (ready for billing)
                      </label>
                    </div>
                  </div>
                </div>
              </div>
              <div className="modal-footer d-flex gap-2">
                {!editing && (
                  <button
                    type="button"
                    className="btn btn-outline-success flex-fill fw-semibold rounded-3"
                    disabled={saving}
                    onClick={() => saveProduct(true)}
                  >
                    <i className="bi bi-upc-scan me-1" />
                    Save & Scan Next
                  </button>
                )}
                <button type="submit" className="btn rr-btn-primary flex-fill" disabled={saving}>
                  {saving ? (
                    <>
                      <span className="spinner-border spinner-border-sm me-2" />
                      Saving…
                    </>
                  ) : editing ? 'Save Changes' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <BarcodeScanner
        open={Boolean(scanTarget)}
        onClose={() => setScanTarget(null)}
        onScan={handleBarcodeScanned}
        lastFeedback={scanFeedback}
        singleShot
        title={scanTarget?.type === 'alternate' ? 'Scan Alternate Barcode' : scanTarget?.type === 'extra' ? 'Scan Extra Barcode' : 'Scan Product Barcode'}
      />
    </AppLayout>
  );
}
