const { createClient } = require('@supabase/supabase-js');

function getSupabaseEnv() {
  const url = process.env.SUPABASE_URL || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return { url, anonKey, serviceRoleKey };
}

function createUserSupabaseClient(accessToken) {
  const { url, anonKey } = getSupabaseEnv();
  if (!url || !anonKey) {
    throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be set in backend/.env.');
  }
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}
  });
}

function createAdminSupabaseClient() {
  const { url, serviceRoleKey } = getSupabaseEnv();
  if (!url || !serviceRoleKey) {
    return null;
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

function extractUserRole(user) {
  // STRICTLY read role from app_metadata (NOT user_metadata, which is user-editable)
  const role = user?.app_metadata?.role;
  if (role === 'admin' || role === 'cashier') return role;
  return null;
}

async function requireSupabaseAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ success: false, message: 'Authentication token missing.' });
    }

    const supabase = createUserSupabaseClient(token);
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({
        success: false,
        code: 'TOKEN_EXPIRED',
        message: 'Session invalid or expired. Please log in again.'
      });
    }

    const role = extractUserRole(data.user);
    if (!role) {
      return res.status(403).json({
        success: false,
        message: 'No POS role (admin or cashier) assigned to this account. Ask admin to assign app_metadata.role.'
      });
    }

    req.supabaseToken = token;
    req.supabase = supabase;
    req.user = {
      id: data.user.id,
      email: data.user.email,
      full_name: data.user.app_metadata?.full_name || data.user.email?.split('@')[0] || 'User',
      role
    };
    return next();
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to perform this action.'
      });
    }
    return next();
  };
}

module.exports = {
  getSupabaseEnv,
  createUserSupabaseClient,
  createAdminSupabaseClient,
  extractUserRole,
  requireSupabaseAuth,
  requireRole
};
