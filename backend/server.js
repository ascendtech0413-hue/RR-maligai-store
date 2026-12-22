const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });

const app = require('./app');
const { getSupabaseEnv } = require('./middleware/supabaseAuth');
const { getAppsScriptConfig } = require('./services/sheetsProxyService');

const PORT = Number(process.env.PORT || 5000);
const sb = getSupabaseEnv();
const gs = getAppsScriptConfig();

if (!sb.url || !sb.anonKey) {
  console.warn('WARNING: SUPABASE_URL and SUPABASE_ANON_KEY are not set in backend/.env.');
}
if (!gs.configured) {
  console.warn('WARNING: GOOGLE_APPS_SCRIPT_WEB_APP_URL and GOOGLE_APPS_SCRIPT_SECRET are not set in backend/.env.');
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`✓ RR Maligai Store Proxy (Supabase + Google Sheets) running on http://localhost:${PORT}`);
});
