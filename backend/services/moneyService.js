const Decimal = require('decimal.js');

Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

const VALID_UNITS = ['piece', 'kg', 'gram', 'litre', 'packet'];

const UNIT_CONVERSION_TO_BASE = {
  kg: { kg: '1', gram: '0.001', g: '0.001' },
  gram: { gram: '1', g: '1', kg: '1000' },
  litre: { litre: '1', ml: '0.001' },
  piece: { piece: '1' },
  packet: { packet: '1' }
};

function toDecimal(value, fallback = '0') {
  if (value === null || value === undefined || value === '') {
    return new Decimal(fallback);
  }
  const dec = new Decimal(value);
  if (!dec.isFinite()) {
    throw new Error(`Invalid numeric value: ${value}`);
  }
  return dec;
}

function roundMoney(value) {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function convertToBaseUnit(quantity, billingUnit, baseUnit) {
  const normalizedBilling = billingUnit === 'g' ? 'gram' : billingUnit;
  const conversions = UNIT_CONVERSION_TO_BASE[baseUnit];
  if (!conversions || !conversions[normalizedBilling]) {
    throw new Error(`Cannot bill product in "${billingUnit}" when stock unit is "${baseUnit}".`);
  }
  const factor = new Decimal(conversions[normalizedBilling]);
  return toDecimal(quantity).mul(factor).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

function calculateLine({ unitPrice, billingQuantity, billingUnit, baseUnit }) {
  const qtyBase = convertToBaseUnit(billingQuantity, billingUnit, baseUnit);
  if (qtyBase.lte(0)) {
    throw new Error('Quantity must be greater than zero.');
  }
  const priceDec = toDecimal(unitPrice);
  const lineTotal = priceDec.mul(qtyBase).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return {
    baseQuantity: qtyBase.toFixed(3),
    billingQuantity: toDecimal(billingQuantity).toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
    unitPrice: priceDec.toFixed(2),
    lineTotal: lineTotal.toFixed(2)
  };
}

function calculateSaleTotals({ items, discountAmount = 0, discountPercent = 0 }) {
  let subtotal = new Decimal(0);
  for (const item of items) {
    subtotal = subtotal.plus(toDecimal(item.lineTotal));
  }

  let discount = new Decimal(0);
  if (toDecimal(discountPercent).gt(0)) {
    discount = subtotal.mul(toDecimal(discountPercent)).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  } else if (toDecimal(discountAmount).gt(0)) {
    discount = toDecimal(discountAmount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }

  if (discount.gt(subtotal)) {
    throw new Error('Discount cannot exceed subtotal.');
  }

  const grandTotal = subtotal.minus(discount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return {
    subtotal: subtotal.toFixed(2),
    discount: discount.toFixed(2),
    grandTotal: grandTotal.toFixed(2)
  };
}

module.exports = {
  Decimal,
  VALID_UNITS,
  toDecimal,
  roundMoney,
  convertToBaseUnit,
  calculateLine,
  calculateSaleTotals
};
