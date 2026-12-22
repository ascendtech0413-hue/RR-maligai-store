import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function AppLayout({ title, children }) {
  const { user, logout, isOnline, settings } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const isAdmin = user?.role === 'admin';

  return (
    <div className="rr-app-shell">
      {!isOnline && (
        <div className="rr-offline-banner px-3 py-2 text-center">
          <i className="bi bi-wifi-off me-1" />
          Offline — Using cached Supabase catalog. Sales cannot be confirmed until internet returns.
        </div>
      )}

      <header className="rr-topbar">
        <div className="container-fluid px-3 py-2 d-flex align-items-center justify-content-between gap-2">
          <div className="d-flex align-items-center gap-2 min-w-0">
            <span className="rr-brand-mark flex-shrink-0">RR</span>
            <div className="min-w-0">
              <div className="fw-bold text-truncate" style={{ fontSize: '0.96rem', lineHeight: 1.15 }}>
                {title || settings.store_name || 'RR Maligai Store'}
              </div>
              <div className="text-muted small d-flex align-items-center gap-2" style={{ fontSize: '0.73rem' }}>
                <span className="text-truncate">{user?.full_name} ({user?.role})</span>
                <span
                  className={`rounded-circle d-inline-block ${isOnline ? 'bg-success' : 'bg-warning'}`}
                  style={{ width: 7, height: 7 }}
                  title={isOnline ? 'Online' : 'Offline'}
                />
              </div>
            </div>
          </div>

          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            {isAdmin && (
              <NavLink to="/settings" className="btn btn-sm btn-outline-secondary rounded-3" title="Settings">
                <i className="bi bi-gear" />
              </NavLink>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="btn btn-sm btn-outline-danger rounded-3"
              title="Logout"
            >
              <i className="bi bi-box-arrow-right" />
              <span className="d-none d-sm-inline ms-1">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="container-fluid px-3 py-3" style={{ maxWidth: 1240 }}>
        {children}
      </main>

      <nav className="rr-bottom-nav" aria-label="Primary navigation">
        <NavLink to="/billing">
          <i className="bi bi-upc-scan" />
          <span>Billing</span>
        </NavLink>
        <NavLink to="/sales">
          <i className="bi bi-receipt" />
          <span>Bills</span>
        </NavLink>
        {isAdmin && (
          <>
            <NavLink to="/dashboard">
              <i className="bi bi-speedometer2" />
              <span>Dashboard</span>
            </NavLink>
            <NavLink to="/products">
              <i className="bi bi-box-seam" />
              <span>Products</span>
            </NavLink>
            <NavLink to="/inventory">
              <i className="bi bi-boxes" />
              <span>Stock</span>
            </NavLink>
            <NavLink to="/reports">
              <i className="bi bi-bar-chart-line" />
              <span>Reports</span>
            </NavLink>
          </>
        )}
      </nav>
    </div>
  );
}
