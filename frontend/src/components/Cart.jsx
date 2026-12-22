import CartItem from './CartItem.jsx';
import { formatMoney } from '../services/money';

export default function Cart({
  items,
  totals,
  discountType,
  discountValue,
  onDiscountTypeChange,
  onDiscountValueChange,
  onUpdateQuantity,
  onChangeUnit,
  onRemove,
  onClearCart,
  maxCashierDiscountPercent = 10,
  isAdmin = false,
  currencySymbol = '₹'
}) {
  return (
    <div className="rr-card p-3 mb-3">
      <div className="d-flex align-items-center justify-content-between mb-2">
        <div className="fw-bold d-flex align-items-center gap-2">
          <i className="bi bi-cart3 text-success fs-5" />
          <span>Billing Cart</span>
          <span className="badge bg-success rounded-pill">{items.length}</span>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            className="btn btn-sm btn-outline-danger rounded-3 py-1"
            onClick={onClearCart}
          >
            Clear Cart
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="text-center py-4 px-2 text-muted bg-light rounded-3 border border-dashed">
          <i className="bi bi-basket2 fs-1 text-secondary opacity-50 d-block mb-2" />
          <div className="fw-semibold text-dark">Cart is empty</div>
          <div className="small">Scan a barcode or search products above to add items to this bill.</div>
        </div>
      ) : (
        <>
          <div style={{ maxHeight: 360, overflowY: 'auto' }}>
            {items.map((item) => (
              <CartItem
                key={item.cartKey}
                item={item}
                currencySymbol={currencySymbol}
                onUpdateQuantity={onUpdateQuantity}
                onChangeUnit={onChangeUnit}
                onRemove={onRemove}
              />
            ))}
          </div>

          <div className="mt-3 pt-2 border-top">
            <div className="row g-2 align-items-center mb-2">
              <div className="col-5">
                <label className="small fw-semibold text-muted mb-0">
                  Discount {!isAdmin && `(max ${Number(maxCashierDiscountPercent)}%)`}
                </label>
              </div>
              <div className="col-7">
                <div className="input-group input-group-sm">
                  <select
                    className="form-select flex-grow-0"
                    style={{ width: 64 }}
                    value={discountType}
                    onChange={(e) => onDiscountTypeChange(e.target.value)}
                  >
                    <option value="amount">{currencySymbol}</option>
                    <option value="percent">%</option>
                  </select>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    className="form-control text-end"
                    placeholder="0.00"
                    value={discountValue}
                    onChange={(e) => onDiscountValueChange(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="d-flex justify-content-between small mb-1">
              <span className="text-muted">Subtotal</span>
              <span className="fw-semibold">{formatMoney(totals.subtotal, currencySymbol)}</span>
            </div>
            <div className="d-flex justify-content-between small mb-2">
              <span className="text-muted">Discount</span>
              <span className="fw-semibold text-danger">−{formatMoney(totals.discount, currencySymbol)}</span>
            </div>
            <div className="d-flex justify-content-between align-items-center bg-success-subtle rounded-3 px-3 py-2">
              <span className="fw-bold text-success">GRAND TOTAL</span>
              <span className="fw-bolder text-success" style={{ fontSize: '1.5rem', fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(totals.grandTotal, currencySymbol)}
              </span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
