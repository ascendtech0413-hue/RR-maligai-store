# Google Sheets & Apps Script Setup — RR Maligai Store

## 1. Create the Spreadsheet

Create a Google Spreadsheet named exactly:

**`RR Maligai Store – Sales Management`**

The Apps Script automatically creates and formats these 5 worksheets on first run:
1. `Daily Sales` — Invoice ID, Date, Time, Cashier Name, Subtotal, Discount, Grand Total, Payment Method, Cash Amount, UPI Amount, Item Count, Transaction Status
2. `Sales Items` — Invoice ID, Date, Product ID, Product Name, Barcode, Quantity, Unit, Unit Price, Item Total
3. `Payments` — Invoice ID, Payment Method, Amount, Payment Reference, Payment Date
4. `Daily Reports` — Total sales, invoices, items sold, cash sales, UPI sales, discounts, cashier-wise daily sales
5. `Monthly Reports` — Monthly revenue, total invoices, payment breakdown, best-selling products, cashier-wise performance

## 2. Deploy the Apps Script Web App

1. Open your spreadsheet → **Extensions → Apps Script**.
2. Replace `Code.gs` with the full contents of [google-apps-script/Code.gs](../google-apps-script/Code.gs).
3. Open **Project Settings → Script Properties → Add script property**:
   - **Property:** `APP_SECRET`
   - **Value:** Generate a strong secret string:
     ```powershell
     node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
     ```
4. Click **Deploy → New deployment**:
   - **Type:** Web app
   - **Execute as:** Me
   - **Who has access:** Anyone
5. Authorize permissions and copy the generated `/exec` Web App URL.
6. Paste into `backend/.env` (NOT `frontend/.env`!):
   ```env
   GOOGLE_APPS_SCRIPT_WEB_APP_URL=https://script.google.com/macros/s/.../exec
   GOOGLE_APPS_SCRIPT_SECRET=<same APP_SECRET value>
   ```

## 3. How Duplicate Protection & Validation Work

- Every checkout cart generates a unique `Invoice ID` (e.g. `RR-20261222-8F3A1C`).
- The backend proxy validates every product's authoritative `selling_price`, `unit_type`, and active status against **Supabase** and recomputes subtotal, discount, grand total, and payment totals using `decimal.js`.
- Apps Script acquires `LockService.getScriptLock()`, verifies `APP_SECRET`, checks if `Invoice ID` already exists in `Daily Sales`, recomputes totals again, writes `Daily Sales`, `Sales Items`, and `Payments`, and rebuilds `Daily Reports` & `Monthly Reports` from live sheet rows.
- If a submission fails on the network, the cart is **NOT cleared** and the exact same `Invoice ID` is preserved for retry.
