import { formatNumber, formatQtyLabel } from '../services/money';

function formatReceiptDate(rawDate) {
  if (!rawDate) return '';
  const s = String(rawDate).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return s;
}

/**
 * Single Customer Thermal Receipt (58mm / 80mm)
 * Strongly highlights:
 *   A. Shop Name (RR MALIGAI STORE) — large, bold, centered
 *   B. TOTAL TO PAY (₹ XXX.XX) — largest financial figure, bold, double-bordered box
 * Shows short daily Bill No (e.g. 0001) prominently + full unique Invoice ID.
 */
export default function Receipt({ sale, settings = {}, paperWidth }) {
  if (!sale) return null;

  const width = paperWidth || settings.paper_width || '58mm';
  const symbol = settings.currency_symbol || '₹';
  const footerText = settings.receipt_footer || 'THANK YOU! VISIT AGAIN';
  const footerLines = String(footerText).split('\n');
  const items = sale.items || [];
  const invoiceId = sale.invoice_id || sale.invoice_number || '';
  const billSerial =
    sale.bill_serial_number ||
    (String(invoiceId).match(/-(\d{4})$/)?.[1] ?? '');
  const displayDate = formatReceiptDate(sale.business_date || sale.date);
  const displayTime = sale.time || '';
  const displayGrandTotal = sale.grand_total ?? sale.total ?? '0.00';

  return (
    <div className={`thermal-receipt paper-${width}`}>
      {/* A. PROMINENT SHOP NAME */}
      <div className="thermal-receipt-center">
        <div className="thermal-receipt-title">{settings.store_name || 'RR MALIGAI STORE'}</div>
        {settings.store_address && <div style={{ fontSize: '0.88em' }}>{settings.store_address}</div>}
        {settings.store_phone && <div style={{ fontSize: '0.88em' }}>Ph: {settings.store_phone}</div>}
        {settings.gstin && <div style={{ fontSize: '0.85em' }}>GSTIN: {settings.gstin}</div>}
      </div>

      <div className="thermal-divider" />

      {/* BILL SERIAL NUMBER + FULL UNIQUE INVOICE ID */}
      {billSerial && (
        <div className="thermal-receipt-center thermal-bill-no">
          BILL NO: {billSerial}
        </div>
      )}
      <div className="thermal-meta-row" style={{ fontSize: '0.88em' }}>
        <span>Invoice ID:</span>
        <strong>{invoiceId}</strong>
      </div>
      <div className="thermal-meta-row" style={{ fontSize: '0.9em' }}>
        <span>Date: {displayDate}</span>
        <span>Time: {displayTime}</span>
      </div>
      <div className="thermal-meta-row" style={{ fontSize: '0.9em' }}>
        <span>Cashier:</span>
        <span>{sale.cashier_name}</span>
      </div>

      <div className="thermal-divider" />

      <div className="thermal-item-row fw-bold" style={{ fontSize: '0.9em' }}>
        <span className="col-item">ITEM</span>
        <span className="col-qty">QTY</span>
        <span className="col-amt">AMOUNT</span>
      </div>

      <div className="thermal-divider" />

      {items.map((item, idx) => (
        <div key={idx} className="thermal-item-row">
          <span className="col-item">
            {item.product_name}
            <div style={{ fontSize: '0.8em', fontWeight: 400 }}>
              @{symbol}{formatNumber(item.unit_price)}/{item.unit}
            </div>
          </span>
          <span className="col-qty">
            {formatQtyLabel(item.billing_quantity ?? item.quantity, item.unit)}
          </span>
          <span className="col-amt">{symbol}{formatNumber(item.item_total)}</span>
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

      {/* B. PROMINENT TOTAL AMOUNT TO PAY */}
      <div className="thermal-total-box">
        <div className="thermal-total-label">TOTAL TO PAY</div>
        <div className="thermal-total-amount">{symbol}{formatNumber(displayGrandTotal)}</div>
      </div>

      <div className="thermal-total-row">
        <span>Payment:</span>
        <strong>{sale.payment_method}</strong>
      </div>
      {Number(sale.cash_amount) > 0 && sale.payment_method === 'SPLIT' && (
        <div className="thermal-total-row" style={{ fontSize: '0.9em' }}>
          <span>Cash:</span>
          <span>{symbol}{formatNumber(sale.cash_amount)}</span>
        </div>
      )}
      {Number(sale.upi_amount) > 0 && sale.payment_method === 'SPLIT' && (
        <div className="thermal-total-row" style={{ fontSize: '0.9em' }}>
          <span>UPI:</span>
          <span>{symbol}{formatNumber(sale.upi_amount)}</span>
        </div>
      )}
      {sale.amount_paid !== undefined && (
        <div className="thermal-total-row" style={{ fontSize: '0.9em' }}>
          <span>Paid:</span>
          <span>{symbol}{formatNumber(sale.amount_paid)}</span>
        </div>
      )}
      {sale.change_amount !== undefined && Number(sale.change_amount) > 0 && (
        <div className="thermal-total-row" style={{ fontSize: '0.9em' }}>
          <span>Change:</span>
          <span>{symbol}{formatNumber(sale.change_amount)}</span>
        </div>
      )}

      <div className="thermal-divider" />

      <div className="thermal-receipt-center fw-bold" style={{ fontSize: '0.92em', marginTop: 2 }}>
        {footerLines.map((line, i) => (
          <div key={i}>{line}</div>
        ))}
      </div>
    </div>
  );
}
