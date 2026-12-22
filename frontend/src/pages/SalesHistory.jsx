import { useCallback, useEffect, useState } from 'react';
import AppLayout from '../components/AppLayout.jsx';
import PrintReceipt from '../components/PrintReceipt.jsx';
import api, { getApiErrorMessage } from '../services/api';
import { getFailedSubmissions, removeFailedSubmission } from '../services/offlineSync';
import { formatMoney } from '../services/money';
import { useAuth } from '../context/AuthContext.jsx';

export default function SalesHistory() {
  const { user, settings } = useAuth();
  const isAdmin = user?.role === 'admin';
  const currency = settings.currency_symbol || '₹';

  const [sales, setSales] = useState([]);
  const [failedQueue, setFailedQueue] = useState([]);
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [selectedSale, setSelectedSale] = useState(null);
  const [retryingId, setRetryingId] = useState(null);

  const loadSales = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const failed = await getFailedSubmissions(user?.id).catch(() => []);
      setFailedQueue(failed);

      if (navigator.onLine) {
        const { data } = await api.get('/sales', {
          params: { search, payment_method: paymentFilter || undefined, limit: 100 }
        });
        setSales(data.sales || []);
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to read invoices from Google Sheets.'));
    } finally {
      setLoading(false);
    }
  }, [search, paymentFilter, user?.id]);

  useEffect(() => {
    loadSales();
  }, [loadSales]);

  const handleOpenInvoice = async (invoiceId) => {
    try {
      const { data } = await api.get(`/sales/${encodeURIComponent(invoiceId)}`);
      if (data?.success && data.invoice) {
        setSelectedSale(data.invoice);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleRetryFailed = async (record) => {
    setRetryingId(record.invoice_id);
    setMsg('');
    setError('');
    try {
      const { data } = await api.post('/sales', record.payload);
      if (data?.success) {
        await removeFailedSubmission(record.invoice_id);
        setMsg(`Invoice ${record.invoice_id} saved to Google Sheets successfully.`);
        await loadSales();
      }
    } catch (err) {
      setError(getApiErrorMessage(err, `Retry failed for ${record.invoice_id}.`));
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <AppLayout title={isAdmin ? 'Invoice History (Google Sheets)' : 'My Invoices'}>
      {failedQueue.length > 0 && (
        <div className="rr-card p-3 mb-3 border-danger bg-danger-subtle">
          <div className="fw-bold text-danger mb-2">
            <i className="bi bi-exclamation-octagon-fill me-1" />
            {failedQueue.length} Failed Submission{failedQueue.length > 1 ? 's' : ''} Waiting to Retry
          </div>
          <div className="small">
            {failedQueue.map((rec) => (
              <div key={rec.invoice_id} className="d-flex flex-wrap justify-content-between align-items-center gap-2 border-top border-danger-subtle py-2">
                <div>
                  <strong>{rec.invoice_id}</strong> — {rec.last_error}
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-danger fw-semibold"
                  disabled={retryingId === rec.invoice_id}
                  onClick={() => handleRetryFailed(rec)}
                >
                  {retryingId === rec.invoice_id ? 'Retrying…' : 'Retry Same ID'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {msg && <div className="alert alert-success small py-2 mb-2">{msg}</div>}
      {error && <div className="alert alert-danger small py-2 mb-2">{error}</div>}

      <div className="rr-card p-3 mb-3">
        <div className="row g-2">
          <div className="col-8">
            <input
              type="search"
              className="form-control rr-touch-input"
              placeholder="Search Invoice ID or cashier name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="col-4">
            <select
              className="form-select rr-touch-input"
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
            >
              <option value="">All Pay</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="SPLIT">Split</option>
            </select>
          </div>
        </div>
      </div>

      <div className="rr-card p-2 p-sm-3">
        {loading ? (
          <div className="text-center py-4"><div className="spinner-border text-success" /></div>
        ) : sales.length === 0 ? (
          <div className="text-center text-muted py-4 small">No invoices found in Google Sheets.</div>
        ) : (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0 small">
              <thead className="table-light">
                <tr>
                  <th>Invoice ID</th>
                  <th>Date / Time</th>
                  <th>Cashier</th>
                  <th>Payment</th>
                  <th className="text-end">Total</th>
                  <th className="text-end">Reprint</th>
                </tr>
              </thead>
              <tbody>
                {sales.map((sale) => (
                  <tr key={sale.invoice_id}>
                    <td>
                      {sale.bill_serial_number && (
                        <div className="fw-bolder text-success">#{sale.bill_serial_number}</div>
                      )}
                      <div className="fw-semibold" style={{ fontSize: '0.78rem' }}>{sale.invoice_id}</div>
                    </td>
                    <td>
                      <div>{sale.date}</div>
                      <div className="text-muted">{sale.time}</div>
                    </td>
                    <td>{sale.cashier_name}</td>
                    <td>{sale.payment_method}</td>
                    <td className="text-end fw-bold">{formatMoney(sale.grand_total, currency)}</td>
                    <td className="text-end">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-success rounded-3"
                        onClick={() => handleOpenInvoice(sale.invoice_id)}
                        title="View Details & Reprint Receipt"
                      >
                        <i className="bi bi-printer" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSale && (
        <PrintReceipt
          sale={selectedSale}
          settings={settings}
          isReprint
          onClose={() => setSelectedSale(null)}
        />
      )}
    </AppLayout>
  );
}
