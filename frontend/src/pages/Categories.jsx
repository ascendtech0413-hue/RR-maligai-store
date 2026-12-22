import { useCallback, useEffect, useState } from 'react';
import AppLayout from '../components/AppLayout.jsx';
import {
  createCategory,
  deleteCategory,
  formatSupabaseError,
  listCategories,
  updateCategory
} from '../services/productService';

export default function Categories() {
  const [categories, setCategories] = useState([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      setCategories(await listCategories());
    } catch (err) {
      setError(formatSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      if (editingId) {
        await updateCategory(editingId, { name, description });
        setMsg('Category updated.');
      } else {
        await createCategory({ name, description });
        setMsg('Category created.');
      }
      setName('');
      setDescription('');
      setEditingId(null);
      await loadCategories();
    } catch (err) {
      setError(formatSupabaseError(err));
    }
  };

  const handleDelete = async (cat) => {
    if (!window.confirm(`Delete category "${cat.name}"? Products in it will become Uncategorized.`)) return;
    try {
      await deleteCategory(cat.id);
      await loadCategories();
    } catch (err) {
      setError(formatSupabaseError(err));
    }
  };

  return (
    <AppLayout title="Categories (Supabase)">
      <div className="rr-card p-3 mb-3">
        <h2 className="h6 fw-bold mb-2">{editingId ? 'Edit Category' : 'Add Category'}</h2>
        {error && <div className="alert alert-danger small py-2 mb-2">{error}</div>}
        {msg && <div className="alert alert-success small py-2 mb-2">{msg}</div>}
        <form onSubmit={handleSubmit} className="row g-2">
          <div className="col-12 col-sm-5">
            <input
              type="text"
              className="form-control rr-touch-input"
              placeholder="Category name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="col-12 col-sm-5">
            <input
              type="text"
              className="form-control rr-touch-input"
              placeholder="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="col-12 col-sm-2 d-flex gap-1">
            <button type="submit" className="btn rr-btn-primary w-100">{editingId ? 'Save' : 'Add'}</button>
            {editingId && (
              <button type="button" className="btn btn-outline-secondary" onClick={() => { setEditingId(null); setName(''); setDescription(''); }}>
                ×
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="rr-card p-3">
        <h2 className="h6 fw-bold mb-2">All Categories ({categories.length})</h2>
        {loading ? (
          <div className="text-center py-4"><div className="spinner-border text-success" /></div>
        ) : (
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0 small">
              <thead className="table-light">
                <tr><th>Name</th><th>Description</th><th className="text-end">Actions</th></tr>
              </thead>
              <tbody>
                {categories.map((cat) => (
                  <tr key={cat.id}>
                    <td className="fw-semibold">{cat.name}</td>
                    <td className="text-muted">{cat.description || '—'}</td>
                    <td className="text-end">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary rounded-3 me-1"
                        onClick={() => { setEditingId(cat.id); setName(cat.name); setDescription(cat.description || ''); }}
                      >
                        Edit
                      </button>
                      <button type="button" className="btn btn-sm btn-outline-danger rounded-3" onClick={() => handleDelete(cat)}>
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
