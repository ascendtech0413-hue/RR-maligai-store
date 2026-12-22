# Barcode Scanner Testing Guide — iPhone, USB & Bluetooth

## 1. iPhone Camera Scanner (Built-In)

- Requires **HTTPS** in production (`localhost` works on desktop dev only).
- Supported formats via `@zxing/browser`: EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, QR.
- **Test Checklist:**
  - [ ] Tap **Camera** button on the Billing screen.
  - [ ] Verify iOS Safari prompts for camera permission and rear camera opens.
  - [ ] Scan a registered barcode → verify beep sound, green toast message, and item added to cart.
  - [ ] Hold the barcode steady → verify duplicate cooldown (1.6 s) prevents unintended double addition.
  - [ ] Scan again after moving away and back → verify quantity increases by 1 in the SAME cart.
  - [ ] Scan an unregistered barcode → verify **Product Not Found** message and NO wrong item added.
  - [ ] Deny camera permission temporarily → verify clear error message and manual fallback button.

## 2. Wireless Bluetooth Barcode Scanner (HID Mode)

- Pair the scanner in **iPhone Settings → Bluetooth**.
- Ensure the scanner is configured in **HID Keyboard Mode** (NOT SPP/BLE proprietary mode) with **Enter/Return suffix** enabled.
- *Tip:* On iOS, pairing a Bluetooth HID scanner hides the on-screen keyboard by default; most scanners support a quick double-trigger or special barcode to toggle the iOS keyboard when needed.
- **Test Checklist:**
  - [ ] Focus the **Barcode Scanner** input box on Billing.
  - [ ] Scan product 1 → confirm characters type + Enter submits + item adds + input stays focused.
  - [ ] Scan product 2 → confirm it appends to the SAME cart.
  - [ ] Scan product 1 again → confirm quantity increases to 2.
  - [ ] Scan unknown barcode → confirm Product Not Found banner appears.

## 3. Wired USB Barcode Scanner (HID Mode)

- Requires an appropriate **Lightning/USB-C to USB Camera Adapter** for iPhone (older Lightning iPhones may need a **powered** adapter if the scanner draws high current).
- **Test Checklist:**
  - [ ] Connect scanner through adapter and confirm scanner laser/LED powers on.
  - [ ] Test scanning into iPhone Notes app first to verify HID characters + Return newline.
  - [ ] Test continuously in RR Maligai POS Billing screen (3+ items, repeated scan, unknown barcode).
  - [ ] Record exact scanner brand/model and adapter used so cashiers know the approved hardware.
