import { useCallback, useEffect, useState } from 'react';
import AppLayout from '../components/AppLayout.jsx';
import { formatSupabaseError, listProducts, updateProduct } from '../services/productService';

export default function Inventory() {
  const [products, setProducts] = useState([]);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [adjustTarget, setAdjustTarget] = useState(null);
  const [mode, setMode] = useState('add');
  const [qty, setQty] = useState('');
  const [saving, setSaving] = useState(false);

  const loadStock = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listProducts({ search, includeInactive: false, lowStockOnly });
      setProducts(rows);
    } catch (err) {
      setError(formatSupabaseError(err, 'Failed to load inventory from Supabase.'));
    } finally {
      setLoading(false);
    }
  }, [search, lowStockOnly]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setSaving(true);
    setError('');
    setMsg('');
    try {
      const val = Number(qty);
      if (!Number.isFinite(val)) throw new Error('Enter a valid quantity.');
      const nextStock = mode === 'set' ? val : Number((adjustTarget.stock_quantity + val).toFixed(3));
      if (nextStock < 0) throw new Error('Stock quantity cannot be negative.');
      await updateProduct(adjustTarget.id, { stock_quantity: nextStock });
      setMsg(`Updated stock for "${adjustTarget.product_name}" to ${nextStock} ${adjustTarget.unit_type}.`);
      setAdjustTarget(null);
      setQty('');
      await loadStock();
    } catch (err) {
      setError(formatSupabaseError(err, err.message));
    } finally {
      setSaving(false);
    }
  };

  const lowCount = products.filter((p) => p.stock_quantity <= p.low_stock_limit).length;
  const outCount = products.filter((p) => p.stock_quantity <= 0).length;

  return (
    <AppLayout title="Inventory (Supabase)">
      <div className="row g-2 mb-3">
        <div className="col-4">
          <div className="rr-stat-card py-2">
            <div className="rr-stat-label">Active SKUs</div>
            <div className="fw-bolder fs-4">{products.length}</div>
          </div>
        </div>
        <div className="col-4">
          <div className="rr-stat-card py-2 border-warning-subtle">
            <div className="rr-stat-label">Low Stock</div>
            <div className="fw-bolder fs-4 text-warning">{lowCount}</div>
          </div>
        </div>
        <div className="col-4">
          <div className="rr-stat-card py-2 border-danger-subtle">
            <div className="rr-stat-label">Out of Stock</div>
            <div className="fw-bolder fs-4 text-danger">{outCount}</div>
          </div>
        </div>
      </div>

      {msg && <div className="alert alert-success small py-2 mb-2">{msg}</div>}
      {error && !adjustTarget && <div className="alert alert-danger small py-2 mb-2">{error}</div>}

      <div className="rr-card p-3 mb-3">
        <div className="row g-2 align-items-center">
          <div className="col-12 col-sm-8">
            <input
              type="search"
              className="form-control rr-touch-input"
              placeholder="Search product name or barcode…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="col-12 col-sm-4">
            <div className="form-check">
              <input
                id="low-stock-filter"
                type="checkbox"
                className="form-check-input"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
              />
              <label htmlFor="low-stock-filter" className="form-check-label small fw-semibold">
                Low stock alerts only
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="rr-card p-2 p-sm-3">
        {loading ? (
          <div className="text-center py-4"><div className="spinner-border text-success" /></div>
        ) : (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th>Product</th>
                  <th className="text-end">Stock</th>
                  <th className="text-end">Limit</th>
                  <th className="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const isLow = p.stock_quantity <= p.low_stock_limit;
                  return (
                    <tr key={p.id} className={isLow ? 'table-warning' : ''}>
                      <td>
                        <div className="fw-bold">{p.product_name}</div>
                        <div className="text-muted">{p.category_name}</div>
                      </td>
                      <td className={`text-end fw-bold ${p.stock_quantity <= 0 ? 'text-danger' : ''}`}>
                        {p.stock_quantity} {p.unit_type}
                      </td>
                      <td className="text-end text-muted">{p.low_stock_limit}</td>
                      <td className="text-end">
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-success rounded-3"
                          onClick={() => {
                            setAdjustTarget(p);
                            setMode('add');
                            setQty('');
                          }}
                        >
                          Update
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {adjustTarget && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 1080 }}>
          <div className="modal-dialog modal-dialog-centered">
            <form className="modal-content rounded-4 border-0 shadow" onSubmit={handleAdjustSubmit}>
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Update Stock: {adjustTarget.product_name}</h5>
                <button type="button" className="btn-close" onClick={() => setAdjustTarget(null)} />
              </div>
              <div className="modal-body">
                {error && <div className="alert alert-danger small py-2">{error}</div>}
                <div className="small text-muted mb-3">
                  Current Stock: <strong>{adjustTarget.stock_quantity} {adjustTarget.unit_type}</strong>
                </div>
                <div className="mb-3">
                  <label className="form-label small fw-semibold">Update Mode</label>
                  <select className="form-select rr-touch-input" value={mode} onChange={(e) => setMode(e.target.value)}>
                    <option value="add">Add / Subtract Quantity (+/-)</option>
                    <option value="set">Set Exact Stock Quantity</option>
                  </select>
                </div>
                <div>
                  <label className="form-label small fw-semibold">Quantity ({adjustTarget.unit_type})</label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    className="form-control rr-touch-input"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline-secondary" onClick={() => setAdjustTarget(null)}>Cancel</button>
                <button type="submit" className="btn rr-btn-primary px-4" disabled={saving}>
                  {saving ? 'Updating…' : 'Save Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
