import { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, Mail, Eye, EyeOff, LogIn, RefreshCw, AlertTriangle } from 'lucide-react';
import { runBeforeLogoutGuards } from '../utils/authGuards';
import { clearSupabaseSessionCache } from '../utils/supabaseApi';

const AUTH_SYNC_CHANNEL = 'fgsb_auth_sync';
const AUTH_SYNC_STORAGE_KEY = 'fgsb_auth_sync_event';
const SESSION_REVALIDATE_MS = 30_000;

function broadcastAuthEvent(type, email = '') {
  const payload = { type, email, ts: Date.now() };
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch { /* BroadcastChannel unavailable */ }
  try {
    localStorage.setItem(AUTH_SYNC_STORAGE_KEY, JSON.stringify(payload));
  } catch { /* localStorage blocked */ }
}

function LoginScreen({ initialError = '', onSuccess }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);

  useEffect(() => {
    emailRef.current?.focus();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Please enter both email and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.authenticated) {
        setError(data?.error || 'Invalid email or password.');
        setPassword('');
        setTimeout(() => passwordRef.current?.focus(), 0);
        return;
      }
      onSuccess(data.email || trimmedEmail.toLowerCase());
    } catch {
      setError('Could not reach the authentication server. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-lock-screen">
      <form className="glass-panel app-auth-card" onSubmit={handleSubmit} noValidate>
        <div className="app-auth-badge" aria-hidden="true">
          <Lock size={26} />
        </div>
        <h1>Sign in to continue</h1>
        <p className="text-muted app-auth-subtitle">
          Authentication is required to access your billing workspace.
        </p>

        <div className="app-auth-field">
          <label className="form-label" htmlFor="auth-email">Email</label>
          <div className="app-auth-input-wrap">
            <Mail size={16} className="app-auth-input-icon" aria-hidden="true" />
            <input
              ref={emailRef}
              id="auth-email"
              name="email"
              type="email"
              className="form-input app-auth-input"
              autoComplete="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => { setEmail(e.target.value); if (error) setError(''); }}
              disabled={busy}
              required
            />
          </div>
        </div>

        <div className="app-auth-field">
          <label className="form-label" htmlFor="auth-password">Password</label>
          <div className="app-auth-input-wrap">
            <Lock size={16} className="app-auth-input-icon" aria-hidden="true" />
            <input
              ref={passwordRef}
              id="auth-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              className="form-input app-auth-input app-auth-input-password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); if (error) setError(''); }}
              disabled={busy}
              required
            />
            <button
              type="button"
              className="app-auth-eye"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        {error && <p className="app-lock-error app-auth-error" role="alert">{error}</p>}

        <button type="submit" className="btn btn-primary app-auth-submit" disabled={busy}>
          <LogIn size={16} />
          {busy ? 'Signing in…' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}

