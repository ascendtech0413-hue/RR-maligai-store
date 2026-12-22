/**
 * RR Maligai Store – Sales Management
 * Google Apps Script Web App Integration
 *
 * SETUP:
 * 1. Create a Google Spreadsheet named: "RR Maligai Store – Sales Management"
 * 2. Open Extensions -> Apps Script and paste this entire file.
 * 3. In Project Settings -> Script Properties, add:
 *      APP_SECRET = <strong random secret matching backend/.env GOOGLE_APPS_SCRIPT_SECRET>
 * 4. Deploy -> New deployment -> Web app
 *      Execute as: Me
 *      Who has access: Anyone
 * 5. Copy the Web App URL into backend/.env as GOOGLE_APPS_SCRIPT_WEB_APP_URL.
 *
 * Never paste APP_SECRET into frontend code.
 */

var SHEET_DAILY_SALES = 'Daily Sales';
var SHEET_SALES_ITEMS = 'Sales Items';
var SHEET_PAYMENTS = 'Payments';
var SHEET_DAILY_REPORTS = 'Daily Reports';
var SHEET_MONTHLY_REPORTS = 'Monthly Reports';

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
  'Transaction Status'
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
  if (!provided || String(provided) !== String(expected)) {
    return false;
  }
  return true;
}

function safeCell(val) {
  if (val === null || val === undefined) return '';
  var s = String(val);
  // Prevent formula injection in Google Sheets
  if (/^[=+\-@\t\r]/.test(s)) {
    return "'" + s;
  }
  return s;
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function getOrCreateSheet(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  if (headers && sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function ensureAllSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return {
    ss: ss,
    dailySales: getOrCreateSheet(ss, SHEET_DAILY_SALES, HEADERS_DAILY_SALES),
    salesItems: getOrCreateSheet(ss, SHEET_SALES_ITEMS, HEADERS_SALES_ITEMS),
    payments: getOrCreateSheet(ss, SHEET_PAYMENTS, HEADERS_PAYMENTS),
    dailyReports: getOrCreateSheet(ss, SHEET_DAILY_REPORTS, null),
    monthlyReports: getOrCreateSheet(ss, SHEET_MONTHLY_REPORTS, null)
  };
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
        obj[headers[j]] = Utilities.formatDate(cellVal, 'Asia/Kolkata', 'yyyy-MM-dd');
      } else {
        obj[headers[j]] = cellVal;
      }
    }
    rows.push(obj);
  }
  return rows;
}

function normalizeDateKey(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Kolkata', 'yyyy-MM-dd');
  }
  return String(val).trim().slice(0, 10);
}

