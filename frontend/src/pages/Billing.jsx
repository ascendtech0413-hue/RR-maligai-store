import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import AppLayout from '../components/AppLayout.jsx';
import ScannerInput from '../components/ScannerInput.jsx';
import BarcodeScanner from '../components/BarcodeScanner.jsx';
import Cart from '../components/Cart.jsx';
import PaymentSelector from '../components/PaymentSelector.jsx';
import PrintReceipt from '../components/PrintReceipt.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import api, { getApiErrorMessage } from '../services/api';
import { findProductByBarcode } from '../services/productService';
import { findCachedProductByBarcode, refreshOfflineCatalog, removeFailedSubmission, saveFailedSubmission } from '../services/offlineSync';
import { calcCartTotals, formatMoney, generateInvoiceId, toDec } from '../services/money';
import { playErrorTone, playScanBeep } from '../services/scanner';
import { triggerReceiptPrint } from '../services/printService';

export default function Billing() {
  const { user, settings, isOnline } = useAuth();
  const isAdmin = user?.role === 'admin';
  const currency = settings.currency_symbol || '₹';

  const [cart, setCart] = useState([]);
  const [discountType, setDiscountType] = useState('amount');
  const [discountValue, setDiscountValue] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [cashReceived, setCashReceived] = useState('');
  const [upiAmount, setUpiAmount] = useState('');
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [upiRef, setUpiRef] = useState('');

  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanLoading, setScanLoading] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [unknownBarcode, setUnknownBarcode] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [failedRetryKey, setFailedRetryKey] = useState(null);
  const [completedSale, setCompletedSale] = useState(null);
  const [stockWarning, setStockWarning] = useState(null);
  const [printStatus, setPrintStatus] = useState(null);

  // Unique idempotency key per active cart — actual sequential Bill No (0001, 0002...)
  // is allocated atomically by Google Apps Script ONLY when finalizing the bill.
  const idempotencyKeyRef = useRef(generateInvoiceId('KEY'));

  const totals = useMemo(
    () => calcCartTotals(cart, { discountType, discountValue: discountValue || 0 }),
    [cart, discountType, discountValue]
  );

  useEffect(() => {
    if (!feedback || feedback.sticky) return undefined;
    const t = setTimeout(() => setFeedback(null), 3500);
    return () => clearTimeout(t);
  }, [feedback]);

  const addProductToCart = useCallback(
    (product, matchedBarcode = null) => {
      setUnknownBarcode(null);
      setCart((prev) => {
        const existingIndex = prev.findIndex(
          (item) => item.product_id === product.id && item.billing_unit === product.unit_type
        );
        if (existingIndex >= 0) {
          const updated = [...prev];
          const currQty = Number(updated[existingIndex].quantity) || 0;
          const inc = ['kg', 'litre'].includes(product.unit_type) ? 0.5 : 1;
          updated[existingIndex] = {
            ...updated[existingIndex],
            quantity: Number((currQty + inc).toFixed(3))
          };
          return updated;
        }
        return [
          ...prev,
          {
            cartKey: `${product.id}-${product.unit_type}-${Date.now()}`,
            product_id: product.id,
            barcode: matchedBarcode || product.barcode || product.alternate_barcode || '',
            product_name: product.product_name,
            selling_price: product.selling_price,
            stock_quantity: Number(product.stock_quantity),
            unit_type: product.unit_type,
            billing_unit: product.unit_type,
            quantity: 1
          }
        ];
      });

      playScanBeep();
      setFeedback({
        type: 'success',
        message: `Added: ${product.product_name} (${formatMoney(product.selling_price, currency)}/${product.unit_type})`
      });
    },
    [currency]
  );

  const handleBarcodeLookup = useCallback(
    async (barcode) => {
      if (!barcode) return;
      setScanLoading(true);
      try {
        let product = null;
        if (navigator.onLine) {
          try {
            product = await findProductByBarcode(barcode);
          } catch {
            product = await findCachedProductByBarcode(barcode);
          }
        } else {
          product = await findCachedProductByBarcode(barcode);
        }

        if (!product) {
          playErrorTone();
          setUnknownBarcode(barcode);
          setFeedback({ type: 'error', message: `Product Not Found for barcode "${barcode}".` });
          return;
        }
        addProductToCart(product, barcode);
      } finally {
        setScanLoading(false);
      }
    },
    [addProductToCart]
  );

  const handleUpdateQuantity = (cartKey, qty) => {
    setCart((prev) => prev.map((item) => (item.cartKey === cartKey ? { ...item, quantity: qty } : item)));
  };

  const handleChangeUnit = (cartKey, newUnit) => {
    setCart((prev) =>
      prev.map((item) => {
        if (item.cartKey !== cartKey) return item;
        let nextQty = Number(item.quantity) || 1;
        if (item.billing_unit === 'kg' && newUnit === 'gram') nextQty = Math.round(nextQty * 1000);
        else if (item.billing_unit === 'gram' && newUnit === 'kg') nextQty = Number((nextQty / 1000).toFixed(3));
        else if (item.billing_unit === 'litre' && newUnit === 'ml') nextQty = Math.round(nextQty * 1000);
        else if (item.billing_unit === 'ml' && newUnit === 'litre') nextQty = Number((nextQty / 1000).toFixed(3));
        return { ...item, billing_unit: newUnit, quantity: nextQty || 1 };
      })
    );
  };

  const handleRemoveItem = (cartKey) => {
    setCart((prev) => prev.filter((item) => item.cartKey !== cartKey));
  };

  const resetCartForNextCustomer = () => {
    setCart([]);
    setDiscountValue('');
    setDiscountType('amount');
    setPaymentMethod('CASH');
    setCashReceived('');
    setUpiAmount('');
    setUpiConfirmed(false);
    setUpiRef('');
    setUnknownBarcode(null);
    setFailedRetryKey(null);
    idempotencyKeyRef.current = generateInvoiceId('KEY');
  };

  const buildPaymentsPayload = () => {
    const due = toDec(totals.grandTotal);
    if (paymentMethod === 'CASH') {
      const cashAmt = cashReceived === '' ? due : toDec(cashReceived);
      if (cashAmt.lt(due)) {
        throw new Error(`Cash received (${formatMoney(cashAmt, currency)}) is less than grand total (${formatMoney(due, currency)}).`);
      }
      return [{ payment_method: 'CASH', amount: cashAmt.toFixed(2), confirmed_by_cashier: true }];
    }
    if (paymentMethod === 'UPI') {
      if (!upiConfirmed) throw new Error('Please confirm that the UPI payment was received.');
      return [{ payment_method: 'UPI', amount: due.toFixed(2), reference_note: upiRef.trim() || '', confirmed_by_cashier: true }];
    }
    const upiAmt = toDec(upiAmount);
    const cashAmt = toDec(cashReceived);
    if (upiAmt.lte(0) || cashAmt.lte(0)) throw new Error('Enter both UPI and Cash amounts for split payment.');
    if (!upiConfirmed) throw new Error('Please confirm the UPI portion was received.');
    if (upiAmt.gt(due)) throw new Error('UPI amount cannot exceed grand total.');
    if (upiAmt.plus(cashAmt).lt(due)) throw new Error('Combined Cash + UPI is less than grand total.');
    return [
      { payment_method: 'UPI', amount: upiAmt.toFixed(2), reference_note: upiRef.trim() || '', confirmed_by_cashier: true },
      { payment_method: 'CASH', amount: cashAmt.toFixed(2), confirmed_by_cashier: true }
    ];
  };

  const handleCompleteBill = async () => {
    if (submitting) return;
    if (cart.length === 0) {
      setFeedback({ type: 'error', message: 'Cart is empty. Scan a product barcode first.' });
      return;
    }
    if (!navigator.onLine) {
      playErrorTone();
      setFeedback({
        type: 'error',
        sticky: true,
        message: 'Internet is offline. Your cart is safely kept — reconnect and tap PRINT BILL to save to Google Sheets.'
      });
      return;
    }

    const invalidLine = cart.find((i) => !i.quantity || Number(i.quantity) <= 0);
    if (invalidLine) {
      setFeedback({ type: 'error', message: `Invalid quantity for "${invalidLine.product_name}".` });
      return;
    }

    let paymentsPayload;
    try {
      paymentsPayload = buildPaymentsPayload();
    } catch (err) {
      playErrorTone();
      setFeedback({ type: 'error', message: err.message });
      return;
    }

    const payload = {
      idempotency_key: idempotencyKeyRef.current,
      items: cart.map((item) => ({
        product_id: item.product_id,
        barcode: item.barcode,
        quantity: Number(item.quantity),
        billing_unit: item.billing_unit
      })),
      discount_amount: discountType === 'amount' ? Number(discountValue || 0) : 0,
      discount_percent: discountType === 'percent' ? Number(discountValue || 0) : 0,
      payments: paymentsPayload
    };

    setSubmitting(true);
    setFeedback(null);
    setPrintStatus(null);
    setStockWarning(null);
    try {
      const { data } = await api.post('/sales', payload);
      if (!data?.success || !data.invoice) {
        throw new Error(data?.message || 'Google Sheets did not confirm the sale.');
      }

      // Only clear cart & failed queue AFTER confirmed save in Google Sheets!
      await removeFailedSubmission(payload.idempotency_key).catch(() => {});
      setCompletedSale(data.invoice);
      setStockWarning(data.stock_warning || null);
      resetCartForNextCustomer();
      refreshOfflineCatalog().catch(() => {});

      const pRes = await triggerReceiptPrint(settings.paper_width || '58mm');
      setPrintStatus(
        pRes.dispatched
          ? { type: 'info', message: pRes.message }
          : { type: 'error', message: pRes.error || 'Printing failed. Invoice is saved — tap Reprint Bill.' }
      );
    } catch (err) {
      playErrorTone();
      const msg = getApiErrorMessage(err, 'Failed to save bill to Google Sheets. Cart NOT cleared.');
      // Preserve exact idempotency key so retrying NEVER creates a duplicate bill number!
      setFailedRetryKey(idempotencyKeyRef.current);
      await saveFailedSubmission({ ...payload, invoice_id: idempotencyKeyRef.current }, msg, user?.id).catch(() => {});
      setFeedback({
        type: 'error',
        sticky: true,
        message: `${msg} (Cart preserved — retrying keeps the exact same transaction.)`
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout title="Billing Counter">
      {feedback && (
        <div
          className={`alert py-2 px-3 small fw-semibold mb-3 d-flex align-items-center justify-content-between gap-2 ${
            feedback.type === 'error' ? 'alert-danger' : 'alert-success'
          }`}
          role="alert"
        >
          <span>
            <i className={`bi ${feedback.type === 'error' ? 'bi-exclamation-triangle-fill' : 'bi-check-circle-fill'} me-2`} />
            {feedback.message}
          </span>
          <button type="button" className="btn-close btn-sm flex-shrink-0" onClick={() => setFeedback(null)} />
        </div>
      )}

      {unknownBarcode && (
        <div className="alert alert-warning py-2 px-3 small mb-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
          <div>
            <strong>Barcode not registered:</strong> <code>{unknownBarcode}</code>.{' '}
            {isAdmin ? 'Register it in Products.' : 'Ask an admin to register this barcode.'}
          </div>
          {isAdmin && (
            <Link to={`/products?barcode=${encodeURIComponent(unknownBarcode)}`} className="btn btn-sm btn-warning fw-semibold">
              Register Barcode
            </Link>
          )}
        </div>
      )}

      <div className="rr-billing-grid">
        <div>
          <ScannerInput
            onBarcodeSubmit={handleBarcodeLookup}
            onOpenCamera={() => setCameraOpen(true)}
            loading={scanLoading}
          />
        </div>

        <div>
          <Cart
            items={cart}
            totals={totals}
            discountType={discountType}
            discountValue={discountValue}
            onDiscountTypeChange={setDiscountType}
            onDiscountValueChange={setDiscountValue}
            onUpdateQuantity={handleUpdateQuantity}
            onChangeUnit={handleChangeUnit}
            onRemove={handleRemoveItem}
            onClearCart={resetCartForNextCustomer}
            maxCashierDiscountPercent={settings.max_cashier_discount_percent || 10}
            isAdmin={isAdmin}
            currencySymbol={currency}
          />

          {cart.length > 0 && (
            <PaymentSelector
              total={totals.grandTotal}
              method={paymentMethod}
              onMethodChange={setPaymentMethod}
              cashReceived={cashReceived}
              onCashReceivedChange={setCashReceived}
              upiAmount={upiAmount}
              onUpiAmountChange={setUpiAmount}
              upiConfirmed={upiConfirmed}
              onUpiConfirmedChange={setUpiConfirmed}
              upiRef={upiRef}
              onUpiRefChange={setUpiRef}
              currencySymbol={currency}
            />
          )}

          <button
            type="button"
            className="btn rr-btn-print w-100 d-flex align-items-center justify-content-center gap-2 mb-2"
            disabled={submitting || cart.length === 0}
            onClick={handleCompleteBill}
          >
            {submitting ? (
              <>
                <span className="spinner-border spinner-border-sm" />
                Processing Bill…
              </>
            ) : (
              <>
                <i className="bi bi-printer-fill fs-5" />
                <span>
                  {failedRetryKey ? 'RETRY BILL' : 'PRINT BILL'}
                  {cart.length > 0 ? ` · ${formatMoney(totals.grandTotal, currency)}` : ''}
                </span>
              </>
            )}
          </button>

          {failedRetryKey && (
            <div className="text-center small text-danger fw-semibold">
              Previous save failed — retrying reuses the exact same transaction key so no duplicate bill number is created.
            </div>
          )}
          {!isOnline && (
            <div className="text-center small text-warning-emphasis fw-semibold mt-1">
              Offline: reconnect before pressing PRINT BILL so Google Sheets confirms the invoice.
            </div>
          )}
        </div>
      </div>

      <BarcodeScanner
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={handleBarcodeLookup}
        lastFeedback={feedback}
      />

      {completedSale && (
        <PrintReceipt
          sale={completedSale}
          settings={settings}
          isReprint={false}
          stockWarning={stockWarning}
          initialPrintStatus={printStatus}
          onClose={() => {
            setCompletedSale(null);
            setPrintStatus(null);
            setStockWarning(null);
          }}
        />
      )}
    </AppLayout>
  );
}
