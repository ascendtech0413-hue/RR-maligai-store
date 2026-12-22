import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { normalizeBarcode } from '../services/scanner';

const DUPLICATE_COOLDOWN_MS = 1600;

export default function BarcodeScanner({ open, onClose, onScan, lastFeedback }) {
  const videoRef = useRef(null);
  const controlsRef = useRef(null);
  const lastScanRef = useRef({ code: '', at: 0 });
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    setError('');
    setStarting(true);

    async function startScanner() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Camera access is unavailable. On iPhone, make sure this POS app is opened over HTTPS and camera permission is allowed.'
        );
        setStarting(false);
        return;
      }

      try {
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromConstraints(
          {
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 }
            },
            audio: false
          },
          videoRef.current,
          (result) => {
            if (!result || cancelled) return;
            const code = normalizeBarcode(result.getText());
            if (!code) return;

            const now = Date.now();
            if (
              lastScanRef.current.code === code &&
              now - lastScanRef.current.at < DUPLICATE_COOLDOWN_MS
            ) {
              return;
            }
            lastScanRef.current = { code, at: now };
            onScan(code);
          }
        );

        if (cancelled) {
          controls?.stop();
          return;
        }
        controlsRef.current = controls;
        setStarting(false);
      } catch (err) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('Camera permission denied. Allow camera access in iPhone Settings > Safari > Camera.');
        } else if (name === 'NotFoundError') {
          setError('No camera was detected on this device.');
        } else {
          setError(err?.message || 'Unable to start barcode scanner camera.');
        }
        setStarting(false);
      }
    }

    startScanner();

    return () => {
      cancelled = true;
      try {
        controlsRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      controlsRef.current = null;
    };
  }, [open, onScan]);

  if (!open) return null;

  return (
    <div className="rr-camera-overlay" role="dialog" aria-modal="true" aria-label="Barcode Camera Scanner">
      <div className="d-flex align-items-center justify-content-between px-3 py-3 text-white bg-black">
        <div>
          <div className="fw-bold">
            <i className="bi bi-camera-fill text-success me-2" />
            Camera Barcode Scanner
          </div>
          <div className="small text-white-50">Point at product barcode. Keep scanning continuously.</div>
        </div>
        <button type="button" onClick={onClose} className="btn btn-light btn-sm fw-bold rounded-3 px-3">
          Done
        </button>
      </div>

      <div className="rr-camera-viewport">
        <video ref={videoRef} playsInline muted autoPlay />
        {!error && <div className="rr-scan-reticle" />}

        {starting && !error && (
          <div className="position-absolute text-white text-center bg-dark bg-opacity-75 rounded-3 px-4 py-3">
            <div className="spinner-border spinner-border-sm text-success me-2" />
            Opening rear camera…
          </div>
        )}

        {error && (
          <div className="position-absolute mx-3 p-4 bg-white rounded-4 text-center shadow" style={{ maxWidth: 360 }}>
            <i className="bi bi-camera-video-off text-danger fs-1 d-block mb-2" />
            <div className="fw-bold mb-1">Camera Scanner Unavailable</div>
            <p className="small text-muted mb-3">{error}</p>
            <button type="button" className="btn rr-btn-primary w-100" onClick={onClose}>
              Use Manual Search / HID Scanner
            </button>
          </div>
        )}
      </div>

      <div className="px-3 py-3 bg-black text-white">
        {lastFeedback ? (
          <div
            className={`rounded-3 px-3 py-2 fw-semibold small text-center ${
              lastFeedback.type === 'error' ? 'bg-danger text-white' : 'bg-success text-white'
            }`}
          >
            {lastFeedback.message}
          </div>
        ) : (
          <div className="text-center small text-white-50">
            Supports EAN-13, EAN-8, UPC-A, Code 128, Code 39 & QR barcodes.
          </div>
        )}
      </div>
    </div>
  );
}
