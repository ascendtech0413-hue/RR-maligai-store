const express = require('express');
const {
  requireSupabaseAuth,
  requireRole,
  createAdminSupabaseClient
} = require('../middleware/supabaseAuth');
const {
  callAppsScriptGet,
  callAppsScriptPost
} = require('../services/sheetsProxyService');
const {
  Decimal,
  toDecimal,
  calculateLine,
  calculateSaleTotals
} = require('../services/moneyService');

const router = express.Router();

function formatDateTimeIST(dateObj = new Date()) {
  const dateStr = dateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
  const timeStr = dateObj.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
  return { dateStr, timeStr };
}

function csvEscape(val) {
  const str = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function buildCsv(headers, rows) {
  return [headers.map(csvEscape).join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n');
}

/**
 * POST /api/sales
 * 1. Authenticates caller with Supabase JWT.
 * 2. Fetches authoritative product prices/units/stock from Supabase (RLS enforced).
 * 3. Validates prices, totals, cashier discount cap, stock, and payment confirmation.
 * 4. Submits validated sale to Google Apps Script (with duplicate Invoice ID protection).
 * 5. Only AFTER Google Sheets confirms the sale, optionally decrements stock in Supabase
 *    (if server-side SUPABASE_SERVICE_ROLE_KEY is configured).
 */
router.post('/sales', requireSupabaseAuth, requireRole('cashier', 'admin'), async (req, res, next) => {
  try {
    const {
      idempotency_key,
      invoice_id,
      items,
      discount_amount = 0,
      discount_percent = 0,
      payments = []
    } = req.body || {};

    const cleanIdempotencyKey = String(idempotency_key || invoice_id || '').trim();
    if (!cleanIdempotencyKey || cleanIdempotencyKey.length < 8) {
      return res.status(400).json({ success: false, message: 'A valid unique idempotency_key is required.' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Cart is empty.' });
    }
    if (!Array.isArray(payments) || payments.length === 0) {
      return res.status(400).json({ success: false, message: 'Payment details are required.' });
    }

    // Fetch authoritative products from Supabase using the authenticated user's client
    const productIds = [...new Set(items.map((i) => String(i.product_id || '').trim()).filter(Boolean))];
    if (productIds.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid product IDs in cart.' });
    }

    const { data: products, error: prodErr } = await req.supabase
      .from('products')
      .select('id, product_name, barcode, alternate_barcode, selling_price, stock_quantity, unit_type, is_active')
      .in('id', productIds);

    if (prodErr) {
      return res.status(500).json({ success: false, message: `Supabase product lookup failed: ${prodErr.message}` });
    }

    const productMap = new Map((products || []).map((p) => [p.id, p]));
    const allowNegativeStock = String(process.env.ALLOW_NEGATIVE_STOCK || 'false').toLowerCase() === 'true';
    const maxCashierDiscPct = toDecimal(process.env.MAX_CASHIER_DISCOUNT_PERCENT || 10);

    const validatedItems = [];
    const deductions = new Map();

    for (const reqItem of items) {
      const product = productMap.get(String(reqItem.product_id));
      if (!product) {
        return res.status(400).json({
          success: false,
          message: `Product not found or inactive (${reqItem.product_id}).`
        });
      }
      if (!product.is_active) {
        return res.status(400).json({
          success: false,
          message: `Product "${product.product_name}" is inactive and cannot be billed.`
        });
      }

      const billingUnit = String(reqItem.billing_unit || product.unit_type).trim();
      const line = calculateLine({
        unitPrice: product.selling_price,
        billingQuantity: reqItem.quantity,
        billingUnit,
        baseUnit: product.unit_type
      });

      const prevDed = deductions.get(product.id) || new Decimal(0);
      deductions.set(product.id, prevDed.plus(new Decimal(line.baseQuantity)));

      validatedItems.push({
        product_id: product.id,
        product_name: product.product_name,
        barcode: reqItem.barcode || product.barcode || product.alternate_barcode || '',
        quantity: Number(line.baseQuantity),
        billing_quantity: Number(line.billingQuantity),
        unit: billingUnit,
        unit_price: line.unitPrice,
        item_total: line.lineTotal,
        lineTotal: line.lineTotal
      });
    }

    // Stock check unless explicitly overridden in backend env
    if (!allowNegativeStock) {
      for (const [productId, needed] of deductions.entries()) {
        const product = productMap.get(productId);
        const avail = toDecimal(product.stock_quantity);
        if (needed.gt(avail)) {
          return res.status(400).json({
            success: false,
            message: `Insufficient stock for "${product.product_name}". Available: ${avail.toString()} ${product.unit_type}, Requested: ${needed.toString()} ${product.unit_type}.`
          });
        }
      }
    }

    const totals = calculateSaleTotals({
      items: validatedItems,
      discountAmount: discount_amount,
      discountPercent: discount_percent
    });

    // Enforce cashier discount cap server-side
    const subtotalDec = toDecimal(totals.subtotal);
    const discountDec = toDecimal(totals.discount);
    if (req.user.role !== 'admin' && discountDec.gt(0) && subtotalDec.gt(0)) {
      const pct = discountDec.div(subtotalDec).mul(100);
      if (pct.gt(maxCashierDiscPct.plus(0.01))) {
        return res.status(403).json({
          success: false,
          message: `Discount exceeds maximum allowed cashier discount of ${maxCashierDiscPct.toFixed(2)}%.`
        });
      }
    }

    // Validate payments
    const grandTotalDec = toDecimal(totals.grandTotal);
    let totalTendered = new Decimal(0);
    let upiTotal = new Decimal(0);
    const validatedPayments = [];

    for (const p of payments) {
      const method = String(p.payment_method || '').toUpperCase();
      if (!['CASH', 'UPI'].includes(method)) {
        return res.status(400).json({ success: false, message: `Unsupported payment method: ${method}` });
      }
      const amt = toDecimal(p.amount);
      if (amt.lte(0)) {
        return res.status(400).json({ success: false, message: `Payment amount for ${method} must be > 0.` });
      }
      if (method === 'UPI' && !p.confirmed_by_cashier) {
        return res.status(400).json({
          success: false,
          message: 'Please confirm that UPI payment was received.'
        });
      }
      totalTendered = totalTendered.plus(amt);
      if (method === 'UPI') upiTotal = upiTotal.plus(amt);
      validatedPayments.push({
        payment_method: method,
        amount: amt.toFixed(2),
        payment_reference: p.reference_note ? String(p.reference_note).slice(0, 120) : ''
      });
    }

    if (upiTotal.gt(grandTotalDec)) {
      return res.status(400).json({
        success: false,
        message: 'UPI amount cannot exceed grand total.'
      });
    }
    if (totalTendered.lt(grandTotalDec)) {
      return res.status(400).json({
        success: false,
        message: `Amount received (₹${totalTendered.toFixed(2)}) is less than grand total (₹${grandTotalDec.toFixed(2)}).`
      });
    }

    const changeAmount = totalTendered.minus(grandTotalDec).toDecimalPlaces(2);
    const { dateStr, timeStr } = formatDateTimeIST(new Date());

    // Submit to Google Apps Script (atomically assigns daily Bill Serial Number + Invoice ID under LockService)
    const sheetsResult = await callAppsScriptPost({
      action: 'createSale',
      sale: {
        idempotency_key: cleanIdempotencyKey,
        date: dateStr,
        time: timeStr,
        cashier_name: req.user.full_name,
        subtotal: totals.subtotal,
        discount: totals.discount,
        grand_total: totals.grandTotal
      },
      items: validatedItems,
      payments: validatedPayments
    });

    // Only decrement Supabase stock on a newly created sale (NOT duplicates)
    let stockUpdated = false;
    let stockWarning = null;
    if (!sheetsResult.duplicate) {
      const adminClient = createAdminSupabaseClient();
      if (adminClient) {
        try {
          for (const [productId, ded] of deductions.entries()) {
            const product = productMap.get(productId);
            const nextStock = Decimal.max(0, toDecimal(product.stock_quantity).minus(ded)).toDecimalPlaces(3);
            const { error: updErr } = await adminClient
              .from('products')
              .update({ stock_quantity: nextStock.toFixed(3) })
              .eq('id', productId);
            if (updErr) throw updErr;
          }
          stockUpdated = true;
        } catch (err) {
          stockWarning = `Sale saved in Google Sheets, but Supabase stock update failed: ${err.message}`;
        }
      } else {
        stockWarning = 'Sale saved in Google Sheets. Set SUPABASE_SERVICE_ROLE_KEY in backend/.env to enable automatic stock deduction.';
      }
    }

    return res.status(sheetsResult.duplicate ? 200 : 201).json({
      success: true,
      duplicate: Boolean(sheetsResult.duplicate),
      stock_updated: stockUpdated,
      stock_warning: stockWarning,
      invoice: {
        ...sheetsResult.invoice,
        amount_paid: totalTendered.toFixed(2),
        change_amount: changeAmount.toFixed(2)
      }
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    return next(err);
  }
});

// GET /api/sales — cashiers see only their own bills; admins see all bills
router.get('/sales', requireSupabaseAuth, requireRole('cashier', 'admin'), async (req, res, next) => {
  try {
    const params = {
      search: req.query.search,
      payment_method: req.query.payment_method,
      start_date: req.query.start_date,
      end_date: req.query.end_date,
      limit: req.query.limit || 100
    };
    if (req.user.role !== 'admin') {
      params.cashier_name = req.user.full_name;
    }
    const data = await callAppsScriptGet('sales', params);
    return res.json(data);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
});

// GET /api/sales/:invoiceId — reprint / view full invoice details
router.get('/sales/:invoiceId', requireSupabaseAuth, requireRole('cashier', 'admin'), async (req, res, next) => {
  try {
    const data = await callAppsScriptGet('invoice', { invoice_id: req.params.invoiceId });
    if (req.user.role !== 'admin' && data.invoice?.cashier_name !== req.user.full_name) {
      return res.status(403).json({ success: false, message: 'You can only view or reprint your own invoices.' });
    }
    return res.json(data);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
});

// GET /api/dashboard/summary — admin only (reads sales from Google Sheets + product counts from Supabase)
router.get('/dashboard/summary', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const [sheetsResp, productsResp] = await Promise.all([
      callAppsScriptGet('dashboard').catch((err) => ({ success: false, error: err.message })),
      req.supabase
        .from('products')
        .select('id, product_name, stock_quantity, low_stock_limit, unit_type, is_active')
        .eq('is_active', true)
    ]);

    const activeProducts = productsResp.data || [];
    const lowStockProducts = activeProducts
      .filter((p) => Number(p.stock_quantity) <= Number(p.low_stock_limit))
      .sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity))
      .slice(0, 10);

    return res.json({
      success: true,
      sheets_available: Boolean(sheetsResp.success),
      sheets_error: sheetsResp.success ? null : sheetsResp.error,
      summary: {
        ...(sheetsResp.summary || {
          today_total_sales: '0.00',
          today_bills: 0,
          today_discount: '0.00',
          cash_collection: '0.00',
          upi_collection: '0.00',
          today_items_sold: 0
        }),
        total_products: activeProducts.length,
        low_stock_count: activeProducts.filter((p) => Number(p.stock_quantity) <= Number(p.low_stock_limit)).length
      },
      bill_sequence: sheetsResp.bill_sequence || null,
      weekly_chart: sheetsResp.weekly_chart || [],
      top_products: sheetsResp.top_products || [],
      recent_sales: sheetsResp.recent_sales || [],
      low_stock_products: lowStockProducts
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/bill-sequence — admin only (reads Settings / Sequence + recent Audit Log from Google Sheets)
router.get('/bill-sequence', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const data = await callAppsScriptGet('billSequence');
    return res.json(data);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
});

// POST /api/bill-sequence/reset — admin only (safe reset blocked by Apps Script if bills exist today)
router.post('/bill-sequence/reset', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const reason = String(req.body?.reason || 'Manual reset from Admin Dashboard').trim().slice(0, 200);
    const adminIdentity = `${req.user.full_name} (${req.user.email})`;
    const data = await callAppsScriptPost({
      action: 'resetBillSequence',
      admin_identity: adminIdentity,
      reason
    });
    return res.json(data);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
});

// GET /api/reports/sales — admin only (reads directly from Google Sheets)
router.get('/reports/sales', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const period = String(req.query.period || 'daily').toLowerCase();
    const format = String(req.query.format || 'json').toLowerCase();
    const data = await callAppsScriptGet('reports', {
      period,
      start_date: req.query.start_date,
      end_date: req.query.end_date
    });

    if (format === 'csv') {
      const report = data.report;
      const type = String(req.query.type || 'daily').toLowerCase();
      let csv;
      let filename;
      if (type === 'products') {
        csv = buildCsv(
          ['Product Name', 'Unit', 'Quantity Sold', 'Revenue'],
          report.by_product.map((p) => [p.product_name, p.unit, p.total_quantity, Number(p.revenue).toFixed(2)])
        );
        filename = `rr-maligai-products-${period}.csv`;
      } else if (type === 'cashiers') {
        csv = buildCsv(
          ['Cashier Name', 'Invoices', 'Total Sales', 'Discounts'],
          report.by_cashier.map((c) => [c.cashier_name, c.bills, Number(c.total_sales).toFixed(2), Number(c.total_discount).toFixed(2)])
        );
        filename = `rr-maligai-cashiers-${period}.csv`;
      } else {
        csv = buildCsv(
          ['Date', 'Invoices', 'Total Sales', 'Discounts'],
          report.daily_breakdown.map((d) => [d.sale_date, d.bills, Number(d.total_sales).toFixed(2), Number(d.discount).toFixed(2)])
        );
        filename = `rr-maligai-sales-${period}.csv`;
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(csv);
    }

    return res.json(data);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    return next(err);
  }
});

// Admin Cashier Management (uses server-side SUPABASE_SERVICE_ROLE_KEY ONLY if configured)
router.get('/admin/users', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const adminClient = createAdminSupabaseClient();
    if (!adminClient) {
      return res.status(503).json({
        success: false,
        code: 'SERVICE_ROLE_MISSING',
        message: 'Set SUPABASE_SERVICE_ROLE_KEY in backend/.env to manage users inside the app, or manage users directly in Supabase Dashboard → Authentication.'
      });
    }
    const { data, error } = await adminClient.auth.admin.listUsers();
    if (error) throw error;
    const users = (data.users || []).map((u) => ({
      id: u.id,
      email: u.email,
      full_name: u.app_metadata?.full_name || u.email,
      role: u.app_metadata?.role || 'unassigned',
      banned: Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
      last_sign_in_at: u.last_sign_in_at,
      created_at: u.created_at
    }));
    return res.json({ success: true, users });
  } catch (err) {
    return next(err);
  }
});

router.post('/admin/cashiers', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const adminClient = createAdminSupabaseClient();
    if (!adminClient) {
      return res.status(503).json({
        success: false,
        message: 'Set SUPABASE_SERVICE_ROLE_KEY in backend/.env to create cashiers here.'
      });
    }
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const fullName = String(req.body.full_name || '').trim();
    if (!email || !fullName || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Valid email, full name, and password (min 6 chars) are required.'
      });
    }
    const { data, error } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { role: 'cashier', full_name: fullName }
    });
    if (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
    return res.status(201).json({
      success: true,
      user: { id: data.user.id, email: data.user.email, full_name: fullName, role: 'cashier' }
    });
  } catch (err) {
    return next(err);
  }
});

