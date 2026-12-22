# Thermal Printer Compatibility Testing Guide (iPhone + 58 mm / 80 mm)

## Important iPhone Safari Limitation

Standard **iPhone Safari does NOT support Web Bluetooth (`navigator.bluetooth`)**. Web apps running directly in iPhone Safari cannot send raw ESC/POS bytes directly to arbitrary Bluetooth-only thermal printers without an approved bridge or printer app.

## Printing Workflow Built into This App

1. **Single Customer Receipt:** Exactly one customer receipt is rendered in `.thermal-print-only` (`Receipt.jsx`). No kitchen copy is ever generated.
2. **Paper Sizes:** Configurable `58mm` (default) and `80mm` CSS `@page` layouts in **Settings → Thermal Receipt Preferences**.
3. **Safe Failure Handling:** The invoice is saved and confirmed in Google Sheets **before** printing begins. If printing fails or the printer is disconnected, the invoice remains safely in Google Sheets and can be reprinted from **Bills** without creating a new sale.
4. **Honest Diagnostics:** **Settings → Thermal Printer & Bluetooth Diagnostics** detects iOS Safari, PWA mode, and Web Bluetooth availability accurately and never fakes printer connectivity.

## Recommended Paths for iPhone Without a Windows PC

1. **AirPrint-Compatible Receipt Printer** (most reliable directly from `window.print()`).
2. **Printer Manufacturer's iOS App / SDK** (e.g. Epson TM, Star Micronics, or printer-specific bridge apps).
3. **Wi-Fi / LAN Print Bridge** on a compact local server if using non-AirPrint hardware.

## Physical Test Checklist

- [ ] Open **Settings → Open Sample Thermal Receipt**.
- [ ] Test print on **58 mm** paper and confirm readable wrapping, aligned QTY/RATE/AMOUNT columns, totals, and footer.
- [ ] Test print on **80 mm** paper if using an 80 mm roll.
- [ ] Complete a live multi-item bill (including a loose item such as `1.5 kg` Tomato).
- [ ] Verify **exactly one** customer receipt prints.
- [ ] Turn off the printer, complete a bill → confirm Google Sheets stores the invoice, then reprint from **Bills** using the exact same Invoice ID.
