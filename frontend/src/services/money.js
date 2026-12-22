import Decimal from 'decimal.js';

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

const UNIT_TO_BASE = {
  kg: { kg: '1', gram: '0.001', g: '0.001' },
  gram: { gram: '1', g: '1', kg: '1000' },
  litre: { litre: '1', ml: '0.001' },
  piece: { piece: '1' },
  packet: { packet: '1' }
};

export const UNIT_TYPES = ['piece', 'kg', 'gram', 'litre', 'packet'];

export function toDec(val, fallback = '0') {
  if (val === null || val === undefined || val === '') return new Decimal(fallback);
  try {
    const d = new Decimal(val);
    return d.isFinite() ? d : new Decimal(fallback);
  } catch {
    return new Decimal(fallback);
  }
}

export function formatMoney(val, symbol = '₹') {
  return `${symbol}${toDec(val).toDecimalPlaces(2).toFixed(2)}`;
}

export function formatNumber(val) {
  return toDec(val).toDecimalPlaces(2).toFixed(2);
}

export function getAllowedBillingUnits(baseUnit) {
  if (baseUnit === 'kg') return ['kg', 'gram'];
  if (baseUnit === 'gram') return ['gram', 'kg'];
  if (baseUnit === 'litre') return ['litre', 'ml'];
  return [baseUnit];
}

export function convertToBaseQuantity(qty, billingUnit, baseUnit) {
  const factor = UNIT_TO_BASE[baseUnit]?.[billingUnit] || '1';
  return toDec(qty).mul(new Decimal(factor)).toDecimalPlaces(3);
}

export function calcCartItem(item) {
  const baseQty = convertToBaseQuantity(item.quantity, item.billing_unit, item.unit_type);
  const price = toDec(item.selling_price);
  const total = price.mul(baseQty).toDecimalPlaces(2);
  return {
    baseQuantity: baseQty.toNumber(),
    lineTotal: total.toFixed(2)
  };
}

export function calcCartTotals(cartItems, { discountType = 'amount', discountValue = 0 } = {}) {
  let subtotal = new Decimal(0);
  for (const item of cartItems) {
    const line = calcCartItem(item);
    subtotal = subtotal.plus(new Decimal(line.lineTotal));
  }

  let discount = new Decimal(0);
  const dv = toDec(discountValue);
  if (dv.gt(0)) {
    discount = discountType === 'percent'
      ? subtotal.mul(dv).div(100).toDecimalPlaces(2)
      : dv.toDecimalPlaces(2);
  }
  if (discount.gt(subtotal)) discount = subtotal;

  const grandTotal = subtotal.minus(discount).toDecimalPlaces(2);
  return {
    subtotal: subtotal.toFixed(2),
    discount: discount.toFixed(2),
    grandTotal: grandTotal.toFixed(2)
  };
}

export function formatQtyLabel(qty, unit) {
  const num = Number(qty);
  const clean = Number.isInteger(num) ? String(num) : String(parseFloat(num.toFixed(3)));
  if (unit === 'piece') return clean;
  if (unit === 'gram') return `${clean}g`;
  return `${clean}${unit}`;
}

export function formatDateTime(value) {
  const d = value ? new Date(value) : new Date();
  const date = d.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).replace(/\//g, '-');
  const time = d.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return { date, time };
}

/**
 * Generates a unique, human-readable invoice ID per customer bill.
 * Example: RR-20261222-8F3A1C
 * Preserved across retries so Google Apps Script prevents duplicate rows.
 */
export function generateInvoiceId(prefix = 'RR') {
  const now = new Date();
  const datePart = now
    .toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    .replace(/-/g, '');
  const randBytes =
    typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function'
      ? Array.from(crypto.getRandomValues(new Uint8Array(3)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase()
      : Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix.toUpperCase()}-${datePart}-${randBytes}`;
}