router.put('/admin/users/:id/role', requireSupabaseAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const adminClient = createAdminSupabaseClient();
    if (!adminClient) {
      return res.status(503).json({ success: false, message: 'SUPABASE_SERVICE_ROLE_KEY not configured.' });
    }
    const { ban, password } = req.body || {};
    const updates = {};
    if (typeof ban === 'boolean') {
      updates.ban_duration = ban ? '87600h' : 'none';
    }
    if (password && String(password).length >= 6) {
      updates.password = String(password);
    }
    const { error } = await adminClient.auth.admin.updateUserById(req.params.id, updates);
    if (error) return res.status(400).json({ success: false, message: error.message });
    return res.json({ success: true, message: 'User updated.' });
  } catch (err) {
    return next(err);
  }
});

// Public barcode name lookup cache (speeds up repeated scans of Indian & global grocery items)
const barcodeNameCache = new Map();

function inferUnitType(qtyText = '', nameText = '') {
  const combined = `${qtyText} ${nameText}`.toLowerCase();
  if (/\b\d+(\.\d+)?\s*(ml|l|ltr|litre|liter)\b/.test(combined)) return 'litre';
  if (/\b\d+(\.\d+)?\s*(kg|kilo)\b/.test(combined)) return 'packet';
  if (/\b\d+(\.\d+)?\s*(g|gm|gram|grams)\b/.test(combined)) return 'packet';
  return 'piece';
}

