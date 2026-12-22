/**
 * RR Maligai Store – Sales Management
 * Google Apps Script Web App Integration (v2 — Daily Bill Serial Numbering & Audit Log)
 *
 * TIMEZONE: Asia/Kolkata (business date for automatic daily reset to 0001)
 *
 * SETUP / UPDATE:
 * 1. Open spreadsheet: "RR Maligai Store – Sales Management"
 * 2. Extensions -> Apps Script -> replace Code.gs with this file -> Save.
 * 3. Deploy -> Manage deployments -> Edit (pencil) -> Version: "New version" -> Deploy.
 *    (Existing APP_SECRET Script Property and /exec URL remain unchanged.)
 */

var TIMEZONE = 'Asia/Kolkata';

var SHEET_DAILY_SALES = 'Daily Sales';
var SHEET_SALES_ITEMS = 'Sales Items';
var SHEET_PAYMENTS = 'Payments';
var SHEET_DAILY_REPORTS = 'Daily Reports';
var SHEET_MONTHLY_REPORTS = 'Monthly Reports';
var SHEET_SEQUENCE = 'Settings / Sequence';
var SHEET_AUDIT_LOG = 'Audit Log';

var HEADERS_DAILY_SALES = [
  'Invoice ID',
  'Date',
  'Time',
  'Cashier Name',
  'Subtotal',
  'Discount',
  'Grand Total',
  'Payment Method',
  'Cash Amount',
  'UPI Amount',
  'Item Count',
  'Transaction Status',
  'Bill Serial Number',
  'Business Date',
  'Idempotency Key'
];

var HEADERS_SALES_ITEMS = [
  'Invoice ID',
  'Date',
  'Product ID',
  'Product Name',
  'Barcode',
  'Quantity',
  'Unit',
  'Unit Price',
  'Item Total'
];

var HEADERS_PAYMENTS = [
  'Invoice ID',
  'Payment Method',
  'Amount',
  'Payment Reference',
  'Payment Date'
];

var HEADERS_SEQUENCE = [
  'Business Date',
  'Last Issued Serial Number',
  'Last Reset Date',
  'Last Reset By'
];

var HEADERS_AUDIT_LOG = [
  'Action',
  'Previous Number',
  'New Number',
  'Date and Time',
  'Admin Identity',
  'Reason'
];

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getExpectedSecret() {
  return PropertiesService.getScriptProperties().getProperty('APP_SECRET') || '';
}

function verifySecret(provided) {
  var expected = getExpectedSecret();
  if (!expected) {
    throw new Error('APP_SECRET Script Property is not configured.');
  }
  return Boolean(provided && String(provided) === String(expected));
}

function safeCell(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function padSerial(num) {
  var n = Math.max(0, Math.floor(Number(num) || 0));
  var s = String(n);
  while (s.length < 4) s = '0' + s;
  return s;
}

function getTodayIST() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
}

function getDateTimeIST() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'dd-MM-yyyy hh:mm a');
}

function getTime12hIST() {
  return Utilities.formatDate(new Date(), TIMEZONE, 'hh:mm a');
}

function normalizeDateKey(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd');
  }
  return String(val).trim().slice(0, 10);
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (headers) {
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    } else {
      // Non-destructively ensure any newly added trailing headers exist
      var existingCols = sheet.getLastColumn();
      var headerRow = sheet.getRange(1, 1, 1, Math.max(existingCols, headers.length)).getValues()[0];
      var changed = false;
      for (var c = 0; c < headers.length; c++) {
        if (!headerRow[c]) {
          headerRow[c] = headers[c];
          changed = true;
        }
      }
      if (changed) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headerRow]).setFontWeight('bold');
      }
    }
  }
  return sheet;
}

function ensureAllSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var obj = {
    ss: ss,
    dailySales: getOrCreateSheet(ss, SHEET_DAILY_SALES, HEADERS_DAILY_SALES),
    salesItems: getOrCreateSheet(ss, SHEET_SALES_ITEMS, HEADERS_SALES_ITEMS),
    payments: getOrCreateSheet(ss, SHEET_PAYMENTS, HEADERS_PAYMENTS),
    dailyReports: getOrCreateSheet(ss, SHEET_DAILY_REPORTS, null),
    monthlyReports: getOrCreateSheet(ss, SHEET_MONTHLY_REPORTS, null),
    sequence: getOrCreateSheet(ss, SHEET_SEQUENCE, HEADERS_SEQUENCE),
    auditLog: getOrCreateSheet(ss, SHEET_AUDIT_LOG, HEADERS_AUDIT_LOG)
  };
  return obj;
}

