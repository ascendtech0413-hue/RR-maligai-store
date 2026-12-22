import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppLayout from '../components/AppLayout.jsx';
import api, { getApiErrorMessage } from '../services/api';
import { formatMoney } from '../services/money';
import { useAuth } from '../context/AuthContext.jsx';

export default function Dashboard() {
  const { settings } = useAuth();
  const currency = settings.currency_symbol || '₹';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: resp } = await api.get('/dashboard/summary');
      setData(resp);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load dashboard summary.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const s = data?.summary;
  const maxChart = Math.max(1, ...(data?.weekly_chart || []).map((d) => Number(d.total_sales || 0)));

  return (
    <AppLayout title="Admin Dashboard">
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div>
          <h1 className="h5 fw-bold mb-0">Today&apos;s Store Overview</h1>
          <div className="small text-muted">Sales from Google Sheets · Inventory from Supabase</div>
        </div>
        <button type="button" className="btn btn-sm btn-outline-secondary rounded-3" onClick={loadDashboard}>
          <i className="bi bi-arrow-clockwise me-1" /> Refresh
        </button>
      </div>

      {data && !data.sheets_available && (
        <div className="alert alert-warning small py-2 mb-3">
          <i className="bi bi-exclamation-triangle-fill me-1" />
          <strong>Google Sheets unavailable:</strong> {data.sheets_error || 'Configure GOOGLE_APPS_SCRIPT_WEB_APP_URL and GOOGLE_APPS_SCRIPT_SECRET in backend/.env.'}
        </div>
      )}
      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      <div className="d-flex flex-wrap gap-2 mb-3">
        <Link to="/billing" className="btn btn-sm rr-btn-primary px-3" style={{ minHeight: 36 }}>
          <i className="bi bi-upc-scan me-1" /> Open Billing
        </Link>
        <Link to="/products" className="btn btn-sm btn-outline-dark rounded-3">Products (Supabase)</Link>
        <Link to="/categories" className="btn btn-sm btn-outline-dark rounded-3">Categories</Link>
        <Link to="/inventory" className="btn btn-sm btn-outline-dark rounded-3">Inventory</Link>
        <Link to="/cashiers" className="btn btn-sm btn-outline-dark rounded-3">Users</Link>
        <Link to="/reports" className="btn btn-sm btn-outline-dark rounded-3">Reports (Sheets)</Link>
        <Link to="/settings" className="btn btn-sm btn-outline-dark rounded-3">Settings</Link>
      </div>

      {loading && !data ? (
        <div className="text-center py-5"><div className="spinner-border text-success" /></div>
      ) : s ? (
        <>
          <div className="row g-2 g-md-3 mb-3">
            <div className="col-6 col-lg-3">
              <div className="rr-stat-card border-success-subtle">
                <div className="rr-stat-label">Today&apos;s Sales</div>
                <div className="rr-stat-value text-success">{formatMoney(s.today_total_sales, currency)}</div>
                <div className="small text-muted">{s.today_bills} invoice{s.today_bills === 1 ? '' : 's'}</div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="rr-stat-card">
                <div className="rr-stat-label">Cash / UPI</div>
                <div className="fw-bold fs-6 mt-1">Cash: {formatMoney(s.cash_collection, currency)}</div>
                <div className="fw-bold fs-6 text-primary">UPI: {formatMoney(s.upi_collection, currency)}</div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="rr-stat-card">
                <div className="rr-stat-label">Active Products</div>
                <div className="rr-stat-value">{s.total_products}</div>
                <div className={`small ${s.low_stock_count > 0 ? 'text-danger fw-semibold' : 'text-muted'}`}>
                  {s.low_stock_count} low stock alert{s.low_stock_count === 1 ? '' : 's'}
                </div>
              </div>
            </div>
            <div className="col-6 col-lg-3">
              <div className="rr-stat-card">
                <div className="rr-stat-label">Items Sold Today</div>
                <div className="rr-stat-value">{Number(s.today_items_sold || 0)}</div>
                <div className="small text-muted">Discounts: {formatMoney(s.today_discount, currency)}</div>
              </div>
            </div>
          </div>

          {/* 7-Day Live Sales Bar Chart from Google Sheets */}
          <div className="rr-card p-3 mb-3">
            <h2 className="h6 fw-bold mb-3">Daily Sales Chart (Last 7 Days · Google Sheets)</h2>
            {(data.weekly_chart || []).length === 0 ? (
              <div className="small text-muted text-center py-3">No sales recorded in the last 7 days.</div>
            ) : (
              <div className="d-flex align-items-end gap-2" style={{ height: 140 }}>
                {data.weekly_chart.map((d) => {
                  const pct = Math.max(6, Math.round((Number(d.total_sales || 0) / maxChart) * 100));
                  return (
                    <div key={d.sale_date} className="flex-fill text-center d-flex flex-column justify-content-end h-100">
                      <div className="small fw-semibold text-success mb-1" style={{ fontSize: '0.68rem' }}>
                        {Math.round(Number(d.total_sales || 0))}
                      </div>
                      <div
                        className="rounded-top bg-success mx-auto w-75"
                        style={{ height: `${pct}%`, minHeight: 8 }}
                        title={`${d.sale_date}: ${formatMoney(d.total_sales, currency)} (${d.bills} bills)`}
                      />
                      <div className="text-muted mt-1" style={{ fontSize: '0.68rem' }}>
                        {d.sale_date.slice(5)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="row g-3">
            <div className="col-12 col-lg-7">
              <div className="rr-card p-3 h-100">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h2 className="h6 fw-bold mb-0">Recent Invoices</h2>
                  <Link to="/sales" className="small fw-semibold text-success text-decoration-none">View All</Link>
                </div>
                {(data.recent_sales || []).length === 0 ? (
                  <div className="text-muted small py-4 text-center">No invoices recorded in Google Sheets yet.</div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-sm align-middle mb-0 small">
                      <thead className="table-light">
                        <tr><th>Invoice</th><th>Date / Time</th><th>Cashier</th><th>Pay</th><th className="text-end">Total</th></tr>
                      </thead>
                      <tbody>
                        {data.recent_sales.map((sale) => (
                          <tr key={sale.invoice_id}>
                            <td className="fw-bold">{sale.invoice_id}</td>
                            <td>{sale.date} {sale.time}</td>
                            <td>{sale.cashier_name}</td>
                            <td>{sale.payment_method}</td>
                            <td className="text-end fw-semibold">{formatMoney(sale.grand_total, currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="col-12 col-lg-5">
              <div className="rr-card p-3 mb-3">
                <h2 className="h6 fw-bold mb-2">Best-Selling Products Today</h2>
                {(data.top_products || []).length === 0 ? (
                  <div className="text-muted small py-3 text-center">No product sales yet today.</div>
                ) : (
                  <ul className="list-group list-group-flush small">
                    {data.top_products.map((p, idx) => (
                      <li key={idx} className="list-group-item px-0 d-flex justify-content-between align-items-center">
                        <div>
                          <div className="fw-semibold">{p.product_name}</div>
                          <div className="text-muted">Qty: {Number(p.total_quantity)} {p.unit}</div>
                        </div>
                        <span className="fw-bold text-success">{formatMoney(p.revenue, currency)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rr-card p-3">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h2 className="h6 fw-bold mb-0 text-danger">
                    <i className="bi bi-exclamation-triangle me-1" /> Low Stock (Supabase)
                  </h2>
                  <Link to="/inventory" className="small fw-semibold text-success text-decoration-none">Manage</Link>
                </div>
                {(data.low_stock_products || []).length === 0 ? (
                  <div className="text-success small py-2">All active products are above their low-stock limit.</div>
                ) : (
                  <ul className="list-group list-group-flush small">
                    {data.low_stock_products.map((p) => (
                      <li key={p.id} className="list-group-item px-0 d-flex justify-content-between">
                        <span className="fw-semibold">{p.product_name}</span>
                        <span className="text-danger fw-bold">
                          {Number(p.stock_quantity)} / {Number(p.low_stock_limit)} {p.unit_type}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </AppLayout>
  );
}
