import { formatNumber, formatQtyLabel } from '../services/money';

/**
 * Single Customer Thermal Receipt (58mm / 80mm)
 * Compact Buddies Kitchen POS inspired layout — never prints a kitchen copy.
 */
export default function Receipt({ sale, settings = {}, paperWidth }) {
  if (!sale) return null;

  const width = paperWidth || settings.paper_width || '58mm';
  const symbol = settings.currency_symbol || '₹';
  const footerLines = String(settings.receipt_footer || 'Thank you!\nVisit Again.').split('\n');
  const items = sale.items || [];
  const displayInvoice = sale.invoice_id || sale.invoice_number;
  const displayDate = sale.date || '';
  const displayTime = sale.time || '';
  const displayGrandTotal = sale.grand_total ?? sale.total ?? '0.00';

  return (
    <div className={`thermal-receipt paper-${width}`}>
      <div className="thermal-receipt-center">
        <div className="thermal-receipt-title">{settings.store_name || 'RR MALIGAI STORE'}</div>
        {settings.store_address && <div>{settings.store_address}</div>}
        {settings.store_phone && <div>Ph: {settings.store_phone}</div>}
        {settings.gstin && <div>GSTIN: {settings.gstin}</div>}
      </div>

      <div className="thermal-divider" />

      <div className="thermal-meta-row">
        <span>Invoice No:</span>
        <strong>{displayInvoice}</strong>
      </div>
      <div className="thermal-meta-row">
        <span>Date: {displayDate}</span>
        <span>Time: {displayTime}</span>
      </div>
      <div className="thermal-meta-row">
        <span>Cashier:</span>
        <span>{sale.cashier_name}</span>
      </div>

      <div className="thermal-divider" />

      <div className="thermal-item-cols fw-bold">
        <span className="col-qty">QTY</span>
        <span className="col-rate">RATE</span>
        <span className="col-amt">AMOUNT</span>
      </div>

      <div className="thermal-divider" />

      {items.map((item, idx) => (
        <div key={idx}>
          <div className="thermal-item-name">{item.product_name}</div>
          <div className="thermal-item-cols">
            <span className="col-qty">
              {formatQtyLabel(item.billing_quantity ?? item.quantity, item.unit)}
            </span>
            <span className="col-rate">{formatNumber(item.unit_price)}</span>
            <span className="col-amt">{formatNumber(item.item_total)}</span>
          </div>
        </div>
      ))}

      <div className="thermal-divider" />

      <div className="thermal-total-row">
        <span>Subtotal:</span>
        <span>{symbol}{formatNumber(sale.subtotal)}</span>
      </div>
      <div className="thermal-total-row">
        <span>Discount:</span>
        <span>{symbol}{formatNumber(sale.discount)}</span>
      </div>

      <div className="thermal-divider" />

      <div className="thermal-total-row thermal-grand-total">
        <span>TOTAL:</span>
        <span>{symbol}{formatNumber(displayGrandTotal)}</span>
      </div>

      <div className="thermal-total-row">
        <span>Payment:</span>
        <span>{sale.payment_method}</span>
      </div>
      {Number(sale.cash_amount) > 0 && (
        <div className="thermal-total-row">
          <span>Cash:</span>
          <span>{symbol}{formatNumber(sale.cash_amount)}</span>
        </div>
      )}
      {Number(sale.upi_amount) > 0 && (
        <div className="thermal-total-row">
          <span>UPI:</span>
          <span>{symbol}{formatNumber(sale.upi_amount)}</span>
        </div>
      )}
      {sale.amount_paid !== undefined && (
        <div className="thermal-total-row">
          <span>Paid:</span>
          <span>{symbol}{formatNumber(sale.amount_paid)}</span>
        </div>
      )}
      {sale.change_amount !== undefined && Number(sale.change_amount) > 0 && (
        <div className="thermal-total-row">
          <span>Change:</span>
          <span>{symbol}{formatNumber(sale.change_amount)}</span>
        </div>
      )}

      <div className="thermal-divider" />

      <div className="thermal-receipt-center">
        {footerLines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
    </div>
  );
}
