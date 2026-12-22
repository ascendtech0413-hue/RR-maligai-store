# Setup Guide — RR Maligai Store (Supabase + Google Sheets)

## 1. Supabase Setup (Products, Inventory & Auth ONLY)

1. Create a new project at [supabase.com](https://supabase.com/).
2. Open **SQL Editor → New Query** and run [supabase/schema.sql](../supabase/schema.sql).
   - Creates `public.categories`, `public.products`, and `public.product_barcodes`.
   - Applies strict RLS policies using `auth.jwt() -> 'app_metadata' ->> 'role'` (`admin` / `cashier`).
   - Revokes `anon` access completely.
   - Contains **NO** sales, invoice, or payment tables.
3. Run [supabase/seed_categories.sql](../supabase/seed_categories.sql) to insert default supermarket categories.
4. Create your Admin & Cashier users in **Authentication → Users → Add User** (check *Auto Confirm User*).
5. Assign roles in SQL Editor (never use `user_metadata` for roles!):
   ```sql
   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
     || '{"role":"admin","full_name":"Store Owner"}'::jsonb
   where email = 'admin@rrmaligaistore.com';

   update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
     || '{"role":"cashier","full_name":"Main Cashier"}'::jsonb
   where email = 'cashier1@rrmaligaistore.com';
   ```
   *(Users must sign out and sign back in after role updates so their JWT refreshes.)*
6. Copy your **Project URL** and **anon/publishable key** from **Project Settings → API**.

## 2. Google Sheets & Apps Script Setup

See [google-sheets-setup.md](google-sheets-setup.md).

## 3. Environment Configuration

### Backend Proxy (`backend/.env`)
```powershell
Copy-Item backend\.env.example backend\.env
```
Set:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `GOOGLE_APPS_SCRIPT_WEB_APP_URL`
- `GOOGLE_APPS_SCRIPT_SECRET` (exact same value as `APP_SECRET` in Apps Script Properties)
- *(Optional, server-side ONLY)* `SUPABASE_SERVICE_ROLE_KEY` — enables automatic post-sale stock decrement in Supabase and in-app Cashier Account Management. **Never put this key in `frontend/.env`.**

### Frontend PWA (`frontend/.env`)
```powershell
Copy-Item frontend\.env.example frontend\.env
```
Set:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_API_BASE_URL=/api` *(or your deployed backend proxy URL, e.g. `https://api.example.com/api`)*

## 4. Install & Run

```powershell
# Terminal 1 — Backend Security Proxy
cd backend
npm install
npm run dev

# Terminal 2 — Frontend PWA
cd frontend
npm install
npm run dev
```

Verify backend health at `http://localhost:5000/api/health`.
Verify frontend at `http://localhost:5173`.

## 5. Production Build & iPhone PWA Install

```powershell
cd frontend
npm run build
```
Deploy `frontend/dist` and `backend/` over **HTTPS**. On iPhone Safari, open the HTTPS URL → **Share → Add to Home Screen**.
