import { useCallback, useEffect, useRef, useState } from 'react';
import { HTMLCanvasElementLuminanceSource } from '@zxing/browser';
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  MultiFormatReader
} from '@zxing/library';
import { normalizeBarcode } from '../services/scanner';

const DUPLICATE_COOLDOWN_MS = 1800;
const DECODE_INTERVAL_MS = 110;
const MAX_DECODE_WIDTH = 960;

const RETAIL_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF
];

const FORMAT_NAMES = {
  [BarcodeFormat.EAN_13]: 'EAN-13',
  [BarcodeFormat.EAN_8]: 'EAN-8',
  [BarcodeFormat.UPC_A]: 'UPC-A',
  [BarcodeFormat.UPC_E]: 'UPC-E',
  [BarcodeFormat.CODE_128]: 'Code 128',
  [BarcodeFormat.CODE_39]: 'Code 39',
  [BarcodeFormat.ITF]: 'ITF'
};

function devLog(...args) {
  if (import.meta.env.DEV) {
    // eslint-disable-next-line no-console
    console.debug('[BarcodeScanner]', ...args);
  }
}

function createZxingReader() {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, RETAIL_FORMATS);
  hints.set(DecodeHintType.TRY_HARDER, true);
  const reader = new MultiFormatReader();
  reader.setHints(hints);
  return reader;
}

function tryDecodeCanvas(reader, canvas) {
  const source = new HTMLCanvasElementLuminanceSource(canvas);
  try {
    return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(source)));
  } catch {
    // Retry with GlobalHistogramBinarizer for shiny/glare supermarket wrappers
    try {
      return reader.decodeWithState(new BinaryBitmap(new GlobalHistogramBinarizer(source)));
    } catch {
      return null;
    }
  }
}

export function validateScannedBarcode(raw) {
  const cleaned = normalizeBarcode(raw);
  if (!cleaned || cleaned.length < 3 || cleaned.length > 64) {
    return null;
  }
  // Return strictly as string — preserves leading zeros and valid barcode characters
  return String(cleaned);
}

function mapCameraError(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in your browser/iPhone Settings → Safari → Camera, then tap Retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera was found on this device. Connect a camera or use a USB/Bluetooth barcode scanner.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The camera is already in use by another app or tab. Close other camera apps and tap Retry.';
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return 'The selected camera does not support the requested resolution. Tap Retry to switch cameras.';
  }
  return err?.message || 'Unable to start the camera. Check permissions and tap Retry.';
}

/**
 * Reusable Camera Barcode Scanner (Billing continuous mode + Add Product singleShot mode)
 * Decodes directly from a single clean <video> stream onto a reusable <canvas>
 * using ZXing MultiFormatReader (avoids BrowserCodeReader.decodeFromStream double-attach bug on iOS Safari).
 */
