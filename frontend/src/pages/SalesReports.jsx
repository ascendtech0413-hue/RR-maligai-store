import { useCallback, useEffect, useState } from 'react';
import AppLayout from '../components/AppLayout.jsx';
import api, { getApiErrorMessage } from '../services/api';
import { formatMoney } from '../services/money';
import { useAuth } from '../context/AuthContext.jsx';

export default function SalesReports() {
  const { settings } = useAuth();
  const currency = settings.currency_symbol || '₹';

  const [period, setPeriod] = useState('daily');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = { period };
      if (period === 'custom' && startDate && endDate) {
        params.start_date = startDate;
        params.end_date = endDate;
      }
      const { data } = await api.get('/reports/sales', { params });
      setReport(data.report || null);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load reports from Google Sheets.'));
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate]);

  useEffect(() => {
    if (period !== 'custom' || (startDate && endDate)) {
      loadReport();
    }
  }, [period, startDate, endDate, loadReport]);

  const handleExportCsv = async (type) => {
    try {
      const params = { period, format: 'csv', type };
      if (period === 'custom' && startDate && endDate) {
        params.start_date = startDate;
        params.end_date = endDate;
      }
      const resp = await api.get('/reports/sales', { params, responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([resp.data], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `rr-maligai-${type}-${period}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'CSV export failed.'));
    }
  };

  return (
    <AppLayout title="Sales Reports (Google Sheets)">
      <div className="rr-card p-3 mb-3">
        <div className="btn-group w-100 mb-2">
          {['daily', 'weekly', 'monthly', 'custom'].map((p) => (
            <button
              key={p}
              type="button"
              className={`btn btn-sm fw-semibold text-capitalize ${period === p ? 'btn-success' : 'btn-outline-secondary'}`}
              onClick={() => setPeriod(p)}
            >
              {p}
            </button>
          ))}
        </div>

        {period === 'custom' && (
          <div className="row g-2 mb-2">
            <div className="col-6">
              <label className="small text-muted">From</label>
              <input type="date" className="form-control form-control-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="col-6">
              <label className="small text-muted">To</label>
              <input type="date" className="form-control form-control-sm" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
        )}

        <div className="d-flex flex-wrap gap-2 mt-2">
          <button type="button" className="btn btn-sm btn-outline-success rounded-3" onClick={() => handleExportCsv('daily')}>
            <i className="bi bi-download me-1" /> Sales CSV
          </button>
          <button type="button" className="btn btn-sm btn-outline-success rounded-3" onClick={() => handleExportCsv('products')}>
            <i className="bi bi-download me-1" /> Products CSV
          </button>
          <button type="button" className="btn btn-sm btn-outline-success rounded-3" onClick={() => handleExportCsv('cashiers')}>
            <i className="bi bi-download me-1" /> Cashiers CSV
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger small py-2 mb-3">{error}</div>}

      {loading ? (
        <div className="text-center py-5"><div className="spinner-border text-success" /></div>
      ) : report ? (
        <>
          <div className="row g-2 mb-3">
            <div className="col-6 col-md-3">
              <div className="rr-stat-card py-2">
                <div className="rr-stat-label">Total Sales</div>
                <div className="fw-bolder fs-5 text-success">{formatMoney(report.summary.total_sales, currency)}</div>
                <div className="small text-muted">{report.summary.bill_count} invoices</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="rr-stat-card py-2">
                <div className="rr-stat-label">Cash Sales</div>
                <div className="fw-bolder fs-5">{formatMoney(report.summary.cash_sales, currency)}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="rr-stat-card py-2">
                <div className="rr-stat-label">UPI Sales</div>
                <div className="fw-bolder fs-5 text-primary">{formatMoney(report.summary.upi_sales, currency)}</div>
              </div>
            </div>
            <div className="col-6 col-md-3">
              <div className="rr-stat-card py-2">
                <div className="rr-stat-label">Discounts / Items</div>
                <div className="fw-bolder fs-5 text-danger">{formatMoney(report.summary.discount, currency)}</div>
                <div className="small text-muted">{Number(report.summary.total_items_sold || 0)} items</div>
              </div>
            </div>
          </div>

          <div className="row g-3">
            <div className="col-12 col-md-6">
              <div className="rr-card p-3 h-100">
                <h2 className="h6 fw-bold mb-2">Cashier-Wise Performance</h2>
                {report.by_cashier.length === 0 ? (
                  <div className="small text-muted">No sales in selected period.</div>
                ) : (
                  <table className="table table-sm small mb-0">
                    <thead className="table-light">
                      <tr><th>Cashier</th><th className="text-end">Bills</th><th className="text-end">Total</th></tr>
                    </thead>
                    <tbody>
                      {report.by_cashier.map((c) => (
                        <tr key={c.cashier_name}>
                          <td className="fw-semibold">{c.cashier_name}</td>
                          <td className="text-end">{c.bills}</td>
                          <td className="text-end fw-bold">{formatMoney(c.total_sales, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="col-12 col-md-6">
              <div className="rr-card p-3 h-100">
                <h2 className="h6 fw-bold mb-2">Daily Breakdown</h2>
                {report.daily_breakdown.length === 0 ? (
                  <div className="small text-muted">No daily records yet.</div>
                ) : (
                  <table className="table table-sm small mb-0">
                    <thead className="table-light">
                      <tr><th>Date</th><th className="text-end">Bills</th><th className="text-end">Total</th></tr>
                    </thead>
                    <tbody>
                      {report.daily_breakdown.map((d) => (
                        <tr key={d.sale_date}>
                          <td className="fw-semibold">{d.sale_date}</td>
                          <td className="text-end">{d.bills}</td>
                          <td className="text-end fw-bold">{formatMoney(d.total_sales, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="col-12">
              <div className="rr-card p-3">
                <h2 className="h6 fw-bold mb-2">Best-Selling Products</h2>
                {report.by_product.length === 0 ? (
                  <div className="small text-muted">No product sales in selected period.</div>
                ) : (
                  <div className="table-responsive">
                    <table className="table table-sm small mb-0">
                      <thead className="table-light">
                        <tr><th>Product</th><th className="text-end">Qty</th><th className="text-end">Revenue</th></tr>
                      </thead>
                      <tbody>
                        {report.by_product.map((p, idx) => (
                          <tr key={idx}>
                            <td className="fw-semibold">{p.product_name}</td>
                            <td className="text-end">{Number(p.total_quantity)} {p.unit}</td>
                            <td className="text-end fw-bold text-success">{formatMoney(p.revenue, currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </AppLayout>
  );
}
