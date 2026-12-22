import { formatMoney, toDec } from '../services/money';

export default function PaymentSelector({
  total,
  method,
  onMethodChange,
  cashReceived,
  onCashReceivedChange,
  upiAmount,
  onUpiAmountChange,
  upiConfirmed,
  onUpiConfirmedChange,
  upiRef,
  onUpiRefChange,
  currencySymbol = '₹'
}) {
  const totalDec = toDec(total);
  const cashDec = toDec(cashReceived);
  const upiDec = toDec(upiAmount);

  const changeAmount =
    method === 'CASH'
      ? cashDec.minus(totalDec)
      : method === 'SPLIT'
        ? cashDec.plus(upiDec).minus(totalDec)
        : toDec(0);

  const quickCashValues = (() => {
    const t = Math.ceil(totalDec.toNumber());
    const set = new Set([t]);
    [50, 100, 200, 500, 2000].forEach((denom) => {
      const rounded = Math.ceil(t / denom) * denom;
      if (rounded >= t && rounded > 0) set.add(rounded);
    });
    return [...set].sort((a, b) => a - b).slice(0, 4);
  })();

  return (
    <div className="rr-card p-3 mb-3">
      <div className="small fw-bold text-muted text-uppercase mb-2">
        <i className="bi bi-wallet2 me-1" />
        Payment Method
      </div>

      <div className="btn-group w-100 mb-3" role="group" aria-label="Payment method">
        {[
          { key: 'CASH', label: 'Cash', icon: 'bi-cash-coin' },
          { key: 'UPI', label: 'UPI', icon: 'bi-qr-code' },
          { key: 'SPLIT', label: 'Split', icon: 'bi-pie-chart' }
        ].map((opt) => (
          <button
            key={opt.key}
            type="button"
            className={`btn fw-semibold py-2 ${
              method === opt.key ? 'btn-success' : 'btn-outline-secondary'
            }`}
            onClick={() => onMethodChange(opt.key)}
          >
            <i className={`bi ${opt.icon} me-1`} />
            {opt.label}
          </button>
        ))}
      </div>

      {method === 'CASH' && (
        <div>
          <label className="form-label small fw-semibold mb-1">Amount Received ({currencySymbol})</label>
          <input
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className="form-control rr-touch-input fw-bold"
            placeholder={totalDec.toFixed(2)}
            value={cashReceived}
            onChange={(e) => onCashReceivedChange(e.target.value)}
          />
          {totalDec.gt(0) && (
            <div className="d-flex flex-wrap gap-2 mt-2">
              {quickCashValues.map((val) => (
                <button
                  key={val}
                  type="button"
                  className="btn btn-sm btn-outline-success rounded-pill px-3 fw-semibold"
                  onClick={() => onCashReceivedChange(String(val))}
                >
                  {currencySymbol}{val}
                </button>
              ))}
            </div>
          )}
          <div
            className={`d-flex justify-content-between align-items-center rounded-3 px-3 py-2 mt-3 fw-bold ${
              changeAmount.gte(0) ? 'bg-light text-dark' : 'bg-danger-subtle text-danger'
            }`}
          >
            <span>{changeAmount.gte(0) ? 'Change / Balance' : 'Short By'}</span>
            <span style={{ fontSize: '1.15rem' }}>
              {formatMoney(changeAmount.abs(), currencySymbol)}
            </span>
          </div>
        </div>
      )}

      {method === 'UPI' && (
        <div>
          <div className="alert alert-warning py-2 small mb-2">
            <i className="bi bi-exclamation-triangle-fill me-1" />
            Do not complete the bill until you verify the UPI payment arrived in the store account.
          </div>
          <label className="form-label small fw-semibold mb-1">UPI Reference / Last 4 digits (optional)</label>
          <input
            type="text"
            className="form-control rr-touch-input mb-2"
            placeholder="e.g. GPay / PhonePe ref"
            value={upiRef}
            onChange={(e) => onUpiRefChange(e.target.value)}
          />
          <div className="form-check bg-light rounded-3 p-3 border">
            <input
              id="upi-confirm-check"
              type="checkbox"
              className="form-check-input"
              checked={upiConfirmed}
              onChange={(e) => onUpiConfirmedChange(e.target.checked)}
              style={{ transform: 'scale(1.25)', marginRight: 8 }}
            />
            <label htmlFor="upi-confirm-check" className="form-check-label fw-bold text-dark ms-1">
              I confirm {formatMoney(totalDec, currencySymbol)} UPI payment was received.
            </label>
          </div>
        </div>
      )}

      {method === 'SPLIT' && (
        <div>
          <div className="row g-2 mb-2">
            <div className="col-6">
              <label className="form-label small fw-semibold mb-1">UPI Amount ({currencySymbol})</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                className="form-control rr-touch-input fw-bold"
                value={upiAmount}
                onChange={(e) => onUpiAmountChange(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="col-6">
              <label className="form-label small fw-semibold mb-1">Cash Received ({currencySymbol})</label>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                className="form-control rr-touch-input fw-bold"
                value={cashReceived}
                onChange={(e) => onCashReceivedChange(e.target.value)}
                placeholder="0.00"
              />
            </div>
          </div>
          <div className="form-check bg-light rounded-3 p-2 ps-4 border mb-2">
            <input
              id="split-upi-confirm"
              type="checkbox"
              className="form-check-input"
              checked={upiConfirmed}
              onChange={(e) => onUpiConfirmedChange(e.target.checked)}
            />
            <label htmlFor="split-upi-confirm" className="form-check-label small fw-semibold">
              Confirm UPI portion ({formatMoney(upiDec, currencySymbol)}) was received
            </label>
          </div>
          <div
            className={`d-flex justify-content-between align-items-center rounded-3 px-3 py-2 fw-bold ${
              changeAmount.gte(0) ? 'bg-light text-dark' : 'bg-danger-subtle text-danger'
            }`}
          >
            <span>{changeAmount.gte(0) ? 'Cash Change' : 'Remaining Due'}</span>
            <span>{formatMoney(changeAmount.abs(), currencySymbol)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