export default function BarcodeScanner({
  open,
  onClose,
  onScan,
  lastFeedback = null,
  singleShot = false,
  title = 'Scan Barcode'
}) {
  const videoRef = useRef(null);
  const fullCanvasRef = useRef(null);
  const cropCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const activeRunIdRef = useRef(0);
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  const lastScanRef = useRef({ code: '', at: 0 });
  const singleShotFiredRef = useRef(false);

  const [error, setError] = useState('');
  const [starting, setStarting] = useState(true);
  const [statusText, setStatusText] = useState('Position the barcode inside the frame.');
  const [detectedText, setDetectedText] = useState('');
  const [cameras, setCameras] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    onScanRef.current = onScan;
    onCloseRef.current = onClose;
  }, [onScan, onClose]);

  const stopAllMedia = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
      devLog('Camera stream tracks stopped & cleaned up.');
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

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

  const handleSwitchCamera = () => {
    if (cameras.length < 2) return;
    const currentIdx = cameras.findIndex((c) => c.deviceId === selectedDeviceId);
    const nextCam = cameras[(currentIdx + 1) % cameras.length];
    if (nextCam?.deviceId) {
      devLog('Switching camera to:', nextCam.label || nextCam.deviceId);
      setSelectedDeviceId(nextCam.deviceId);
    }
  };

  const handleRetry = () => {
    setError('');
    setSelectedDeviceId('');
    setRetryCount((c) => c + 1);
  };

  useEffect(() => {
    if (!open) {
      stopAllMedia();
      singleShotFiredRef.current = false;
      setDetectedText('');
      return undefined;
    }

    const runId = ++activeRunIdRef.current;
    let cancelled = false;
    singleShotFiredRef.current = false;
    lastScanRef.current = { code: '', at: 0 };

    setError('');
    setStarting(true);
    setTorchOn(false);
    setTorchSupported(false);
    setDetectedText('');
    setStatusText('Opening camera…');

    const isStale = () => cancelled || activeRunIdRef.current !== runId;

    const emitDecoded = (rawText, formatLabel = 'Barcode') => {
      if (isStale()) return;
      if (singleShot && singleShotFiredRef.current) return;

      const barcode = validateScannedBarcode(rawText);
      if (!barcode) return;

      const now = Date.now();
      if (!singleShot && lastScanRef.current.code === barcode && now - lastScanRef.current.at < DUPLICATE_COOLDOWN_MS) {
        return;
      }

      lastScanRef.current = { code: barcode, at: now };
      devLog('Barcode detected:', { barcode, format: formatLabel, singleShot });

      if (singleShot) {
        singleShotFiredRef.current = true;
        setDetectedText(`Scanned (${formatLabel}): ${barcode}`);
        setStatusText('Barcode captured!');
        stopAllMedia();
        onScanRef.current?.(barcode, formatLabel);
      } else {
        setDetectedText(`Scanned (${formatLabel}): ${barcode}`);
        onScanRef.current?.(barcode, formatLabel);
      }
    };

    async function init() {
      // Check secure context & mediaDevices support
      const isLocalhost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
      if (!window.isSecureContext && !isLocalhost) {
        setError('Camera access requires HTTPS. Open this app using its secure https:// link on iPhone Safari.');
        setStarting(false);
        return;
      }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera API is not supported in this browser. Open in Safari (iPhone) or Chrome (Android).');
        setStarting(false);
        return;
      }

      // Log permission state if supported
      if (navigator.permissions?.query) {
        navigator.permissions
          .query({ name: 'camera' })
          .then((status) => devLog('Camera permission state:', status.state))
          .catch(() => {});
      }

      // Open single camera stream (prefer rear camera)
      const videoConstraint = selectedDeviceId
        ? {
            deviceId: { exact: selectedDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          }
        : {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 }
          };

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
      } catch (firstErr) {
        if (firstErr?.name === 'OverconstrainedError' || firstErr?.name === 'ConstraintNotSatisfiedError') {
          devLog('Retrying getUserMedia with basic { video: true } fallback');
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw firstErr;
        }
      }

      if (isStale()) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      video.setAttribute('playsinline', 'true');
      video.setAttribute('muted', 'true');
      video.muted = true;
      video.srcObject = stream;
      await video.play();

      // Wait until video frame dimensions are actually ready
      await new Promise((resolve) => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          resolve();
          return;
        }
        const onMeta = () => {
          video.removeEventListener('loadedmetadata', onMeta);
          resolve();
        };
        video.addEventListener('loadedmetadata', onMeta);
        setTimeout(resolve, 1200);
      });

      if (isStale()) {
        stopAllMedia();
        return;
      }

      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings?.() || {};
      devLog('Camera initialized:', {
        label: track?.label,
        width: video.videoWidth,
        height: video.videoHeight,
        facingMode: settings.facingMode
      });

      // Query available cameras after permission is granted (labels are populated now on iOS)
      if (navigator.mediaDevices.enumerateDevices) {
        navigator.mediaDevices
          .enumerateDevices()
          .then((list) => {
            if (isStale()) return;
            const videoInputs = list.filter((d) => d.kind === 'videoinput');
            devLog('Available cameras:', videoInputs.map((d) => d.label || d.deviceId));
            setCameras(videoInputs);
            if (!selectedDeviceId && settings.deviceId) {
              setSelectedDeviceId(settings.deviceId);
            }
          })
          .catch(() => {});
      }

      // Torch & continuous focus support (when hardware exposes capabilities)
      if (track && typeof track.getCapabilities === 'function') {
        const caps = track.getCapabilities();
        if (caps.torch) setTorchSupported(true);
        const advanced = {};
        if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
          advanced.focusMode = 'continuous';
        }
        if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
          advanced.exposureMode = 'continuous';
        }
        if (Object.keys(advanced).length > 0) {
          track.applyConstraints({ advanced: [advanced] }).catch(() => {});
        }
      }

      setStarting(false);
      setStatusText('Position the barcode inside the frame.');

      // Prepare reusable offscreen canvases & ZXing reader
      if (!fullCanvasRef.current) fullCanvasRef.current = document.createElement('canvas');
      if (!cropCanvasRef.current) cropCanvasRef.current = document.createElement('canvas');

      const zxingReader = createZxingReader();
      let nativeDetector = null;
      if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
        try {
          nativeDetector = new window.BarcodeDetector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf']
          });
          devLog('Native BarcodeDetector enabled alongside ZXing.');
        } catch {
          nativeDetector = null;
        }
      }

      let lastDecodeAt = 0;
      let frameParity = 0;

      const scanLoop = async (ts) => {
        if (isStale()) return;

        if (video.readyState >= 2 && video.videoWidth > 0 && ts - lastDecodeAt >= DECODE_INTERVAL_MS) {
          lastDecodeAt = ts;
          frameParity += 1;

          // 1. Try native BarcodeDetector first when supported
          if (nativeDetector) {
            try {
              const found = await nativeDetector.detect(video);
              if (found && found.length > 0 && found[0].rawValue) {
                emitDecoded(found[0].rawValue, String(found[0].format || 'Barcode').toUpperCase());
                if (singleShot && singleShotFiredRef.current) return;
              }
            } catch {
              // Fall through to ZXing
            }
          }

          // 2. ZXing decode — alternates between center-cropped barcode strip & full frame
          const vw = video.videoWidth;
          const vh = video.videoHeight;

          if (frameParity % 2 === 1) {
            // Center strip matching the green scanning reticle (best for close EAN-13/8)
            const cropW = Math.floor(vw * 0.88);
            const cropH = Math.floor(vh * 0.42);
            const sx = Math.floor((vw - cropW) / 2);
            const sy = Math.floor((vh - cropH) / 2);
            const scale = Math.min(1, MAX_DECODE_WIDTH / cropW);
            const cw = Math.max(1, Math.floor(cropW * scale));
            const ch = Math.max(1, Math.floor(cropH * scale));
            const cCanvas = cropCanvasRef.current;
            cCanvas.width = cw;
            cCanvas.height = ch;
            const cCtx = cCanvas.getContext('2d', { willReadFrequently: true });
            if (cCtx) {
              cCtx.drawImage(video, sx, sy, cropW, cropH, 0, 0, cw, ch);
              const res = tryDecodeCanvas(zxingReader, cCanvas);
              if (res) {
                emitDecoded(res.getText(), FORMAT_NAMES[res.getBarcodeFormat()] || 'Barcode');
                if (singleShot && singleShotFiredRef.current) return;
              }
            }
          } else {
            // Full frame pass
            const scale = Math.min(1, MAX_DECODE_WIDTH / vw);
            const fw = Math.max(1, Math.floor(vw * scale));
            const fh = Math.max(1, Math.floor(vh * scale));
            const fCanvas = fullCanvasRef.current;
            fCanvas.width = fw;
            fCanvas.height = fh;
            const fCtx = fCanvas.getContext('2d', { willReadFrequently: true });
            if (fCtx) {
              fCtx.drawImage(video, 0, 0, fw, fh);
              const res = tryDecodeCanvas(zxingReader, fCanvas);
              if (res) {
                emitDecoded(res.getText(), FORMAT_NAMES[res.getBarcodeFormat()] || 'Barcode');
                if (singleShot && singleShotFiredRef.current) return;
              }
            }
          }
        }

        if (!isStale()) {
          rafRef.current = requestAnimationFrame(scanLoop);
        }
      };

      devLog('Scanner decode loop started.');
      rafRef.current = requestAnimationFrame(scanLoop);
    }

    init().catch((err) => {
      if (isStale()) return;
      devLog('Camera initialization failed:', err?.name, err?.message);
      setError(mapCameraError(err));
      setStarting(false);
    });

    return () => {
      cancelled = true;
      stopAllMedia();
    };
  }, [open, selectedDeviceId, retryCount, singleShot, stopAllMedia]);

  if (!open) return null;

  return (
    <div className="rr-camera-overlay" role="dialog" aria-modal="true" aria-label={title}>
      <div className="d-flex align-items-center justify-content-between px-3 py-3 text-white bg-black gap-2">
        <div className="min-w-0">
          <div className="fw-bold d-flex align-items-center gap-2">
            <i className="bi bi-camera-fill text-success" />
            <span className="text-truncate">{title}</span>
            {!starting && !error && (
              <span className="badge bg-success fw-normal" style={{ fontSize: '0.68rem' }}>
                Scanning…
              </span>
            )}
          </div>
          <div className="small text-white-50 text-truncate">{statusText}</div>
        </div>
        <div className="d-flex gap-2 flex-shrink-0">
          {cameras.length > 1 && (
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="btn btn-outline-light btn-sm rounded-3 px-2"
              title="Switch camera"
              aria-label="Switch camera"
            >
              <i className="bi bi-arrow-repeat" />
            </button>
          )}
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              className={`btn btn-sm rounded-3 px-2 ${torchOn ? 'btn-warning' : 'btn-outline-light'}`}
              title="Toggle flashlight"
              aria-label="Toggle flashlight"
            >
              <i className={`bi ${torchOn ? 'bi-lightning-charge-fill' : 'bi-lightning'}`} />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              activeRunIdRef.current += 1;
              stopAllMedia();
              onCloseRef.current?.();
            }}
            className="btn btn-success fw-bold rounded-3 px-4"
            style={{ minHeight: 42, minWidth: 84, fontSize: '0.95rem' }}
          >
            DONE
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
            Starting rear camera…
          </div>
        )}

        {error && (
          <div className="position-absolute mx-3 p-4 bg-white rounded-4 text-center shadow" style={{ maxWidth: 360 }}>
            <i className="bi bi-camera-video-off text-danger fs-1 d-block mb-2" />
            <div className="fw-bold mb-1">Camera Scanner Unavailable</div>
            <p className="small text-muted mb-3">{error}</p>
            <div className="d-flex gap-2">
              <button type="button" className="btn btn-outline-secondary flex-fill rounded-3" onClick={onClose}>
                Close
              </button>
              <button type="button" className="btn rr-btn-primary flex-fill" onClick={handleRetry}>
                Retry
              </button>
            </div>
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
        ) : detectedText ? (
          <div className="rounded-3 px-3 py-2 fw-semibold small text-center bg-success text-white">
            <i className="bi bi-check-circle-fill me-1" />
            {detectedText}
          </div>
        ) : (
          <div className="text-center small text-white-50">
            Position the barcode inside the frame. Supports EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39 & ITF.
          </div>
        )}
      </div>
    </div>
  );
}
