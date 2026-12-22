import { useState } from 'react';
import Receipt from './Receipt.jsx';
import { triggerReceiptPrint } from '../services/printService';

export default function PrintReceipt({ sale, settings, isReprint = false, stockWarning = null, initialPrintStatus = null, onClose }) {
  const [paperWidth, setPaperWidth] = useState(settings?.paper_width || '58mm');
  const [printing, setPrinting] = useState(false);
  const [printFeedback, setPrintFeedback] = useState(initialPrintStatus);

  if (!sale) return null;

  const handlePrint = async () => {
    setPrinting(true);
    setPrintFeedback(null);
    const result = await triggerReceiptPrint(paperWidth);
    setPrinting(false);
    setPrintFeedback(
      result.dispatched
        ? { type: 'info', message: result.message }
        : { type: 'error', message: result.error || 'Printer could not be opened. Invoice is saved in Google Sheets.' }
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
                  {isReprint ? 'Reprint Customer Receipt' : 'Sale Saved in Google Sheets'}
                </h5>
                <div className="small text-muted">
                  Invoice: <strong>{sale.invoice_id || sale.invoice_number}</strong>
                  {isReprint && ' (No new sale submitted)'}
                </div>
              </div>
              <button type="button" className="btn-close" onClick={onClose} aria-label="Close" />
            </div>

            <div className="modal-body pt-0">
              {!isReprint && (
                <div className="alert alert-success small py-2 mb-2">
                  <i className="bi bi-check-circle-fill me-1" />
                  Confirmed & saved to Google Sheets (Daily Sales, Sales Items & Payments).
                </div>
              )}

              {stockWarning && (
                <div className="alert alert-warning small py-2 mb-2">
                  <i className="bi bi-exclamation-triangle me-1" />
                  {stockWarning}
                </div>
              )}

              {printFeedback && (
                <div className={`alert small py-2 mb-2 ${printFeedback.type === 'error' ? 'alert-danger' : 'alert-info'}`}>
                  {printFeedback.message}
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
              <button type="button" className="btn btn-outline-secondary flex-fill rounded-3" onClick={onClose}>
                {isReprint ? 'Close' : 'Next Customer'}
              </button>
              <button type="button" className="btn rr-btn-primary flex-fill" onClick={handlePrint} disabled={printing}>
                <i className="bi bi-printer-fill me-2" />
                {printing ? 'Opening Print…' : isReprint ? 'Reprint Receipt' : 'Print Receipt'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
