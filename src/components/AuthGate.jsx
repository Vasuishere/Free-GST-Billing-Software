import { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, Mail, Eye, EyeOff, LogIn, RefreshCw, AlertTriangle } from 'lucide-react';
import { runBeforeLogoutGuards } from '../utils/authGuards';
import { clearSupabaseSessionCache } from '../utils/supabaseApi';
import { isPrimaryAdminEmail, normalizeEmail, normalizePermissions } from '../utils/rbac';

function resolveAuthUser(data, fallbackEmail = '') {
  const email = String(data?.email || fallbackEmail || '').trim().toLowerCase();
  const primaryAdminEmail = normalizeEmail(data?.primaryAdminEmail);
  const hasExplicitAdmin = typeof data?.isAdmin === 'boolean';
  const isAdmin = hasExplicitAdmin
    ? data.isAdmin
    : (isPrimaryAdminEmail(email, primaryAdminEmail) || (!Array.isArray(data?.permissions) && data?.role !== 'user'));
  return {
    email,
    name: String(data?.name || ''),
    isAdmin,
    role: isAdmin ? 'admin' : 'user',
    permissions: isAdmin ? null : normalizePermissions(data?.permissions),
    primaryAdminEmail,
  };
}

const AUTH_SYNC_CHANNEL = 'fgsb_auth_sync';
const AUTH_SYNC_STORAGE_KEY = 'fgsb_auth_sync_event';
const ACTIVITY_STORAGE_KEY = 'fgsb_auth_last_activity';
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const TOUCH_THROTTLE_MS = 60 * 1000;
const IDLE_CHECK_MS = 10 * 1000;
const SESSION_REVALIDATE_MS = 30_000;

