import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { usePwa } from '../components/PwaManager.jsx';

export default function Login() {
  const { login, sessionNotice, isSupabaseConfigured } = useAuth();
  const pwa = usePwa();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter both email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const loggedInUser = await login(email.trim(), password);
      navigate(loggedInUser.role === 'admin' ? '/dashboard' : '/billing', { replace: true });
    } catch (err) {
      setError(err?.message || 'Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="rr-login-page">
      <div className="rr-card p-4 p-sm-5 w-100 shadow-sm" style={{ maxWidth: 420 }}>
        <div className="text-center mb-4">
          <div
            className="mx-auto mb-3 d-flex align-items-center justify-content-center rounded-4 text-white fw-bolder shadow-sm"
            style={{ width: 64, height: 64, backgroundColor: '#15803d', fontSize: '1.55rem' }}
          >
            RR
          </div>
          <h1 className="h4 fw-bold mb-1">RR Maligai Store</h1>
          <p className="text-muted small mb-0">Supabase Products · Google Sheets Sales POS</p>
        </div>

        {!isSupabaseConfigured && (
          <div className="alert alert-danger small py-2 mb-3">
            <i className="bi bi-exclamation-triangle-fill me-1" />
            Missing <code>VITE_SUPABASE_URL</code> or <code>VITE_SUPABASE_ANON_KEY</code> in <code>frontend/.env</code>.
          </div>
        )}

        {sessionNotice && (
          <div className="alert alert-warning small py-2 mb-3">
            <i className="bi bi-clock-history me-1" />
            {sessionNotice}
          </div>
        )}

        {error && (
          <div className="alert alert-danger small py-2 mb-3" role="alert">
            <i className="bi bi-exclamation-circle-fill me-1" />
            {error}
          </div>
        )}

        {pwa && !pwa.isStandalone && (pwa.canInstallNative || pwa.isIOS || pwa.isAndroid) && (
          <button
            type="button"
            className="btn btn-outline-success w-100 fw-bold rounded-3 mb-3 d-flex align-items-center justify-content-center gap-2"
            style={{ minHeight: 46 }}
            onClick={() => pwa.triggerInstall()}
          >
            <i className="bi bi-download fs-5" />
            <span>Install Now — Add App to Home Screen</span>
          </button>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="mb-3">
            <label htmlFor="login-email" className="form-label small fw-semibold">
              Email Address
            </label>
            <div className="input-group">
              <span className="input-group-text bg-white">
                <i className="bi bi-envelope text-muted" />
              </span>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                autoCapitalize="none"
                autoCorrect="off"
                className="form-control rr-touch-input"
                placeholder="cashier@rrmaligaistore.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="mb-4">
            <label htmlFor="login-password" className="form-label small fw-semibold">
              Password
            </label>
            <div className="input-group">
              <span className="input-group-text bg-white">
                <i className="bi bi-lock text-muted" />
              </span>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className="form-control rr-touch-input"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
              </button>
            </div>
          </div>

          <button type="submit" className="btn rr-btn-primary w-100" disabled={submitting || !isSupabaseConfigured}>
            {submitting ? (
              <>
                <span className="spinner-border spinner-border-sm me-2" />
                Signing In…
              </>
            ) : (
              <>
                <i className="bi bi-box-arrow-in-right me-2" />
                Sign In to POS
              </>
            )}
          </button>
        </form>

        <div className="mt-4 pt-3 border-top text-center small text-muted">
          <i className="bi bi-shield-check text-success me-1" />
          Secured by Supabase Auth & Role-Based RLS
        </div>
      </div>
    </div>
  );
}
