import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const DISMISS_KEY = 'rr_pwa_install_dismissed_v2';
const PwaContext = createContext(null);

function detectEnvironment() {
  if (typeof window === 'undefined') {
    return { isIOS: false, isSafari: false, isAndroid: false, isStandalone: false };
  }
  const ua = window.navigator.userAgent || '';
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isSafari = isIOS && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  return { isIOS, isSafari, isAndroid, isStandalone };
}

export function PwaProvider({ children }) {
  const [env] = useState(detectEnvironment);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showIosGuideModal, setShowIosGuideModal] = useState(false);
  const [connectionToast, setConnectionToast] = useState(null);

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        // Check for new deployed version periodically (every 30 mins)
        setInterval(() => {
          registration.update().catch(() => {});
        }, 30 * 60 * 1000);
      }
    }
  });

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setDismissed(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  useEffect(() => {
    const onOnline = () => {
      setConnectionToast({ type: 'success', text: 'Back online — live Google Sheets billing ready.' });
      setTimeout(() => setConnectionToast(null), 3500);
    };
    const onOffline = () => {
      setConnectionToast({
        type: 'warning',
        text: 'Offline — cached products available. Finalizing bills waits for internet.'
      });
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const dismissInstallBanner = useCallback(() => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage error
    }
  }, []);

  const triggerInstall = useCallback(async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        dismissInstallBanner();
      }
      return { outcome: choice.outcome };
    }
    if (env.isIOS) {
      setShowIosGuideModal(true);
      return { outcome: 'ios-guide' };
    }
    return { outcome: 'manual' };
  }, [deferredPrompt, env.isIOS, dismissInstallBanner]);

  const canOfferInstall = !env.isStandalone && (Boolean(deferredPrompt) || env.isIOS || env.isAndroid);
  const showBanner = !dismissed && !env.isStandalone && (Boolean(deferredPrompt) || env.isIOS || env.isAndroid);

  return (
    <PwaContext.Provider
      value={{
        ...env,
        canInstallNative: Boolean(deferredPrompt),
        canOfferInstall,
        needRefresh,
        triggerInstall,
        openIosGuide: () => setShowIosGuideModal(true),
        appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.1.0'
      }}
    >
      {children}

      {/* Service Worker Update Notification (Safe — never drops pending IndexedDB data) */}
      {needRefresh && (
        <div
          className="position-fixed start-50 translate-middle-x px-3"
          style={{ top: 'calc(10px + env(safe-area-inset-top))', zIndex: 2500, width: 'min(94vw, 440px)' }}
        >
          <div className="bg-dark text-white rounded-4 shadow-lg p-3 d-flex align-items-center justify-content-between gap-2">
            <div className="small">
              <div className="fw-bold">Update Available</div>
              <div className="text-white-50">A new version of RR Maligai POS is ready.</div>
            </div>
            <div className="d-flex gap-1 flex-shrink-0">
              <button
                type="button"
                className="btn btn-sm btn-outline-light rounded-3"
                onClick={() => setNeedRefresh(false)}
              >
                Later
              </button>
              <button
                type="button"
                className="btn btn-sm btn-success fw-bold rounded-3"
                onClick={() => updateServiceWorker(true)}
              >
                Update Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Online / Offline Reconnection Toast */}
      {connectionToast && (
        <div
          className="position-fixed start-50 translate-middle-x px-3"
          style={{ top: 'calc(64px + env(safe-area-inset-top))', zIndex: 2400, width: 'min(92vw, 420px)' }}
        >
          <div
            className={`alert py-2 px-3 small fw-semibold shadow-sm mb-0 text-center rounded-3 ${
              connectionToast.type === 'success' ? 'alert-success' : 'alert-warning'
            }`}
          >
            <i className={`bi ${connectionToast.type === 'success' ? 'bi-wifi' : 'bi-wifi-off'} me-1`} />
            {connectionToast.text}
          </div>
        </div>
      )}

      {/* Non-blocking Dismissible Install Now Banner */}
      {showBanner && (
        <div
          className="position-fixed start-50 translate-middle-x px-3"
          style={{ bottom: 'calc(78px + env(safe-area-inset-bottom))', zIndex: 1040, width: 'min(96vw, 460px)' }}
        >
          <div className="bg-white border-2 border border-success rounded-4 shadow-lg p-3 d-flex align-items-center justify-content-between gap-2">
            <div className="d-flex align-items-center gap-2 min-w-0">
              <span className="rr-brand-mark flex-shrink-0">RR</span>
              <div className="small min-w-0">
                <div className="fw-bold text-dark">RR Maligai Store App</div>
                <div className="text-muted text-truncate">
                  {deferredPrompt
                    ? 'Install directly to your Home Screen.'
                    : env.isIOS
                      ? 'Add to iPhone Home Screen in 3 taps.'
                      : 'Install for fast full-screen billing.'}
                </div>
              </div>
            </div>
            <div className="d-flex align-items-center gap-1 flex-shrink-0">
              <button
                type="button"
                className="btn btn-sm btn-success fw-bold rounded-3 px-3 d-flex align-items-center gap-1"
                style={{ minHeight: 38 }}
                onClick={triggerInstall}
              >
                <i className="bi bi-download" />
                <span>Install Now</span>
              </button>
              <button
                type="button"
                className="btn-close ms-1"
                aria-label="Dismiss install guide"
                onClick={dismissInstallBanner}
              />
            </div>
          </div>
        </div>
      )}

      {/* iPhone Safari Add to Home Screen Step-by-Step Guide */}
      {showIosGuideModal && (
        <div className="modal d-block" style={{ backgroundColor: 'rgba(0,0,0,0.55)', zIndex: 2600 }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content rounded-4 border-0 shadow">
              <div className="modal-header border-bottom-0 pb-1">
                <h5 className="modal-title fw-bold">Install on iPhone (Safari)</h5>
                <button type="button" className="btn-close" onClick={() => setShowIosGuideModal(false)} />
              </div>
              <div className="modal-body small">
                <p className="text-muted mb-3">
                  iPhone Safari does not show an automatic install popup. Add RR Maligai Store in 3 quick taps:
                </p>
                <ol className="ps-3 mb-0">
                  <li className="mb-2">
                    Tap the <strong>Share</strong> icon <i className="bi bi-box-arrow-up text-primary" /> at the bottom of Safari.
                  </li>
                  <li className="mb-2">
                    Scroll down and tap <strong>Add to Home Screen</strong> <i className="bi bi-plus-square text-dark" />.
                  </li>
                  <li>
                    Tap <strong>Add</strong> in the top-right corner. Launch <strong>RR Maligai</strong> from your Home Screen!
                  </li>
                </ol>
              </div>
              <div className="modal-footer border-top-0">
                <button
                  type="button"
                  className="btn rr-btn-primary w-100"
                  onClick={() => {
                    setShowIosGuideModal(false);
                    dismissInstallBanner();
                  }}
                >
                  Got It
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PwaContext.Provider>
  );
}

export function usePwa() {
  return useContext(PwaContext);
}
