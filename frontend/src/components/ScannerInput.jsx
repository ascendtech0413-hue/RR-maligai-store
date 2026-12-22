import { useEffect, useRef, useState } from 'react';
import { normalizeBarcode } from '../services/scanner';

/**
 * Scan-Only Barcode Input (Camera + HID USB / Bluetooth Scanners)
 * - Blocks manual keyboard typing so items are ONLY added by scanning.
 * - Accepts rapid keystroke bursts from wired USB / wireless Bluetooth HID scanners
 *   ending with Enter/Return (inter-key interval <= 80ms).
 */
const MAX_HID_KEY_INTERVAL_MS = 80;
const MIN_BARCODE_LENGTH = 3;

export default function ScannerInput({ onBarcodeSubmit, onOpenCamera, autoFocus = true, loading = false }) {
  const [statusNote, setStatusNote] = useState('');
  const inputRef = useRef(null);
  const bufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    if (!statusNote) return undefined;
    const t = setTimeout(() => setStatusNote(''), 2500);
    return () => clearTimeout(t);
  }, [statusNote]);

  const handleKeyDown = (e) => {
    const now = Date.now();
    const delta = now - lastKeyTimeRef.current;

    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const scanned = normalizeBarcode(bufferRef.current);
      bufferRef.current = '';
      lastKeyTimeRef.current = 0;

      if (scanned.length >= MIN_BARCODE_LENGTH) {
        setStatusNote('');
        onBarcodeSubmit(scanned);
      } else if (scanned.length > 0) {
        setStatusNote('Manual entry is disabled. Scan barcode using Camera or HID scanner.');
      }
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (bufferRef.current.length === 0 || delta <= MAX_HID_KEY_INTERVAL_MS) {
        bufferRef.current += e.key;
      } else {
        // Human-paced typing detected — reset buffer so manual entry cannot submit
        bufferRef.current = e.key;
        setStatusNote('Manual entry is disabled. Scan barcode using Camera or HID scanner.');
      }
      lastKeyTimeRef.current = now;
    }
  };

  return (
    <div className="rr-card p-3 mb-3">
      <div className="d-flex align-items-center justify-content-between mb-2">
        <label htmlFor="hid-scanner-input" className="small fw-bold text-success text-uppercase mb-0">
          <i className="bi bi-upc-scan me-1" />
          Barcode Scan Only
        </label>
        <span className="rr-pill-badge bg-success-subtle text-success">
          <span className="rounded-circle bg-success d-inline-block" style={{ width: 6, height: 6 }} />
          {loading ? 'Looking up…' : 'Ready to Scan'}
        </span>
      </div>

      <button
        type="button"
        className="btn rr-btn-primary w-100 d-flex align-items-center justify-content-center gap-2 mb-2"
        style={{ minHeight: 54, fontSize: '1.05rem' }}
        onClick={onOpenCamera}
        disabled={loading}
      >
        <i className="bi bi-camera-fill fs-4" />
        <span>Scan Barcode with Camera</span>
      </button>

      {/* Hidden/read-only capture field for USB & Bluetooth HID keyboard scanners */}
      <input
        ref={inputRef}
        id="hid-scanner-input"
        type="text"
        readOnly
        inputMode="none"
        autoComplete="off"
        className="form-control rr-scanner-input text-center bg-light"
        value=""
        onChange={() => {}}
        onKeyDown={handleKeyDown}
        onPaste={(e) => {
          e.preventDefault();
          setStatusNote('Paste disabled. Scan barcode using Camera or HID scanner.');
        }}
        placeholder="USB / Bluetooth scanner active (tap here to focus)"
      />

      {statusNote ? (
        <div className="small text-danger fw-semibold mt-2 text-center">
          <i className="bi bi-shield-lock me-1" />
          {statusNote}
        </div>
      ) : (
        <div className="form-text small mt-1 text-center">
          Items are added by barcode scan only. Repeated scans increase quantity automatically.
        </div>
      )}
    </div>
  );
}