function readObjects(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  var headers = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (!row[0] && row[0] !== 0) continue;
    var obj = {};
    for (var j = 0; j < headers.length; j++) {
      var cellVal = row[j];
      if (cellVal instanceof Date) {
        obj[headers[j]] = Utilities.formatDate(cellVal, TIMEZONE, 'yyyy-MM-dd');
      } else {
        obj[headers[j]] = cellVal;
      }
    }
    rows.push(obj);
  }
  return rows;
}

function appendAuditLog(sheets, action, prevNum, newNum, adminIdentity, reason) {
  sheets.auditLog.appendRow([
    safeCell(action),
    prevNum !== null && prevNum !== undefined ? padSerial(prevNum) : '',
    newNum !== null && newNum !== undefined ? padSerial(newNum) : '',
    getDateTimeIST(),
    safeCell(adminIdentity || 'SYSTEM'),
    safeCell(reason || '')
  ]);
}

function getTodaySalesStats(sheets, todayKey) {
  var sales = readObjects(sheets.dailySales);
  var count = 0;
  var maxSerial = 0;
  for (var i = 0; i < sales.length; i++) {
    var s = sales[i];
    var bDate = normalizeDateKey(s['Business Date'] || s['Date']);
    if (bDate === todayKey) {
      count += 1;
      var ser = parseInt(String(s['Bill Serial Number'] || '').replace(/^0+/, '') || '0', 10);
      if (!isNaN(ser) && ser > maxSerial) {
        maxSerial = ser;
      }
    }
  }
  // If existing bills today didn't have serials populated yet, protect against collision by using count
  if (count > maxSerial) {
    maxSerial = count;
  }
  return { billsToday: count, maxSerialToday: maxSerial };
}

/**
 * Reads & auto-rolls over Settings / Sequence for Asia/Kolkata business date.
 * Must be called while holding LockService script lock when mutating.
 */
function ensureSequenceForToday(sheets, allowWriteRollover) {
  var today = getTodayIST();
  var stats = getTodaySalesStats(sheets, today);
  var lastRow = sheets.sequence.getLastRow();

  if (lastRow < 2) {
    var initRow = [today, stats.maxSerialToday, '', 'SYSTEM'];
    if (allowWriteRollover) {
      sheets.sequence.getRange(2, 1, 1, 4).setValues([initRow]);
    }
    return {
      business_date: today,
      last_serial_number: stats.maxSerialToday,
      last_reset_date: '',
      last_reset_by: 'SYSTEM',
      bills_today: stats.billsToday
    };
  }

  var row = sheets.sequence.getRange(2, 1, 1, 4).getValues()[0];
  var storedDate = normalizeDateKey(row[0]);
  var storedLast = parseInt(row[1], 10) || 0;
  var storedResetDate = row[2] ? String(row[2]) : '';
  var storedResetBy = row[3] ? String(row[3]) : '';

  if (storedDate !== today) {
    var resetStamp = getDateTimeIST();
    var rolledSerial = stats.maxSerialToday; // 0 on a fresh day
    if (allowWriteRollover) {
      sheets.sequence.getRange(2, 1, 1, 4).setValues([[today, rolledSerial, resetStamp, 'AUTO_DAILY_RESET']]);
      appendAuditLog(
        sheets,
        'AUTO_DAILY_RESET',
        storedLast,
        rolledSerial,
        'SYSTEM (Asia/Kolkata)',
        'Automatic new business day rollover from ' + (storedDate || 'unset') + ' to ' + today
      );
    }
    return {
      business_date: today,
      last_serial_number: rolledSerial,
      last_reset_date: resetStamp,
      last_reset_by: 'AUTO_DAILY_RESET',
      bills_today: stats.billsToday
    };
  }

  // Defense in depth: never fall behind actual rows present in Daily Sales for today
  var effectiveLast = Math.max(storedLast, stats.maxSerialToday);
  if (allowWriteRollover && effectiveLast !== storedLast) {
    sheets.sequence.getRange(2, 2).setValue(effectiveLast);
  }

  return {
    business_date: today,
    last_serial_number: effectiveLast,
    last_reset_date: storedResetDate,
    last_reset_by: storedResetBy,
    bills_today: stats.billsToday
  };
}

function formatSequenceResponse(seq) {
  var nextNum = seq.last_serial_number + 1;
  return {
    business_date: seq.business_date,
    timezone: TIMEZONE,
    last_serial_number: seq.last_serial_number,
    formatted_last_serial: padSerial(seq.last_serial_number),
    next_serial_number: nextNum,
    next_bill_number: padSerial(nextNum),
    next_invoice_preview: 'RR-' + seq.business_date.replace(/-/g, '') + '-' + padSerial(nextNum),
    bills_today: seq.bills_today,
    last_reset_date: seq.last_reset_date || 'Never',
    last_reset_by: seq.last_reset_by || '—',
    can_reset: seq.bills_today === 0
  };
}

