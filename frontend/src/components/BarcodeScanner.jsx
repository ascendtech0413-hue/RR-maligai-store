import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { normalizeBarcode } from '../services/scanner';

const DUPLICATE_COOLDOWN_MS = 1800;

const RETAIL_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.QR_CODE
];

export default function BarcodeScanner({ open, onClose, onScan, lastFeedback }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const controlsRef = useRef(null);
  const onScanRef = useRef(onScan);
  const lastScanRef = useRef({ code: '', at: 0 });

  const [error, setError] = useState('');
  const [starting, setStarting] = useState(true);
  const [statusText, setStatusText] = useState('Point rear camera at the barcode');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [engineName, setEngineName] = useState('');

  // Keep latest onScan callback in ref so camera NEVER restarts on parent re-renders
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  const toggleTorch = async () => {
    try {
      const track = streamRef.current?.getVideoTracks?.()[0];
      if (!track) return;
      const next = !torchOn;
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    let detectorRaf = null;
    let lastDetectAt = 0;

    setError('');
    setStarting(true);
    setTorchOn(false);
    setTorchSupported(false);
    setStatusText('Opening rear camera…');

    const handleDetected = (rawCode) => {
      if (cancelled) return;
      const code = normalizeBarcode(rawCode);
      if (!code || code.length < 3) return;

      const now = Date.now();
      if (lastScanRef.current.code === code && now - lastScanRef.current.at < DUPLICATE_COOLDOWN_MS) {
        return;
      }
      lastScanRef.current = { code, at: now };
      setStatusText(`Detected: ${code}`);
      onScanRef.current?.(code);
    };

    async function startScanner() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Camera access is unavailable. On iPhone, make sure this POS app is opened over HTTPS and camera permission is allowed.'
        );
        setStarting(false);
        return;
      }

      try {
        // Request sharp rear camera stream once — works reliably on iPhone Safari & Android Chrome
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920, min: 640 },
            height: { ideal: 1080, min: 480 }
          },
          audio: false
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) return;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('muted', 'true');
        video.srcObject = stream;
        await video.play().catch(() => {});

        // Enable continuous auto-focus & check flashlight/torch support if hardware allows
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities();
          if (caps.torch) setTorchSupported(true);
          if (caps.focusMode && Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
          }
        }

        setStarting(false);
        setStatusText('Hold barcode steady inside the green frame');

        // Fast-path: Native BarcodeDetector API (Chrome/Android/newer Safari if enabled)
        if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
          try {
            const detector = new window.BarcodeDetector({
              formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']
            });
            setEngineName('Native Fast Scan');

            const loop = async (ts) => {
              if (cancelled) return;
              if (ts - lastDetectAt > 120 && video.readyState >= 2) {
                lastDetectAt = ts;
                try {
                  const barcodes = await detector.detect(video);
                  if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
                    handleDetected(barcodes[0].rawValue);
                  }
                } catch {
                  // Ignore single-frame detection errors
                }
              }
              detectorRaf = requestAnimationFrame(loop);
            };
            detectorRaf = requestAnimationFrame(loop);
            return;
          } catch {
            // Fall through to ZXing
          }
        }

        // Cross-browser fallback (iPhone Safari): ZXing with TRY_HARDER + explicit retail formats
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, RETAIL_FORMATS);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 120,
          delayBetweenScanSuccess: 400
        });
        setEngineName('ZXing HD Scan');

        const controls = await reader.decodeFromStream(stream, video, (result) => {
          if (result && !cancelled) {
            handleDetected(result.getText());
          }
        });

        if (cancelled) {
          controls?.stop();
          return;
        }
        controlsRef.current = controls;
      } catch (err) {
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('Camera permission denied. Allow camera access in iPhone Settings → Safari → Camera.');
        } else if (name === 'NotFoundError') {
          setError('No rear camera was detected on this device.');
        } else {
          setError(err?.message || 'Unable to start barcode scanner camera.');
        }
        setStarting(false);
      }
    }

    startScanner();

    return () => {
      cancelled = true;
      if (detectorRaf) cancelAnimationFrame(detectorRaf);
      try {
        controlsRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      controlsRef.current = null;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="rr-camera-overlay" role="dialog" aria-modal="true" aria-label="Barcode Camera Scanner">
      <div className="d-flex align-items-center justify-content-between px-3 py-3 text-white bg-black gap-2">
        <div className="min-w-0">
          <div className="fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-camera-fill text-success" />
            <span>Barcode Scanner</span>
            {engineName && (
              <span className="badge bg-success bg-opacity-75 fw-normal" style={{ fontSize: '0.68rem' }}>
                {engineName}
              </span>
            )}
          </div>
          <div className="small text-white-50 text-truncate">{statusText}</div>
        </div>
        <div className="d-flex gap-2 flex-shrink-0">
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              className={`btn btn-sm rounded-3 px-2 ${torchOn ? 'btn-warning' : 'btn-outline-light'}`}
              title="Toggle flashlight"
            >
              <i className={`bi ${torchOn ? 'bi-lightning-charge-fill' : 'bi-lightning'}`} />
            </button>
          )}
          <button type="button" onClick={onClose} className="btn btn-light btn-sm fw-bold rounded-3 px-3">
            Done
          </button>
        </div>
      </div>

      <div className="rr-camera-viewport">
        <video ref={videoRef} playsInline muted autoPlay />
        {!error && (
          <div className="rr-scan-reticle">
            <div
              style={{
                position: 'absolute',
                left: 8,
                right: 8,
                top: '50%',
                height: 2,
                backgroundColor: '#4ade80',
                boxShadow: '0 0 8px #4ade80',
                opacity: 0.9
              }}
            />
          </div>
        )}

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
              Close Camera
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
            Hold barcode 10–15 cm away in good light. Supports EAN-13, EAN-8, UPC, Code 128 & QR.
          </div>
        )}
      </div>
    </div>
  );
}
