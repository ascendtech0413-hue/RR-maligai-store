# RR Maligai Store — Smart Supermarket POS PWA (Supabase + Google Sheets)

Mobile-first supermarket billing, barcode scanning, thermal receipt printing, **Supabase** product & inventory management, and **Google Sheets** sales & reporting (via **Google Apps Script**).

Built in **JavaScript/JSX only** (React + Vite + Bootstrap 5 + Supabase JS SDK + lightweight Express security proxy).

## Architecture

- **Supabase (PostgreSQL + Auth + RLS):** Product catalog, categories, barcodes, inventory stock, and role-based authentication (`admin` / `cashier`) **ONLY**. No sales or invoice tables in Supabase.
- **Google Sheets (`RR Maligai Store – Sales Management`):** All sales records (`Daily Sales`, `Sales Items`, `Payments`, `Daily Reports`, `Monthly Reports`).
- **Google Apps Script (`google-apps-script/Code.gs`):** Validates and writes invoices with lock-protected duplicate Invoice ID prevention, computes live reports.
- **Backend Proxy (`backend/`):** Database-free Express proxy that verifies Supabase JWTs, validates authoritative product prices from Supabase, keeps `GOOGLE_APPS_SCRIPT_WEB_APP_URL` and `GOOGLE_APPS_SCRIPT_SECRET` strictly server-side, and optionally decrements stock on confirmed sales when `SUPABASE_SERVICE_ROLE_KEY` is configured server-side.
- **Frontend PWA (`frontend/`):** Mobile-first iPhone billing UI, ZXing camera scanner, USB/Bluetooth HID scanner input, manual loose-weight search, 58mm/80mm single customer thermal receipt.

## Folder Structure

- `frontend/` — React 18 + Vite + Bootstrap 5 + `@supabase/supabase-js` + ZXing PWA
- `backend/` — Slim Express proxy (no database, no MySQL)
- `supabase/` — `schema.sql` (`categories`, `products`, `product_barcodes` + RLS) & `seed_categories.sql`
- `google-apps-script/` — `Code.gs` Web App script
- `documentation/` — Setup, Google Sheets, scanner, and printer testing guides

## Quick Start

1. Run [supabase/schema.sql](supabase/schema.sql) and [supabase/seed_categories.sql](supabase/seed_categories.sql) in your **Supabase** project SQL Editor.
2. Create users in Supabase Auth and assign `app_metadata.role` (`admin` or `cashier`).
3. Deploy [google-apps-script/Code.gs](google-apps-script/Code.gs) to your Google Spreadsheet `RR Maligai Store – Sales Management` and set Script Property `APP_SECRET`.
4. Copy `backend/.env.example` → `backend/.env` and `frontend/.env.example` → `frontend/.env`, fill in your keys, then run:
   ```powershell
   cd backend
   npm install
   npm run dev
   ```
   ```powershell
   cd frontend
   npm install
   npm run dev
   ```
5. Open `http://localhost:5173` (or your HTTPS deployed URL on iPhone).
