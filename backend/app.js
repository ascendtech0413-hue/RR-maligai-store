const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const salesProxyRoutes = require('./routes/salesProxy');
const { getAppsScriptConfig } = require('./services/sheetsProxyService');
const { getSupabaseEnv } = require('./middleware/supabaseAuth');

const app = express();

// Trust reverse proxy headers on Render so rate-limiter sees real client IPs
app.set('trust proxy', 1);

app.use(helmet());

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      const normalized = origin ? origin.replace(/\/+$/, '') : '';
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      const err = new Error(`Origin ${origin} not allowed by CORS`);
      err.statusCode = 403;
      return callback(err);
    },
    credentials: true
  })
);

app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false
  })
);

app.get('/api/health', (req, res) => {
  const sb = getSupabaseEnv();
  const gs = getAppsScriptConfig();
  res.json({
    success: true,
    service: 'RR Maligai Store POS Proxy (Supabase + Google Sheets)',
    supabase_configured: Boolean(sb.url && sb.anonKey),
    auto_stock_decrement_enabled: Boolean(sb.serviceRoleKey),
    apps_script_configured: gs.configured,
    timestamp: new Date().toISOString()
  });
});

app.use('/api', salesProxyRoutes);

app.use('/api/*', (req, res) => {
  res.status(404).json({ success: false, message: 'API endpoint not found.' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[PROXY ERROR]', err.message);
  return res.status(err.statusCode || 500).json({
    success: false,
    message: process.env.NODE_ENV === 'production' && !err.statusCode
      ? 'Internal server error.'
      : err.message
  });
});

module.exports = app;
