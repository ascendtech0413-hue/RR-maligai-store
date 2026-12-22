import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient';
import { clearCachedCatalogOnLogout, refreshOfflineCatalog } from '../services/offlineSync';

const AuthContext = createContext(null);

const RECEIPT_SETTINGS_KEY = 'rr_maligai_receipt_prefs';

const DEFAULT_SETTINGS = {
  store_name: import.meta.env.VITE_STORE_NAME || 'RR MALIGAI STORE',
  store_address: 'Main Road, Tamil Nadu',
  store_phone: '+91 00000 00000',
  gstin: '',
  receipt_footer: 'Thank you!\nVisit Again.',
  paper_width: '58mm',
  max_cashier_discount_percent: 10,
  currency_symbol: '₹'
};

function loadReceiptPrefs() {
  try {
    const raw = localStorage.getItem(RECEIPT_SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function buildAppUser(sbUser) {
  if (!sbUser) return null;
  // STRICTLY read role from app_metadata (NOT editable user_metadata)
  const role = sbUser.app_metadata?.role || null;
  return {
    id: sbUser.id,
    email: sbUser.email,
    full_name: sbUser.app_metadata?.full_name || sbUser.email?.split('@')[0] || 'User',
    role
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState(loadReceiptPrefs);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [sessionNotice, setSessionNotice] = useState('');

  const saveSettings = useCallback((nextSettings) => {
    const merged = { ...DEFAULT_SETTINGS, ...nextSettings };
    setSettings(merged);
    try {
      localStorage.setItem(RECEIPT_SETTINGS_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const logout = useCallback(async (notice = '') => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    await clearCachedCatalogOnLogout();
    setUser(null);
    if (notice) setSessionNotice(notice);
  }, []);

  const login = useCallback(async (email, password) => {
    setSessionNotice('');
    if (!supabase) {
      throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in frontend/.env.');
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password
    });
    if (error) throw error;

    const appUser = buildAppUser(data.user);
    if (!appUser?.role || !['admin', 'cashier'].includes(appUser.role)) {
      await supabase.auth.signOut();
      throw new Error(
        'This account has no POS role assigned. An admin must set app_metadata.role to "admin" or "cashier" in Supabase.'
      );
    }

    setUser(appUser);
    refreshOfflineCatalog().catch(() => {});
    return appUser;
  }, []);

  useEffect(() => {
    let active = true;
    if (!supabase) {
      setLoading(false);
      return undefined;
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const appUser = buildAppUser(data?.session?.user);
      if (appUser && ['admin', 'cashier'].includes(appUser.role)) {
        setUser(appUser);
        if (navigator.onLine) refreshOfflineCatalog().catch(() => {});
      } else {
        setUser(null);
      }
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const appUser = buildAppUser(session?.user);
      if (appUser && ['admin', 'cashier'].includes(appUser.role)) {
        setUser(appUser);
      } else {
        setUser(null);
      }
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const onExpired = (e) => logout(e.detail?.message || 'Session expired.');
    window.addEventListener('rr-auth-expired', onExpired);
    return () => window.removeEventListener('rr-auth-expired', onExpired);
  }, [logout]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (user) refreshOfflineCatalog().catch(() => {});
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        settings,
        saveSettings,
        isOnline,
        isSupabaseConfigured,
        sessionNotice,
        setSessionNotice,
        login,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
