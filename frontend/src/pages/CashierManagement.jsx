import { useCallback, useEffect, useState } from 'react';
import AppLayout from '../components/AppLayout.jsx';
import api, { getApiErrorMessage } from '../services/api';

export default function CashierManagement() {
  const [users, setUsers] = useState([]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/admin/users');
      setUsers(data.users || []);
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setMsg('');
    try {
      await api.post('/admin/cashiers', { email, full_name: fullName, password });
      setEmail('');
      setFullName('');
      setPassword('');
      setMsg('Cashier account created in Supabase Auth.');
      await loadUsers();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleBan = async (u) => {
    try {
      await api.put(`/admin/users/${u.id}/role`, { ban: !u.banned });
      await loadUsers();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <AppLayout title="Users & Cashiers (Supabase Auth)">
      <div className="rr-card p-3 mb-3">
        <h2 className="h6 fw-bold mb-2">Create Cashier Account</h2>
        <div className="small text-muted mb-2">
          Uses server-side <code>SUPABASE_SERVICE_ROLE_KEY</code> only. If not configured, create users directly in Supabase Dashboard → Authentication and assign <code>app_metadata.role</code>.
        </div>
        {error && <div className="alert alert-warning small py-2 mb-2">{error}</div>}
        {msg && <div className="alert alert-success small py-2 mb-2">{msg}</div>}
        <form onSubmit={handleCreate} className="row g-2">
          <div className="col-12 col-sm-4">
            <input
              type="email"
              className="form-control rr-touch-input"
              placeholder="cashier@rrmaligaistore.com"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="col-12 col-sm-4">
            <input
              type="text"
              className="form-control rr-touch-input"
              placeholder="Full Name"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </div>
          <div className="col-12 col-sm-4">
            <input
              type="password"
              className="form-control rr-touch-input"
              placeholder="Password (min 6 chars)"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="col-12 text-end">
            <button type="submit" className="btn rr-btn-primary px-4" disabled={saving}>
              {saving ? 'Creating…' : 'Create Cashier'}
            </button>
          </div>
        </form>
      </div>

      <div className="rr-card p-3">
        <h2 className="h6 fw-bold mb-2">Supabase Auth Users</h2>
        <div className="table-responsive">
          <table className="table table-sm align-middle small mb-0">
            <thead className="table-light">
              <tr><th>User</th><th>Role</th><th>Status</th><th className="text-end">Action</th></tr>
            </thead>
            <tbody>
              {users.length === 0 ? (
                <tr><td colSpan="4" className="text-center text-muted py-3">No users loaded.</td></tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="fw-bold">{u.full_name}</div>
                      <div className="text-muted">{u.email}</div>
                    </td>
                    <td className="text-capitalize">{u.role}</td>
                    <td>
                      <span className={`rr-pill-badge ${u.banned ? 'bg-secondary-subtle text-secondary' : 'bg-success-subtle text-success'}`}>
                        {u.banned ? 'Disabled' : 'Active'}
                      </span>
                    </td>
                    <td className="text-end">
                      {u.role === 'cashier' && (
                        <button type="button" className="btn btn-sm btn-outline-secondary rounded-3" onClick={() => toggleBan(u)}>
                          {u.banned ? 'Enable' : 'Disable'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
