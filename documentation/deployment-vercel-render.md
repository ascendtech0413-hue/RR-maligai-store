# Deploying RR Maligai Store POS (Vercel + Render)

## Step 1: Push Your Code to GitHub
Make sure `.gitignore` excludes `.env`, `node_modules/`, and `frontend/dist/` (already configured).

```powershell
git init
git add .
git commit -m "RR Maligai Store POS (Supabase + Google Sheets)"
git branch -M main
git remote add origin https://github.com/<your-username>/rr-maligai-store.git
git push -u origin main
```

## Step 2: Deploy Backend Proxy on Render

1. Go to https://render.com/ → **New + → Web Service** (or **Blueprint** to auto-read `render.yaml`).
2. Connect your GitHub repository.
3. Settings (if setting up manually):
   - **Root Directory:** `backend`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Region:** Singapore (closest free region to India)
4. Add Environment Variables (copy from your local `backend/.env`):
   - `NODE_ENV` = `production`
   - `SUPABASE_URL` = `https://oljjdbfpvchdjmokmvcu.supabase.co`
   - `SUPABASE_ANON_KEY` = *(your `sb_publishable_...` key)*
   - `SUPABASE_SERVICE_ROLE_KEY` = *(your `sb_secret_...` key — Render ONLY, never Vercel!)*
   - `GOOGLE_APPS_SCRIPT_WEB_APP_URL` = *(your Apps Script `/exec` URL)*
   - `GOOGLE_APPS_SCRIPT_SECRET` = *(your `APP_SECRET`)*
   - `MAX_CASHIER_DISCOUNT_PERCENT` = `10`
   - `ALLOW_NEGATIVE_STOCK` = `false`
   - `CORS_ORIGIN` = *(add your Vercel URL in Step 4, e.g. `https://rr-maligai-pos.vercel.app`)*
5. Deploy and copy your Render URL: e.g. `https://rr-maligai-store-proxy.onrender.com`.
6. Check `https://<your-render-url>/api/health` → confirm all three flags are `true`.

> **Free-tier tip:** Render's free plan sleeps after 15 minutes of inactivity (first request after sleep takes ~30–50 seconds). For an active supermarket billing counter, consider Render Starter ($7/mo) or a light uptime ping during shop hours.

## Step 3: Deploy Frontend PWA on Vercel

1. Go to https://vercel.com/ → **Add New → Project**.
2. Import the same GitHub repository.
3. Configure:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Add Environment Variables:
   - `VITE_SUPABASE_URL` = `https://oljjdbfpvchdjmokmvcu.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = *(your `sb_publishable_...` key)*
   - `VITE_API_BASE_URL` = `https://<your-render-url>/api`
   - `VITE_STORE_NAME` = `RR MALIGAI STORE`
   - **Do NOT** add `SUPABASE_SERVICE_ROLE_KEY` or `GOOGLE_APPS_SCRIPT_SECRET` to Vercel!
5. Click **Deploy** and copy your HTTPS Vercel URL (e.g. `https://rr-maligai-pos.vercel.app`).

## Step 4: Link CORS & Supabase Redirect URLs

1. In **Render → Environment**, set:
   - `CORS_ORIGIN` = `https://rr-maligai-pos.vercel.app` *(exact domain, no trailing slash)*
   - Render auto-restarts with the new origin.
2. In **Supabase → Authentication → URL Configuration**, add your Vercel URL (`https://rr-maligai-pos.vercel.app`) to **Site URL** / **Redirect URLs**.

## Step 5: Install on Your iPhone & Test

1. Open your HTTPS Vercel URL in **iPhone Safari**.
2. Tap **Share → Add to Home Screen → Add**.
3. Open the installed **RR Maligai** icon, log in as admin, test **Scan to Add Product** with your iPhone rear camera, then test **Billing → PRINT BILL** and verify the invoice arrives in Google Sheets and stock decreases in Supabase!
