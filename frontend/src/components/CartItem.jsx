import { calcCartItem, formatMoney, getAllowedBillingUnits } from '../services/money';

export default function CartItem({ item, currencySymbol = '₹', onUpdateQuantity, onChangeUnit, onRemove }) {
  const line = calcCartItem(item);
  const allowedUnits = getAllowedBillingUnits(item.unit_type);
  const isWeightOrVolume = ['kg', 'gram', 'litre'].includes(item.unit_type);

  const step = item.billing_unit === 'gram' || item.billing_unit === 'ml' ? 50 : isWeightOrVolume ? 0.25 : 1;

  const handleStep = (dir) => {
    const next = Math.max(0, Number((Number(item.quantity) + dir * step).toFixed(3)));
    if (next <= 0) {
      onRemove(item.cartKey);
    } else {
      onUpdateQuantity(item.cartKey, next);
    }
  };

  return (
    <div className="border-bottom py-2 px-1">
      <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
        <div className="min-w-0">
          <div className="fw-bold text-dark text-break">{item.product_name}</div>
          <div className="small text-muted">
            {formatMoney(item.selling_price, currencySymbol)} / {item.unit_type}
          </div>
        </div>
        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          <div className="fw-bold text-dark" style={{ fontVariantNumeric: 'tabular-nums' }}>
            {formatMoney(line.lineTotal, currencySymbol)}
          </div>
          <button
            type="button"
            className="btn btn-sm btn-link text-danger p-0"
            onClick={() => onRemove(item.cartKey)}
            title="Remove item"
            aria-label={`Remove ${item.product_name}`}
          >
            <i className="bi bi-trash3 fs-6" />
          </button>
        </div>
      </div>

      <div className="d-flex align-items-center gap-2 mt-1">
        <div className="d-flex align-items-center gap-1">
          <button
            type="button"
            className="btn btn-outline-secondary rr-qty-btn"
            onClick={() => handleStep(-1)}
            aria-label="Decrease quantity"
          >
            −
          </button>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0.001"
            className="form-control form-control-sm text-center fw-bold"
            style={{ width: 78, minHeight: 34, fontSize: 15 }}
            value={item.quantity}
            onChange={(e) => {
              const raw = e.target.value;
              if (raw === '') {
                onUpdateQuantity(item.cartKey, '');
                return;
              }
              const val = Number(raw);
              if (Number.isFinite(val) && val >= 0) {
                onUpdateQuantity(item.cartKey, raw);
              }
            }}
            onBlur={() => {
              if (!item.quantity || Number(item.quantity) <= 0) {
                onUpdateQuantity(item.cartKey, item.billing_unit === 'gram' || item.billing_unit === 'ml' ? 250 : 1);
              }
            }}
          />
          <button
            type="button"
            className="btn btn-outline-success rr-qty-btn"
            onClick={() => handleStep(1)}
            aria-label="Increase quantity"
          >
            +
          </button>
        </div>

        {allowedUnits.length > 1 ? (
          <select
            className="form-select form-select-sm fw-semibold"
            style={{ width: 82, minHeight: 34 }}
            value={item.billing_unit}
            onChange={(e) => onChangeUnit(item.cartKey, e.target.value)}
          >
            {allowedUnits.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
        ) : (
          <span className="small text-muted fw-semibold">{item.billing_unit}</span>
        )}

        {item.billing_unit !== item.unit_type && (
          <span className="small text-success ms-auto">
            = {line.baseQuantity} {item.unit_type}
          </span>
        )}
      </div>
    </div>
  );
}
