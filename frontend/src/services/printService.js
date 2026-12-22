/**
 * Thermal Receipt Printing & Bluetooth Compatibility Helper
 *
 * IMPORTANT iPhone Safari note:
 * Standard iPhone Safari does NOT support Web Bluetooth for direct ESC/POS printing.
 * This service supports:
 *   1. Clean browser print layout (58mm & 80mm CSS @page) for AirPrint / iOS print bridge / OS printers.
 *   2. Honest capability reporting for Bluetooth thermal printer testing.
 *   3. Optional RawBT / manufacturer print app handoff notes.
 */

export function applyThermalPaperStyle(paperWidth = '58mm') {
  const width = paperWidth === '80mm' ? '80mm' : '58mm';
  const styleId = 'rr-thermal-page-style';
  let styleEl = document.getElementById(styleId);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = styleId;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `
    @media print {
      @page {
        size: ${width} auto;
        margin: 0mm;
      }
    }
  `;
}

export function triggerReceiptPrint(paperWidth = '58mm') {
  return new Promise((resolve) => {
    try {
      applyThermalPaperStyle(paperWidth);

      const handleAfterPrint = () => {
        window.removeEventListener('afterprint', handleAfterPrint);
        resolve({
          dispatched: true,
          confirmed: false,
          message:
            'Print dialog closed. Confirm the paper receipt printed clearly from your printer.'
        });
      };

      window.addEventListener('afterprint', handleAfterPrint);

      // Give React one frame to render receipt DOM before calling print()
      requestAnimationFrame(() => {
        setTimeout(() => {
          try {
            window.print();
            // Fallback resolve for mobile browsers that do not fire afterprint reliably
            setTimeout(() => {
              window.removeEventListener('afterprint', handleAfterPrint);
              resolve({
                dispatched: true,
                confirmed: false,
                message:
                  'Print job sent to browser print sheet. Verify your thermal printer output.'
              });
            }, 1500);
          } catch (err) {
            window.removeEventListener('afterprint', handleAfterPrint);
            resolve({
              dispatched: false,
              confirmed: false,
              error: err.message || 'Browser printing failed or is blocked.'
            });
          }
        }, 120);
      });
    } catch (err) {
      resolve({
        dispatched: false,
        confirmed: false,
        error: err.message || 'Could not initialize print workflow.'
      });
    }
  });
}

export function detectPrinterEnvironment() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /^((?!chrome|android).)*safari/i.test(ua);
  const hasWebBluetooth = typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
  const isStandalonePWA =
    window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

  return {
    isIOS,
    isSafari,
    isStandalonePWA,
    hasWebBluetooth,
    supportsBrowserPrint: typeof window.print === 'function',
    bluetoothGuidance: hasWebBluetooth
      ? 'Web Bluetooth API is detected in this browser, though direct ESC/POS printing still depends on the printer firmware and GATT service UUID.'
      : isIOS
        ? 'iPhone Safari does not support Web Bluetooth. Use AirPrint, your printer manufacturer\'s iOS print app/SDK, or a compatible Wi-Fi/Bluetooth print bridge.'
        : 'Web Bluetooth is not available in this browser. Use browser print or the printer\'s companion app.'
  };
}

export async function testWebBluetoothAvailability() {
  if (!navigator.bluetooth) {
    return {
      ok: false,
      message:
        'Direct Web Bluetooth is not supported in this browser (expected on iPhone Safari). Use Receipt Preview + Browser Print or a compatible iOS printer app.'
    };
  }
  try {
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb']
    });
    return {
      ok: true,
      deviceName: device.name || 'Unnamed Bluetooth Device',
      message: `Bluetooth device selected: "${device.name || 'Unnamed'}". Verify test print with your printer's GATT profile or companion app.`
    };
  } catch (err) {
    return {
      ok: false,
      message: err.message || 'Bluetooth pairing cancelled or printer not reachable.'
    };
  }
}