function rebuildReports(sheets) {
  var sales = readObjects(sheets.dailySales);
  var items = readObjects(sheets.salesItems);

  var dailyMap = {};
  var dailyCashierMap = {};
  var monthlyMap = {};
  var monthlyProductMap = {};
  var monthlyCashierMap = {};

  for (var i = 0; i < sales.length; i++) {
    var s = sales[i];
    if (String(s['Transaction Status'] || 'COMPLETED') !== 'COMPLETED') continue;
    var d = normalizeDateKey(s['Business Date'] || s['Date']);
    var m = d.slice(0, 7);
    var cashier = String(s['Cashier Name'] || 'Unknown');
    var total = Number(s['Grand Total'] || 0);
    var discount = Number(s['Discount'] || 0);
    var cashAmt = Number(s['Cash Amount'] || 0);
    var upiAmt = Number(s['UPI Amount'] || 0);
    var itemCount = Number(s['Item Count'] || 0);

    if (!dailyMap[d]) {
      dailyMap[d] = { date: d, total: 0, invoices: 0, items: 0, cash: 0, upi: 0, discounts: 0 };
    }
    dailyMap[d].total = round2(dailyMap[d].total + total);
    dailyMap[d].invoices += 1;
    dailyMap[d].items += itemCount;
    dailyMap[d].cash = round2(dailyMap[d].cash + cashAmt);
    dailyMap[d].upi = round2(dailyMap[d].upi + upiAmt);
    dailyMap[d].discounts = round2(dailyMap[d].discounts + discount);

    var dcKey = d + '||' + cashier;
    if (!dailyCashierMap[dcKey]) {
      dailyCashierMap[dcKey] = { date: d, cashier: cashier, invoices: 0, total: 0 };
    }
    dailyCashierMap[dcKey].invoices += 1;
    dailyCashierMap[dcKey].total = round2(dailyCashierMap[dcKey].total + total);

    if (!monthlyMap[m]) {
      monthlyMap[m] = { month: m, revenue: 0, invoices: 0, cash: 0, upi: 0, discounts: 0 };
    }
    monthlyMap[m].revenue = round2(monthlyMap[m].revenue + total);
    monthlyMap[m].invoices += 1;
    monthlyMap[m].cash = round2(monthlyMap[m].cash + cashAmt);
    monthlyMap[m].upi = round2(monthlyMap[m].upi + upiAmt);
    monthlyMap[m].discounts = round2(monthlyMap[m].discounts + discount);

    var mcKey = m + '||' + cashier;
    if (!monthlyCashierMap[mcKey]) {
      monthlyCashierMap[mcKey] = { month: m, cashier: cashier, invoices: 0, total: 0 };
    }
    monthlyCashierMap[mcKey].invoices += 1;
    monthlyCashierMap[mcKey].total = round2(monthlyCashierMap[mcKey].total + total);
  }

  for (var k = 0; k < items.length; k++) {
    var it = items[k];
    var idate = normalizeDateKey(it['Date']);
    var im = idate.slice(0, 7);
    var pName = String(it['Product Name'] || 'Unknown');
    var unit = String(it['Unit'] || 'piece');
    var mpKey = im + '||' + pName + '||' + unit;
    if (!monthlyProductMap[mpKey]) {
      monthlyProductMap[mpKey] = { month: im, product: pName, unit: unit, qty: 0, revenue: 0 };
    }
    monthlyProductMap[mpKey].qty = round2(monthlyProductMap[mpKey].qty + Number(it['Quantity'] || 0));
    monthlyProductMap[mpKey].revenue = round2(monthlyProductMap[mpKey].revenue + Number(it['Item Total'] || 0));
  }

  var dailyKeys = Object.keys(dailyMap).sort().reverse();
  var dailyRows = [
    ['RR MALIGAI STORE - DAILY REPORTS'],
    ['Date', 'Total Sales', 'Invoices', 'Total Items Sold', 'Cash Sales', 'UPI Sales', 'Discounts']
  ];
  dailyKeys.forEach(function (dk) {
    var r = dailyMap[dk];
    dailyRows.push([r.date, r.total, r.invoices, r.items, r.cash, r.upi, r.discounts]);
  });
  dailyRows.push([]);
  dailyRows.push(['CASHIER-WISE DAILY SALES']);
  dailyRows.push(['Date', 'Cashier Name', 'Invoices', 'Total Sales']);
  Object.keys(dailyCashierMap).sort().reverse().forEach(function (ck) {
    var c = dailyCashierMap[ck];
    dailyRows.push([c.date, c.cashier, c.invoices, c.total]);
  });
  sheets.dailyReports.clearContents();
  sheets.dailyReports.getRange(1, 1, dailyRows.length, 7).setValues(
    dailyRows.map(function (row) {
      while (row.length < 7) row.push('');
      return row;
    })
  );

  var monthKeys = Object.keys(monthlyMap).sort().reverse();
  var monthRows = [
    ['RR MALIGAI STORE - MONTHLY REPORTS'],
    ['Month', 'Monthly Revenue', 'Total Invoices', 'Cash Sales', 'UPI Sales', 'Discounts']
  ];
  monthKeys.forEach(function (mk) {
    var mObj = monthlyMap[mk];
    monthRows.push([mObj.month, mObj.revenue, mObj.invoices, mObj.cash, mObj.upi, mObj.discounts]);
  });
  monthRows.push([]);
  monthRows.push(['BEST-SELLING PRODUCTS (MONTHLY)']);
  monthRows.push(['Month', 'Product Name', 'Unit', 'Quantity Sold', 'Revenue']);
  Object.keys(monthlyProductMap)
    .map(function (pk) { return monthlyProductMap[pk]; })
    .sort(function (a, b) { return b.revenue - a.revenue; })
    .slice(0, 100)
    .forEach(function (p) {
      monthRows.push([p.month, p.product, p.unit, p.qty, p.revenue]);
    });
  monthRows.push([]);
  monthRows.push(['CASHIER-WISE PERFORMANCE (MONTHLY)']);
  monthRows.push(['Month', 'Cashier Name', 'Invoices', 'Total Sales']);
  Object.keys(monthlyCashierMap).sort().reverse().forEach(function (mck) {
    var mc = monthlyCashierMap[mck];
    monthRows.push([mc.month, mc.cashier, mc.invoices, mc.total]);
  });
  sheets.monthlyReports.clearContents();
  sheets.monthlyReports.getRange(1, 1, monthRows.length, 6).setValues(
    monthRows.map(function (row) {
      while (row.length < 6) row.push('');
      return row;
    })
  );
}