function readDeviceLastActivity() {
  try {
    const n = Number(localStorage.getItem(ACTIVITY_STORAGE_KEY) || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function writeDeviceLastActivity(ts = Date.now()) {
  try {
    localStorage.setItem(ACTIVITY_STORAGE_KEY, String(ts));
  } catch { /* localStorage blocked */ }
}

function clearDeviceLastActivity() {
  try {
    localStorage.removeItem(ACTIVITY_STORAGE_KEY);
  } catch { /* localStorage blocked */ }
}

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
  useEffect(() => {
    if (initialError) setError(initialError);
  }, [initialError]);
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
      onSuccess(resolveAuthUser(data, trimmedEmail.toLowerCase()));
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
  const [auth, setAuth] = useState({ status: 'checking', email: '', name: '', isAdmin: false, role: 'user', permissions: null, primaryAdminEmail: '', error: '' });
  const [retryingCheck, setRetryingCheck] = useState(false);
  const [logoutState, setLogoutState] = useState({ busy: false, error: '' });
  const authStatusRef = useRef(auth.status);
  authStatusRef.current = auth.status;
  const lastActivityRef = useRef(0);
  const lastTouchRef = useRef(0);
  const touchPromiseRef = useRef(null);
  const touchAbortRef = useRef(null);
  const loggingOutRef = useRef(false);
  const idleLogoutRef = useRef(false);

  const stopPendingTouch = useCallback(async () => {
    try { touchAbortRef.current?.abort(); } catch { /* ignore */ }
    const pending = touchPromiseRef.current;
    if (pending) {
      await pending.catch(() => {});
    }
  }, []);

  const leaveToLogin = useCallback((errorMsg = '') => {
    loggingOutRef.current = false;
    touchAbortRef.current = null;
    touchPromiseRef.current = null;
    clearSupabaseSessionCache();
    clearDeviceLastActivity();
    lastActivityRef.current = 0;
    lastTouchRef.current = 0;
    try {
      sessionStorage.removeItem('gst_currentView');
      sessionStorage.removeItem('gst_editingBill');
      if (window.location.pathname !== '/') {
        window.history.replaceState({}, '', '/');
      }
    } catch { /* ignore */ }
    setLogoutState({ busy: false, error: '' });
    setAuth({ status: 'unauthenticated', email: '', name: '', isAdmin: false, role: 'user', permissions: null, primaryAdminEmail: '', error: errorMsg });
  }, []);

  const performIdleLogout = useCallback(async (reason = 'Signed out after 10 minutes of inactivity. Please sign in again.') => {
    if (idleLogoutRef.current || loggingOutRef.current || authStatusRef.current !== 'authenticated') return;
    idleLogoutRef.current = true;
    loggingOutRef.current = true;
    clearDeviceLastActivity();
    try {
      await stopPendingTouch();
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch { /* ensure client still locks out after idle timeout */ } finally {
      broadcastAuthEvent('logout');
      leaveToLogin(reason);
      idleLogoutRef.current = false;
      loggingOutRef.current = false;
    }
  }, [leaveToLogin, stopPendingTouch]);

  const touchSession = useCallback(async (now = Date.now()) => {
    if (touchPromiseRef.current || idleLogoutRef.current || loggingOutRef.current || authStatusRef.current !== 'authenticated') return;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    touchAbortRef.current = controller;
    let shouldIdleLogout = false;
    const pending = (async () => {
      try {
        const res = await fetch('/api/auth/touch', {
          method: 'POST',
          credentials: 'include',
          ...(controller ? { signal: controller.signal } : {}),
        });
        const data = await res.json().catch(() => null);
        if (controller?.signal.aborted || loggingOutRef.current || idleLogoutRef.current) return;
        if (res.status === 401) {
          shouldIdleLogout = true;
          return;
        }
        if (res.ok) {
          lastTouchRef.current = now;
          if (data && (typeof data.isAdmin === 'boolean' || Array.isArray(data.permissions))) {
            const nextUser = resolveAuthUser(data);
            setAuth((prev) => {
              if (prev.status !== 'authenticated') return prev;
              const samePerms = JSON.stringify(prev.permissions) === JSON.stringify(nextUser.permissions);
              if (prev.email === nextUser.email && prev.isAdmin === nextUser.isAdmin && prev.primaryAdminEmail === nextUser.primaryAdminEmail && samePerms) return prev;
              return { ...prev, ...nextUser };
            });
          }
        }
      } catch {
        /* transient or aborted error; local idle timer and next check still enforce timeout */
      }
    })();
    touchPromiseRef.current = pending;
    try {
      await pending;
    } finally {
      if (touchPromiseRef.current === pending) touchPromiseRef.current = null;
      if (touchAbortRef.current === controller) touchAbortRef.current = null;
    }
    if (shouldIdleLogout && !loggingOutRef.current && !idleLogoutRef.current) {
      await performIdleLogout('Signed out after 10 minutes of inactivity. Please sign in again.');
    }
  }, [performIdleLogout]);

  const checkSession = useCallback(async ({ background = false } = {}) => {
    if (background && (idleLogoutRef.current || loggingOutRef.current)) return;
    if (!background) setRetryingCheck(true);
    try {
      const res = await fetch('/api/auth/session', { credentials: 'include', cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (idleLogoutRef.current || loggingOutRef.current) return;
      if (!res.ok || !data || typeof data.authenticated !== 'boolean') {
        if (!background || authStatusRef.current !== 'authenticated') {
          const msg = data?.error || `Session check failed (HTTP ${res.status || 'error'}). Please retry.`;
          setAuth({ status: 'error', email: '', error: msg });
        }
        return;
      }
      if (data.authenticated) {
        const now = Date.now();
        const stored = readDeviceLastActivity();
        const latestActivity = Math.max(lastActivityRef.current, stored);
        if (latestActivity > 0 && now - latestActivity >= IDLE_TIMEOUT_MS) {
          loggingOutRef.current = true;
          clearDeviceLastActivity();
          try {
            await stopPendingTouch();
            await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
          } catch { /* ignore */ } finally {
            loggingOutRef.current = false;
          }
          broadcastAuthEvent('logout');
          leaveToLogin('Signed out after 10 minutes of inactivity. Please sign in again.');
          return;
        }
        const activeAt = latestActivity > 0 ? latestActivity : now;
        lastActivityRef.current = activeAt;
        if (!stored) writeDeviceLastActivity(activeAt);
        if (!lastTouchRef.current) lastTouchRef.current = activeAt;
        try {
          if (window.location.pathname === '/login') {
            window.history.replaceState({}, '', '/dashboard');
          }
        } catch { /* ignore */ }
        const nextUser = resolveAuthUser(data);
        setAuth((prev) => {
          if (
            prev.status === 'authenticated' &&
            prev.email === nextUser.email &&
            prev.name === nextUser.name &&
            prev.isAdmin === nextUser.isAdmin &&
            prev.role === nextUser.role &&
            prev.primaryAdminEmail === nextUser.primaryAdminEmail &&
            prev.error === '' &&
            JSON.stringify(prev.permissions) === JSON.stringify(nextUser.permissions)
          ) {
            return prev;
          }
          return { status: 'authenticated', ...nextUser, error: '' };
        });
      } else if (authStatusRef.current === 'authenticated') {
        const latestActivity = Math.max(lastActivityRef.current, readDeviceLastActivity());
        if (latestActivity > 0 && Date.now() - latestActivity >= IDLE_TIMEOUT_MS) {
          leaveToLogin('Signed out after 10 minutes of inactivity. Please sign in again.');
        } else {
          leaveToLogin('Your session has ended. Please sign in again.');
        }
      } else {
        setAuth({ status: 'unauthenticated', email: '', name: '', isAdmin: false, role: 'user', permissions: null, primaryAdminEmail: '', error: '' });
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
  }, [leaveToLogin, stopPendingTouch]);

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
      if (e.key === ACTIVITY_STORAGE_KEY && e.newValue) {
        const ts = Number(e.newValue);
        if (Number.isFinite(ts) && ts > lastActivityRef.current) lastActivityRef.current = ts;
        return;
      }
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

  useEffect(() => {
    if (auth.status !== 'authenticated') return undefined;
    const nowInit = Date.now();
    const initial = Math.max(lastActivityRef.current, readDeviceLastActivity()) || nowInit;
    lastActivityRef.current = initial;
    if (!readDeviceLastActivity()) writeDeviceLastActivity(initial);
    if (!lastTouchRef.current) lastTouchRef.current = initial;

    const getLatestActivity = () => Math.max(lastActivityRef.current, readDeviceLastActivity());

    const checkIdle = () => {
      const now = Date.now();
      const latest = getLatestActivity();
      if (latest > 0 && now - latest >= IDLE_TIMEOUT_MS) {
        performIdleLogout();
        return;
      }
      if (latest > lastTouchRef.current && now - lastTouchRef.current >= TOUCH_THROTTLE_MS) {
        touchSession(now);
      }
    };

    const onActivity = () => {
      const now = Date.now();
      const latest = getLatestActivity();
      if (latest > 0 && now - latest >= IDLE_TIMEOUT_MS) {
        performIdleLogout();
        return;
      }
      if (now - lastActivityRef.current >= 1000) {
        lastActivityRef.current = now;
        writeDeviceLastActivity(now);
      }
      if (now - lastTouchRef.current >= TOUCH_THROTTLE_MS) {
        touchSession(now);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') checkIdle();
    };

    const events = ['pointerdown', 'keydown', 'mousedown', 'touchstart', 'input', 'change', 'scroll'];
    for (const ev of events) window.addEventListener(ev, onActivity, { passive: true, capture: true });
    window.addEventListener('focus', checkIdle);
    document.addEventListener('visibilitychange', onVisibility);
    const idleTimer = setInterval(checkIdle, IDLE_CHECK_MS);

    return () => {
      for (const ev of events) window.removeEventListener(ev, onActivity, { capture: true });
      window.removeEventListener('focus', checkIdle);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(idleTimer);
    };
  }, [auth.status, performIdleLogout, touchSession]);

  const handleLoginSuccess = (userOrEmail) => {
    const resolved = typeof userOrEmail === 'string'
      ? resolveAuthUser({ email: userOrEmail })
      : resolveAuthUser(userOrEmail);
    const now = Date.now();
    loggingOutRef.current = false;
    lastActivityRef.current = now;
    lastTouchRef.current = now;
    writeDeviceLastActivity(now);
    try {
      sessionStorage.setItem('gst_currentView', 'dashboard');
      window.history.replaceState({}, '', '/dashboard');
    } catch { /* ignore */ }
    setLogoutState({ busy: false, error: '' });
    setAuth({ status: 'authenticated', ...resolved, error: '' });
    broadcastAuthEvent('login', resolved.email);
  };

  const performLogout = async ({ skipGuards = false } = {}) => {
    if (logoutState.busy || loggingOutRef.current) return;
    if (!skipGuards) {
      const allowed = await runBeforeLogoutGuards();
      if (!allowed) return;
    }
    loggingOutRef.current = true;
    setLogoutState({ busy: true, error: '' });
    try {
      await stopPendingTouch();
      const res = await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.authenticated !== false) {
        loggingOutRef.current = false;
        setLogoutState({
          busy: false,
          error: data?.error || `Sign out failed (HTTP ${res.status || 'error'}). Your session may still be active.`,
        });
        return;
      }
      broadcastAuthEvent('logout');
      leaveToLogin();
    } catch {
      loggingOutRef.current = false;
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
        ? children({
            userEmail: auth.email,
            authUser: {
              email: auth.email,
              name: auth.name || '',
              isAdmin: Boolean(auth.isAdmin),
              role: auth.role || (auth.isAdmin ? 'admin' : 'user'),
              permissions: auth.permissions ?? null,
              primaryAdminEmail: auth.primaryAdminEmail || '',
            },
            onLogout: () => performLogout(),
          })
        : children}
    </>
  );
}