async function fetchJsonWithTimeout(url, timeoutMs = 3500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'RRMaligaiStorePOS/2.0 (supermarket billing lookup)' }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * GET /api/barcode-lookup/:barcode
 * Looks up product name automatically from Open Food Facts (v2) with UPCitemdb fallback.
 * Authenticated admin/cashier only. Never blocks product creation if offline/unknown.
 */
router.get('/barcode-lookup/:barcode', requireSupabaseAuth, requireRole('admin', 'cashier'), async (req, res) => {
  const barcode = String(req.params.barcode || '').trim().replace(/[^a-zA-Z0-9-]/g, '');
  if (!barcode || barcode.length < 4) {
    return res.status(400).json({ success: false, found: false, message: 'Invalid barcode.' });
  }

  if (barcodeNameCache.has(barcode)) {
    return res.json({ success: true, cached: true, ...barcodeNameCache.get(barcode) });
  }

  let result = { found: false, barcode, product_name: '', brand: '', quantity: '', suggested_unit: 'packet', source: null };

  // 1. Open Food Facts (strong coverage for Indian & global packaged groceries)
  const offData = await fetchJsonWithTimeout(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,product_name_en,brands,quantity`
  );
  if (offData && offData.status === 1 && offData.product) {
    const p = offData.product;
    const rawName = (p.product_name_en || p.product_name || '').trim();
    const brand = (p.brands || '').split(',')[0].trim();
    const qty = (p.quantity || '').trim();
    if (rawName) {
      const parts = [];
      if (brand && !rawName.toLowerCase().includes(brand.toLowerCase())) parts.push(brand);
      parts.push(rawName);
      if (qty && !rawName.toLowerCase().includes(qty.toLowerCase())) parts.push(qty);
      result = {
        found: true,
        barcode,
        product_name: parts.join(' ').trim(),
        brand,
        quantity: qty,
        suggested_unit: inferUnitType(qty, rawName),
        source: 'OpenFoodFacts'
      };
    }
  }

  // 2. Fallback: UPCitemdb public trial endpoint
  if (!result.found) {
    const upcData = await fetchJsonWithTimeout(
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`
    );
    const item = upcData?.items?.[0];
    if (item && item.title) {
      const qty = (item.size || item.weight || '').trim();
      result = {
        found: true,
        barcode,
        product_name: String(item.title).trim(),
        brand: String(item.brand || '').trim(),
        quantity: qty,
        suggested_unit: inferUnitType(qty, item.title),
        source: 'UPCitemdb'
      };
    }
  }

  // Cache positive hits longer; avoid blowing memory
  if (barcodeNameCache.size > 500) {
    const firstKey = barcodeNameCache.keys().next().value;
    barcodeNameCache.delete(firstKey);
  }
  if (result.found) {
    barcodeNameCache.set(barcode, result);
  }

  return res.json({ success: true, ...result });
});

module.exports = router;