function buildSalesWithDetails(sheets, filterFn) {
  var sales = readObjects(sheets.dailySales);
  var filtered = filterFn ? sales.filter(filterFn) : sales;
  return filtered.reverse().map(function (s) {
    var rawSerial = s['Bill Serial Number'];
    var billSerial = rawSerial !== '' && rawSerial !== undefined ? padSerial(rawSerial) : '';
    return {
      invoice_id: String(s['Invoice ID']),
      invoice_number: String(s['Invoice ID']),
      bill_serial_number: billSerial,
      business_date: normalizeDateKey(s['Business Date'] || s['Date']),
      date: normalizeDateKey(s['Date']),
      time: String(s['Time'] || ''),
      cashier_name: String(s['Cashier Name'] || ''),
      subtotal: round2(s['Subtotal']).toFixed(2),
      discount: round2(s['Discount']).toFixed(2),
      grand_total: round2(s['Grand Total']).toFixed(2),
      total: round2(s['Grand Total']).toFixed(2),
      payment_method: String(s['Payment Method'] || ''),
      cash_amount: round2(s['Cash Amount']).toFixed(2),
      upi_amount: round2(s['UPI Amount']).toFixed(2),
      item_count: Number(s['Item Count'] || 0),
      transaction_status: String(s['Transaction Status'] || 'COMPLETED')
    };
  });
}

function formatInvoiceObject(sheets, found) {
  var target = String(found['Invoice ID']).trim().toUpperCase();
  var allItems = readObjects(sheets.salesItems);
  var items = allItems
    .filter(function (it) { return String(it['Invoice ID']).trim().toUpperCase() === target; })
    .map(function (it) {
      return {
        product_id: String(it['Product ID'] || ''),
        product_name: String(it['Product Name'] || ''),
        barcode: String(it['Barcode'] || ''),
        quantity: Number(it['Quantity'] || 0),
        unit: String(it['Unit'] || 'piece'),
        unit_price: round2(it['Unit Price']).toFixed(2),
        item_total: round2(it['Item Total']).toFixed(2)
      };
    });

  var allPayments = readObjects(sheets.payments);
  var payments = allPayments
    .filter(function (p) { return String(p['Invoice ID']).trim().toUpperCase() === target; })
    .map(function (p) {
      return {
        payment_method: String(p['Payment Method'] || ''),
        amount: round2(p['Amount']).toFixed(2),
        payment_reference: String(p['Payment Reference'] || ''),
        payment_date: normalizeDateKey(p['Payment Date'])
      };
    });

  var rawSerial = found['Bill Serial Number'];
  var billSerial = rawSerial !== '' && rawSerial !== undefined ? padSerial(rawSerial) : '';
  return {
    invoice_id: String(found['Invoice ID']),
    invoice_number: String(found['Invoice ID']),
    bill_serial_number: billSerial,
    business_date: normalizeDateKey(found['Business Date'] || found['Date']),
    date: normalizeDateKey(found['Date']),
    time: String(found['Time'] || ''),
    cashier_name: String(found['Cashier Name'] || ''),
    subtotal: round2(found['Subtotal']).toFixed(2),
    discount: round2(found['Discount']).toFixed(2),
    grand_total: round2(found['Grand Total']).toFixed(2),
    total: round2(found['Grand Total']).toFixed(2),
    payment_method: String(found['Payment Method'] || ''),
    cash_amount: round2(found['Cash Amount']).toFixed(2),
    upi_amount: round2(found['UPI Amount']).toFixed(2),
    item_count: Number(found['Item Count'] || items.length),
    transaction_status: String(found['Transaction Status'] || 'COMPLETED'),
    items: items,
    payments: payments
  };
}