function getTodayIST() {
  return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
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
    var d = normalizeDateKey(s['Date']);
    var m = d.slice(0, 7); // YYYY-MM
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

  // Write Sheet 4: Daily Reports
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

  // Write Sheet 5: Monthly Reports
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
    return {
      invoice_id: String(s['Invoice ID']),
      invoice_number: String(s['Invoice ID']),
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

function getInvoiceById(sheets, invoiceId) {
  var target = String(invoiceId || '').trim().toUpperCase();
  var sales = readObjects(sheets.dailySales);
  var found = null;
  for (var i = 0; i < sales.length; i++) {
    if (String(sales[i]['Invoice ID']).trim().toUpperCase() === target) {
      found = sales[i];
      break;
    }
  }
  if (!found) return null;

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

  return {
    invoice_id: String(found['Invoice ID']),
    invoice_number: String(found['Invoice ID']),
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

function buildReportData(sheets, period, startDate, endDate) {
  var today = getTodayIST();
  var nowDate = new Date();
  var weekStart = Utilities.formatDate(new Date(nowDate.getTime() - 6 * 86400000), 'Asia/Kolkata', 'yyyy-MM-dd');
  var monthStart = Utilities.formatDate(new Date(nowDate.getTime() - 29 * 86400000), 'Asia/Kolkata', 'yyyy-MM-dd');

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
    var d = normalizeDateKey(s['Date']);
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
    var d = normalizeDateKey(s['Date']);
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
        spreadsheet: sheets.ss.getName(),
        sheets: [SHEET_DAILY_SALES, SHEET_SALES_ITEMS, SHEET_PAYMENTS, SHEET_DAILY_REPORTS, SHEET_MONTHLY_REPORTS]
      });
    }

    if (action === 'dashboard') {
      var today = getTodayIST();
      var todayReport = buildReportData(sheets, 'daily', today, today);
      var weekReport = buildReportData(sheets, 'weekly', null, null);
      var recentSales = buildSalesWithDetails(sheets, null).slice(0, 10);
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
        var d = normalizeDateKey(s['Date']);
        if (startDate && d < startDate) return false;
        if (endDate && d > endDate) return false;
        if (paymentMethod && String(s['Payment Method']).toUpperCase() !== paymentMethod) return false;
        if (cashierFilter && String(s['Cashier Name'] || '').toLowerCase() !== cashierFilter) return false;
        if (search) {
          var inv = String(s['Invoice ID'] || '').toLowerCase();
          var cn = String(s['Cashier Name'] || '').toLowerCase();
          if (inv.indexOf(search) === -1 && cn.indexOf(search) === -1) return false;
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

    if (body.action === 'rebuildReports') {
      var sObj = ensureAllSheets();
      rebuildReports(sObj);
      return jsonOutput({ success: true, message: 'Reports rebuilt.' });
    }

    var sale = body.sale;
    var items = body.items;
    var payments = body.payments;

    if (!sale || !sale.invoice_id || !Array.isArray(items) || items.length === 0 || !Array.isArray(payments) || payments.length === 0) {
      return jsonOutput({ success: false, message: 'Invalid sale payload.' });
    }

    var invoiceId = String(sale.invoice_id).trim().toUpperCase();
    var sheets = ensureAllSheets();

    // Duplicate invoice protection
    var existingSales = readObjects(sheets.dailySales);
    for (var i = 0; i < existingSales.length; i++) {
      if (String(existingSales[i]['Invoice ID']).trim().toUpperCase() === invoiceId) {
        var existingInv = getInvoiceById(sheets, invoiceId);
        return jsonOutput({
          success: true,
          duplicate: true,
          message: 'Invoice already exists in Google Sheets.',
          invoice: existingInv
        });
      }
    }

    // Recompute totals server-side inside Apps Script as defense in depth
    var computedSubtotal = 0;
    var totalItemsCount = 0;
    var validatedItems = [];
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
      validatedItems.push([
        invoiceId,
        sale.date || getTodayIST(),
        safeCell(it.product_id || ''),
        safeCell(it.product_name || ''),
        safeCell(it.barcode || ''),
        billingQty,
        safeCell(it.unit || 'piece'),
        round2(unitPrice),
        lineTotal
      ]);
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
      validatedPayments.push([
        invoiceId,
        method,
        amt,
        safeCell(pay.payment_reference || ''),
        sale.date || getTodayIST()
      ]);
    }

    // Net cash collected (subtract change returned)
    var totalTendered = round2(cashTotal + upiTotal);
    if (totalTendered + 0.01 < computedGrandTotal) {
      return jsonOutput({ success: false, message: 'Payment total is less than grand total.' });
    }
    var change = round2(Math.max(0, totalTendered - computedGrandTotal));
    var netCash = round2(Math.max(0, cashTotal - change));

    var finalMethod = netCash > 0 && upiTotal > 0 ? 'SPLIT' : upiTotal > 0 ? 'UPI' : 'CASH';
    var dateStr = sale.date || getTodayIST();
    var timeStr = sale.time || Utilities.formatDate(new Date(), 'Asia/Kolkata', 'HH:mm');

    // Append to Sheet 1: Daily Sales
    sheets.dailySales.appendRow([
      invoiceId,
      dateStr,
      timeStr,
      safeCell(sale.cashier_name || ''),
      computedSubtotal,
      discount,
      computedGrandTotal,
      finalMethod,
      netCash,
      upiTotal,
      totalItemsCount,
      'COMPLETED'
    ]);

    // Append to Sheet 2: Sales Items
    if (validatedItems.length > 0) {
      sheets.salesItems
        .getRange(sheets.salesItems.getLastRow() + 1, 1, validatedItems.length, HEADERS_SALES_ITEMS.length)
        .setValues(validatedItems);
    }

    // Append to Sheet 3: Payments
    if (validatedPayments.length > 0) {
      sheets.payments
        .getRange(sheets.payments.getLastRow() + 1, 1, validatedPayments.length, HEADERS_PAYMENTS.length)
        .setValues(validatedPayments);
    }

    // Rebuild Sheet 4 (Daily Reports) & Sheet 5 (Monthly Reports) from live sheet rows
    rebuildReports(sheets);

    return jsonOutput({
      success: true,
      duplicate: false,
      message: 'Sale saved to Google Sheets.',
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
