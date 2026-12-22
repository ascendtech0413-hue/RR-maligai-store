import { useState } from 'react';
import Receipt from './Receipt.jsx';
import { triggerReceiptPrint } from '../services/printService';

export default function PrintReceipt({ sale, settings, isReprint = false, stockWarning = null, initialPrintStatus = null, onClose }) {
  const [paperWidth, setPaperWidth] = useState(settings?.paper_width || '58mm');
  const [printing, setPrinting] = useState(false);
  const [printFeedback, setPrintFeedback] = useState(initialPrintStatus);

  if (!sale) return null;

  const invoiceId = sale.invoice_id || sale.invoice_number || '';
  const billSerial = sale.bill_serial_number || (String(invoiceId).match(/-(\d{4})$/)?.[1] ?? '');
  const printFailed = printFeedback?.type === 'error';

  const handlePrint = async () => {
    setPrinting(true);
    setPrintFeedback(null);
    const result = await triggerReceiptPrint(paperWidth);
    setPrinting(false);
    setPrintFeedback(
      result.dispatched
        ? { type: 'info', message: result.message }
        : { type: 'error', message: result.error || 'Printer could not be opened. Sale is saved — tap Reprint Bill.' }
    );
  };

  return (
    <>
      <div className="thermal-print-only">
        <Receipt sale={sale} settings={settings} paperWidth={paperWidth} />
      </div>

      <div className="modal d-block" tabIndex="-1" style={{ backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 1090 }}>
        <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable">
          <div className="modal-content rounded-4 border-0 shadow">
            <div className="modal-header border-bottom-0 pb-2">
              <div>
                <h5 className="modal-title fw-bold mb-0">
                  {isReprint
                    ? `Reprint Bill${billSerial ? ` #${billSerial}` : ''}`
                    : `Bill${billSerial ? ` #${billSerial}` : ''} Completed`}
                </h5>
                <div className="small text-muted">
                  Invoice ID: <strong>{invoiceId}</strong>
                  {isReprint && ' (No new bill number created)'}
                </div>
              </div>
              <button type="button" className="btn-close" onClick={onClose} aria-label="Close" />
            </div>

            <div className="modal-body pt-0">
              {!isReprint && (
                <div className="alert alert-success small py-2 mb-2">
                  <i className="bi bi-check-circle-fill me-1" />
                  Bill saved securely in Google Sheets.
                </div>
              )}

              {stockWarning && (
                <div className="alert alert-warning small py-2 mb-2">
                  <i className="bi bi-exclamation-triangle me-1" />
                  {stockWarning}
                </div>
              )}

              {printFeedback && (
                <div className={`alert small py-2 mb-2 fw-semibold ${printFailed ? 'alert-danger' : 'alert-info'}`}>
                  {printFailed && <i className="bi bi-printer me-1" />}
                  {printFailed ? `Print Failed – Reprint Bill (${printFeedback.message})` : printFeedback.message}
                </div>
              )}

              <div className="d-flex justify-content-center gap-2 mb-3">
                <button
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 fw-semibold ${paperWidth === '58mm' ? 'btn-success' : 'btn-outline-secondary'}`}
                  onClick={() => setPaperWidth('58mm')}
                >
                  58 mm Thermal
                </button>
                <button
                  type="button"
                  className={`btn btn-sm rounded-pill px-3 fw-semibold ${paperWidth === '80mm' ? 'btn-success' : 'btn-outline-secondary'}`}
                  onClick={() => setPaperWidth('80mm')}
                >
                  80 mm Thermal
                </button>
              </div>

              <div className="border rounded-3 p-3 bg-light d-flex justify-content-center">
                <div className="shadow-sm bg-white">
                  <Receipt sale={sale} settings={settings} paperWidth={paperWidth} />
                </div>
              </div>
            </div>

            <div className="modal-footer d-flex gap-2">
              <button type="button" className="btn btn-outline-secondary flex-fill rounded-3" style={{ minHeight: 46 }} onClick={onClose}>
                {isReprint ? 'Close' : 'Next Customer'}
              </button>
              <button
                type="button"
                className={`btn flex-fill fw-bold rounded-3 ${printFailed ? 'btn-danger' : 'rr-btn-primary'}`}
                style={{ minHeight: 46 }}
                onClick={handlePrint}
                disabled={printing}
              >
                {printing ? (
                  <>
                    <span className="spinner-border spinner-border-sm me-2" />
                    Opening Print…
                  </>
                ) : (
                  <>
                    <i className="bi bi-printer-fill me-2" />
                    {printFailed ? 'Print Failed – Reprint Bill' : isReprint ? 'Reprint Bill' : 'Print Receipt'}
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