function getInvoiceById(sheets, invoiceId) {
  var target = String(invoiceId || '').trim().toUpperCase();
  var sales = readObjects(sheets.dailySales);
  for (var i = 0; i < sales.length; i++) {
    if (String(sales[i]['Invoice ID']).trim().toUpperCase() === target) {
      return formatInvoiceObject(sheets, sales[i]);
    }
  }
  return null;
}

function findInvoiceByIdempotencyKey(sheets, idemKey) {
  if (!idemKey) return null;
  var target = String(idemKey).trim();
  var sales = readObjects(sheets.dailySales);
  for (var i = 0; i < sales.length; i++) {
    if (String(sales[i]['Idempotency Key'] || '').trim() === target) {
      return formatInvoiceObject(sheets, sales[i]);
    }
  }
  return null;
}

function buildReportData(sheets, period, startDate, endDate) {
  var today = getTodayIST();
  var nowDate = new Date();
  var weekStart = Utilities.formatDate(new Date(nowDate.getTime() - 6 * 86400000), TIMEZONE, 'yyyy-MM-dd');
  var monthStart = Utilities.formatDate(new Date(nowDate.getTime() - 29 * 86400000), TIMEZONE, 'yyyy-MM-dd');

  var from = startDate || today;
  var to = endDate || today;
  if (!startDate || !endDate) {
    if (period === 'weekly') {
      from = weekStart;
      to = today;
    } else if (period === 'monthly') {
      from = monthStart;
      to = today;
    } else {
      from = today;
      to = today;
    }
  }

  var sales = readObjects(sheets.dailySales).filter(function (s) {
    if (String(s['Transaction Status'] || 'COMPLETED') !== 'COMPLETED') return false;
    var d = normalizeDateKey(s['Business Date'] || s['Date']);
    return d >= from && d <= to;
  });

  var invoiceSet = {};
  var totalSales = 0;
  var totalDiscount = 0;
  var totalCash = 0;
  var totalUpi = 0;
  var dailyMap = {};
  var cashierMap = {};

  sales.forEach(function (s) {
    var inv = String(s['Invoice ID']);
    invoiceSet[inv] = true;
    var d = normalizeDateKey(s['Business Date'] || s['Date']);
    var c = String(s['Cashier Name'] || 'Unknown');
    var gt = Number(s['Grand Total'] || 0);
    var disc = Number(s['Discount'] || 0);
    var cash = Number(s['Cash Amount'] || 0);
    var upi = Number(s['UPI Amount'] || 0);

    totalSales = round2(totalSales + gt);
    totalDiscount = round2(totalDiscount + disc);
    totalCash = round2(totalCash + cash);
    totalUpi = round2(totalUpi + upi);

    if (!dailyMap[d]) dailyMap[d] = { sale_date: d, bills: 0, total_sales: 0, discount: 0 };
    dailyMap[d].bills += 1;
    dailyMap[d].total_sales = round2(dailyMap[d].total_sales + gt);
    dailyMap[d].discount = round2(dailyMap[d].discount + disc);

    if (!cashierMap[c]) cashierMap[c] = { cashier_name: c, bills: 0, total_sales: 0, total_discount: 0 };
    cashierMap[c].bills += 1;
    cashierMap[c].total_sales = round2(cashierMap[c].total_sales + gt);
    cashierMap[c].total_discount = round2(cashierMap[c].total_discount + disc);
  });

  var productMap = {};
  var totalItemsSold = 0;
  var items = readObjects(sheets.salesItems);
  items.forEach(function (it) {
    var inv = String(it['Invoice ID']);
    if (!invoiceSet[inv]) return;
    var pName = String(it['Product Name'] || 'Unknown');
    var pId = String(it['Product ID'] || '');
    var unit = String(it['Unit'] || 'piece');
    var qty = Number(it['Quantity'] || 0);
    var rev = Number(it['Item Total'] || 0);
    totalItemsSold = round2(totalItemsSold + qty);

    var key = pId + '||' + pName + '||' + unit;
    if (!productMap[key]) {
      productMap[key] = { product_id: pId, product_name: pName, unit: unit, total_quantity: 0, revenue: 0 };
    }
    productMap[key].total_quantity = round2(productMap[key].total_quantity + qty);
    productMap[key].revenue = round2(productMap[key].revenue + rev);
  });

  return {
    period: period,
    from_date: from,
    to_date: to,
    summary: {
      bill_count: sales.length,
      total_sales: totalSales.toFixed(2),
      discount: totalDiscount.toFixed(2),
      cash_sales: totalCash.toFixed(2),
      upi_sales: totalUpi.toFixed(2),
      total_items_sold: totalItemsSold
    },
    daily_breakdown: Object.keys(dailyMap).sort().map(function (k) { return dailyMap[k]; }),
    by_cashier: Object.keys(cashierMap).map(function (k) { return cashierMap[k]; }).sort(function (a, b) { return b.total_sales - a.total_sales; }),
    by_product: Object.keys(productMap).map(function (k) { return productMap[k]; }).sort(function (a, b) { return b.revenue - a.revenue; }),
    by_payment: [
      { payment_method: 'CASH', amount: totalCash.toFixed(2) },
      { payment_method: 'UPI', amount: totalUpi.toFixed(2) }
    ]
  };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    if (!verifySecret(params.secret)) {
      return jsonOutput({ success: false, message: 'Unauthorized request.' });
    }

    var action = String(params.action || 'health');
    var sheets = ensureAllSheets();

    if (action === 'health') {
      return jsonOutput({
        success: true,
        version: 2,
        timezone: TIMEZONE,
        spreadsheet: sheets.ss.getName(),
        sheets: [
          SHEET_DAILY_SALES,
          SHEET_SALES_ITEMS,
          SHEET_PAYMENTS,
          SHEET_DAILY_REPORTS,
          SHEET_MONTHLY_REPORTS,
          SHEET_SEQUENCE,
          SHEET_AUDIT_LOG
        ]
      });
    }

    if (action === 'billSequence') {
      var seq = ensureSequenceForToday(sheets, false);
      var auditRows = readObjects(sheets.auditLog).reverse().slice(0, 10);
      return jsonOutput({
        success: true,
        sequence: formatSequenceResponse(seq),
        recent_audit: auditRows
      });
    }

    if (action === 'dashboard') {
      var today = getTodayIST();
      var todayReport = buildReportData(sheets, 'daily', today, today);
      var weekReport = buildReportData(sheets, 'weekly', null, null);
      var recentSales = buildSalesWithDetails(sheets, null).slice(0, 10);
      var seqInfo = formatSequenceResponse(ensureSequenceForToday(sheets, false));
      return jsonOutput({
        success: true,
        today: today,
        summary: {
          today_total_sales: todayReport.summary.total_sales,
          today_bills: todayReport.summary.bill_count,
          today_discount: todayReport.summary.discount,
          cash_collection: todayReport.summary.cash_sales,
          upi_collection: todayReport.summary.upi_sales,
          today_items_sold: todayReport.summary.total_items_sold
        },
        bill_sequence: seqInfo,
        weekly_chart: weekReport.daily_breakdown,
        top_products: todayReport.by_product.slice(0, 8),
        recent_sales: recentSales
      });
    }

    if (action === 'sales') {
      var search = String(params.search || '').trim().toLowerCase();
      var paymentMethod = String(params.payment_method || '').trim().toUpperCase();
      var cashierFilter = String(params.cashier_name || '').trim().toLowerCase();
      var startDate = params.start_date || '';
      var endDate = params.end_date || '';

      var rows = buildSalesWithDetails(sheets, function (s) {
        var d = normalizeDateKey(s['Business Date'] || s['Date']);
        if (startDate && d < startDate) return false;
        if (endDate && d > endDate) return false;
        if (paymentMethod && String(s['Payment Method']).toUpperCase() !== paymentMethod) return false;
        if (cashierFilter && String(s['Cashier Name'] || '').toLowerCase() !== cashierFilter) return false;
        if (search) {
          var inv = String(s['Invoice ID'] || '').toLowerCase();
          var ser = String(s['Bill Serial Number'] || '').toLowerCase();
          var cn = String(s['Cashier Name'] || '').toLowerCase();
          if (inv.indexOf(search) === -1 && ser.indexOf(search) === -1 && cn.indexOf(search) === -1) return false;
        }
        return true;
      });
      var limit = Math.min(250, Math.max(1, Number(params.limit || 100)));
      return jsonOutput({ success: true, sales: rows.slice(0, limit), total_count: rows.length });
    }

    if (action === 'invoice') {
      var inv = getInvoiceById(sheets, params.invoice_id);
      if (!inv) {
        return jsonOutput({ success: false, code: 'NOT_FOUND', message: 'Invoice not found.' });
      }
      return jsonOutput({ success: true, invoice: inv });
    }

    if (action === 'reports') {
      var period = String(params.period || 'daily').toLowerCase();
      var report = buildReportData(sheets, period, params.start_date || null, params.end_date || null);
      return jsonOutput({ success: true, report: report });
    }

    return jsonOutput({ success: false, message: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOutput({ success: false, message: err.message });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (!verifySecret(body.secret)) {
      return jsonOutput({ success: false, message: 'Unauthorized request.' });
    }

    var sheets = ensureAllSheets();

    if (body.action === 'rebuildReports') {
      rebuildReports(sheets);
      return jsonOutput({ success: true, message: 'Reports rebuilt.' });
    }

    // Safe Manual Bill Serial Number Reset (Admin only — enforced in backend proxy too)
    if (body.action === 'resetBillSequence') {
      var adminIdentity = String(body.admin_identity || 'Admin');
      var reason = String(body.reason || 'Manual reset requested from Admin Dashboard');
      var seq = ensureSequenceForToday(sheets, true);
      if (seq.bills_today > 0) {
        appendAuditLog(
          sheets,
          'RESET_BLOCKED',
          seq.last_serial_number,
          seq.last_serial_number,
          adminIdentity,
          'Blocked: ' + seq.bills_today + ' bill(s) already issued on ' + seq.business_date
        );
        return jsonOutput({
          success: false,
          code: 'BILLS_EXIST_TODAY',
          message: 'Cannot safely reset bill number to 0001 because ' + seq.bills_today + ' bill(s) already exist for today (' + seq.business_date + '). Resetting would create duplicate bill numbers. Numbering automatically restarts at 0001 tomorrow (Asia/Kolkata).',
          sequence: formatSequenceResponse(seq)
        });
      }

      var prev = seq.last_serial_number;
      var stamp = getDateTimeIST();
      sheets.sequence.getRange(2, 1, 1, 4).setValues([[seq.business_date, 0, stamp, adminIdentity]]);
      appendAuditLog(sheets, 'MANUAL_RESET', prev, 0, adminIdentity, reason);

      var refreshed = ensureSequenceForToday(sheets, false);
      return jsonOutput({
        success: true,
        message: 'Bill serial counter reset. Next bill for ' + seq.business_date + ' will be 0001.',
        sequence: formatSequenceResponse(refreshed)
      });
    }

    // Create Sale with Atomic Daily Serial Allocation (Asia/Kolkata)
    var sale = body.sale;
    var items = body.items;
    var payments = body.payments;

    if (!sale || !Array.isArray(items) || items.length === 0 || !Array.isArray(payments) || payments.length === 0) {
      return jsonOutput({ success: false, message: 'Invalid sale payload.' });
    }

    var idempotencyKey = String(sale.idempotency_key || sale.invoice_id || '').trim();
    if (!idempotencyKey) {
      return jsonOutput({ success: false, message: 'An idempotency_key is required to prevent duplicate bills.' });
    }

    // 1. Check idempotency key FIRST (retries reuse the EXACT same bill number & invoice ID!)
    var existingByKey = findInvoiceByIdempotencyKey(sheets, idempotencyKey);
    if (existingByKey) {
      return jsonOutput({
        success: true,
        duplicate: true,
        message: 'Transaction already recorded. Returning original invoice.',
        invoice: existingByKey
      });
    }

    // Also guard legacy direct invoice_id duplicates if supplied
    if (sale.invoice_id) {
      var existingById = getInvoiceById(sheets, sale.invoice_id);
      if (existingById) {
        return jsonOutput({
          success: true,
          duplicate: true,
          message: 'Invoice already exists in Google Sheets.',
          invoice: existingById
        });
      }
    }

    // 2. Recompute totals server-side inside Apps Script
    var computedSubtotal = 0;
    var totalItemsCount = 0;
    var validatedItems = [];
    var todayIST = getTodayIST();
    var timeIST = getTime12hIST();

    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      var qty = Number(it.quantity);
      var billingQty = Number(it.billing_quantity || it.quantity);
      var unitPrice = Number(it.unit_price);
      var lineTotal = round2(Number(it.item_total));
      if (!(qty > 0) || !(unitPrice > 0) || !(lineTotal >= 0)) {
        return jsonOutput({ success: false, message: 'Invalid item values for ' + (it.product_name || 'item') });
      }
      computedSubtotal = round2(computedSubtotal + lineTotal);
      totalItemsCount += 1;
      validatedItems.push({
        product_id: safeCell(it.product_id || ''),
        product_name: safeCell(it.product_name || ''),
        barcode: safeCell(it.barcode || ''),
        quantity: billingQty,
        unit: safeCell(it.unit || 'piece'),
        unit_price: round2(unitPrice),
        item_total: lineTotal
      });
    }

    var discount = round2(Number(sale.discount || 0));
    if (discount < 0 || discount > computedSubtotal) {
      return jsonOutput({ success: false, message: 'Invalid discount amount.' });
    }
    var computedGrandTotal = round2(computedSubtotal - discount);

    var cashTotal = 0;
    var upiTotal = 0;
    var validatedPayments = [];
    for (var p = 0; p < payments.length; p++) {
      var pay = payments[p];
      var method = String(pay.payment_method || '').toUpperCase();
      var amt = round2(Number(pay.amount || 0));
      if ((method !== 'CASH' && method !== 'UPI') || amt <= 0) {
        return jsonOutput({ success: false, message: 'Invalid payment record.' });
      }
      if (method === 'CASH') cashTotal = round2(cashTotal + amt);
      if (method === 'UPI') upiTotal = round2(upiTotal + amt);
      validatedPayments.push({
        method: method,
        amount: amt,
        ref: safeCell(pay.payment_reference || '')
      });
    }

    var totalTendered = round2(cashTotal + upiTotal);
    if (totalTendered + 0.01 < computedGrandTotal) {
      return jsonOutput({ success: false, message: 'Payment total is less than grand total.' });
    }
    var change = round2(Math.max(0, totalTendered - computedGrandTotal));
    var netCash = round2(Math.max(0, cashTotal - change));
    var finalMethod = netCash > 0 && upiTotal > 0 ? 'SPLIT' : upiTotal > 0 ? 'UPI' : 'CASH';

    // 3. Allocate unique sequential daily bill number under Script Lock
    var seqNow = ensureSequenceForToday(sheets, true);
    var nextSerial = seqNow.last_serial_number + 1;
    var paddedSerial = padSerial(nextSerial);
    var dateCompact = todayIST.replace(/-/g, '');
    var invoiceId = 'RR-' + dateCompact + '-' + paddedSerial;

    // Extra collision guard against manual edits in Daily Sales
    while (getInvoiceById(sheets, invoiceId)) {
      nextSerial += 1;
      paddedSerial = padSerial(nextSerial);
      invoiceId = 'RR-' + dateCompact + '-' + paddedSerial;
    }

    // 4. Write Sheet 1: Daily Sales (columns A:O)
    sheets.dailySales.appendRow([
      invoiceId,
      todayIST,
      timeIST,
      safeCell(sale.cashier_name || ''),
      computedSubtotal,
      discount,
      computedGrandTotal,
      finalMethod,
      netCash,
      upiTotal,
      totalItemsCount,
      'COMPLETED',
      paddedSerial,
      todayIST,
      safeCell(idempotencyKey)
    ]);

    // 5. Write Sheet 2: Sales Items
    if (validatedItems.length > 0) {
      var itemRows = validatedItems.map(function (it) {
        return [invoiceId, todayIST, it.product_id, it.product_name, it.barcode, it.quantity, it.unit, it.unit_price, it.item_total];
      });
      sheets.salesItems
        .getRange(sheets.salesItems.getLastRow() + 1, 1, itemRows.length, HEADERS_SALES_ITEMS.length)
        .setValues(itemRows);
    }

    // 6. Write Sheet 3: Payments
    if (validatedPayments.length > 0) {
      var payRows = validatedPayments.map(function (pr) {
        return [invoiceId, pr.method, pr.amount, pr.ref, todayIST];
      });
      sheets.payments
        .getRange(sheets.payments.getLastRow() + 1, 1, payRows.length, HEADERS_PAYMENTS.length)
        .setValues(payRows);
    }

    // 7. Commit updated sequence counter
    sheets.sequence.getRange(2, 1, 1, 4).setValues([
      [todayIST, nextSerial, seqNow.last_reset_date || '', seqNow.last_reset_by || 'SYSTEM']
    ]);

    // 8. Rebuild Sheet 4 (Daily Reports) & Sheet 5 (Monthly Reports)
    rebuildReports(sheets);

    return jsonOutput({
      success: true,
      duplicate: false,
      message: 'Sale saved with Bill No ' + paddedSerial + '.',
      invoice: getInvoiceById(sheets, invoiceId)
    });
  } catch (err) {
    return jsonOutput({ success: false, message: err.message });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignored) {}
  }
}