export default function AuthGate({ children }) {
  const [auth, setAuth] = useState({ status: 'checking', email: '', error: '' });
  const [retryingCheck, setRetryingCheck] = useState(false);
  const [logoutState, setLogoutState] = useState({ busy: false, error: '' });
  const authStatusRef = useRef(auth.status);
  authStatusRef.current = auth.status;

  const leaveToLogin = useCallback(() => {
    clearSupabaseSessionCache();
    try {
      sessionStorage.removeItem('gst_currentView');
      sessionStorage.removeItem('gst_editingBill');
      if (window.location.pathname !== '/') {
        window.history.replaceState({}, '', '/');
      }
    } catch { /* ignore */ }
    setLogoutState({ busy: false, error: '' });
    setAuth({ status: 'unauthenticated', email: '', error: '' });
  }, []);

  const checkSession = useCallback(async ({ background = false } = {}) => {
    if (!background) setRetryingCheck(true);
    try {
      const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data.authenticated !== 'boolean') {
        if (!background || authStatusRef.current !== 'authenticated') {
          const msg = data?.error || `Session check failed (HTTP ${res.status || 'error'}). Please retry.`;
          setAuth({ status: 'error', email: '', error: msg });
        }
        return;
      }
      if (data.authenticated) {
        try {
          if (window.location.pathname === '/login') {
            window.history.replaceState({}, '', '/dashboard');
          }
        } catch { /* ignore */ }
        setAuth({ status: 'authenticated', email: data.email || '', error: '' });
      } else if (authStatusRef.current === 'authenticated') {
        leaveToLogin();
      } else {
        setAuth({ status: 'unauthenticated', email: '', error: '' });
      }
    } catch {
      if (!background || authStatusRef.current !== 'authenticated') {
        setAuth({
          status: 'error',
          email: '',
          error: 'Could not reach the authentication server. Check your connection and retry.',
        });
      }
    } finally {
      if (!background) setRetryingCheck(false);
    }
  }, [leaveToLogin]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    const onAuthSignal = (payload) => {
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'logout' && authStatusRef.current === 'authenticated') {
        // Revalidate with the server or sign out immediately if the shared session ended.
        checkSession({ background: true });
      } else if (payload.type === 'login' && authStatusRef.current !== 'authenticated') {
        checkSession({ background: true });
      }
    };

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(AUTH_SYNC_CHANNEL);
        channel.onmessage = (e) => onAuthSignal(e.data);
      }
    } catch { /* BroadcastChannel unavailable */ }

    const onStorage = (e) => {
      if (e.key !== AUTH_SYNC_STORAGE_KEY || !e.newValue) return;
      try { onAuthSignal(JSON.parse(e.newValue)); } catch { /* ignore */ }
    };
    const revalidate = () => checkSession({ background: true });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') revalidate();
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', revalidate);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = setInterval(revalidate, SESSION_REVALIDATE_MS);
    return () => {
      try { channel?.close(); } catch { /* ignore */ }
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', revalidate);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(timer);
    };
  }, [checkSession]);

  const handleLoginSuccess = (email) => {
    try {
      sessionStorage.setItem('gst_currentView', 'dashboard');
      window.history.replaceState({}, '', '/dashboard');
    } catch { /* ignore */ }
    setLogoutState({ busy: false, error: '' });
    setAuth({ status: 'authenticated', email, error: '' });
    broadcastAuthEvent('login', email);
  };

  const performLogout = async ({ skipGuards = false } = {}) => {
    if (logoutState.busy) return;
    if (!skipGuards) {
      const allowed = await runBeforeLogoutGuards();
      if (!allowed) return;
    }
    setLogoutState({ busy: true, error: '' });
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.authenticated !== false) {
        setLogoutState({
          busy: false,
          error: data?.error || `Sign out failed (HTTP ${res.status || 'error'}). Your session may still be active.`,
        });
        return;
      }
      broadcastAuthEvent('logout');
      leaveToLogin();
    } catch {
      setLogoutState({
        busy: false,
        error: 'Could not reach the server to sign out. Please check your connection and retry.',
      });
    }
  };

  if (auth.status === 'checking') {
    return (
      <div className="app-lock-screen" role="status">
        <div className="glass-panel app-auth-card" style={{ textAlign: 'center', padding: '2rem 1.5rem' }}>
          <p className="text-muted" style={{ margin: 0 }}>Checking authentication…</p>
        </div>
      </div>
    );
  }

  if (auth.status === 'error') {
    return (
      <div className="app-lock-screen">
        <div className="glass-panel app-auth-card" role="alert">
          <div className="app-auth-badge" aria-hidden="true">
            <AlertTriangle size={26} />
          </div>
          <h1>Session check failed</h1>
          <p className="text-muted app-auth-subtitle">{auth.error}</p>
          <button
            type="button"
            className="btn btn-primary app-auth-submit"
            disabled={retryingCheck}
            onClick={() => checkSession()}
          >
            <RefreshCw size={16} />
            {retryingCheck ? 'Retrying…' : 'Retry'}
          </button>
        </div>
      </div>
    );
  }

  if (auth.status !== 'authenticated') {
    return <LoginScreen initialError={auth.error} onSuccess={handleLoginSuccess} />;
  }

  return (
    <>
      {logoutState.error && (
        <div className="app-auth-logout-banner" role="alert">
          <span>{logoutState.error}</span>
          <div className="app-auth-logout-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={logoutState.busy}
              onClick={() => performLogout({ skipGuards: true })}
            >
              {logoutState.busy ? 'Retrying…' : 'Retry sign out'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={logoutState.busy}
              onClick={() => setLogoutState({ busy: false, error: '' })}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {typeof children === 'function'
        ? children({ userEmail: auth.email, onLogout: () => performLogout() })
        : children}
    </>
  );
}
