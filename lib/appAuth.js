/* global process, Buffer */
// Server-only email + password authentication helper for Vercel API routes,
// Express (server.js), and Vite dev middleware.
// NEVER import this module in browser/client-side code.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { APP_SECTIONS } from '../src/utils/rbac.js';
import {
  deleteRbacUser,
  findRbacUserByEmail,
  loadRbacUsers,
  sanitizeRbacUser,
  saveRbacUser,
  verifyPasswordHash,
} from './rbacUsers.js';

export const SESSION_COOKIE = 'fgsb_auth_session';
export const SESSION_TTL_MS = 10 * 60 * 1000;
const ALL_SECTION_IDS = APP_SECTIONS.map((s) => s.id);
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
const loginFailures = new Map();

function stripQuotes(val) {
  const s = String(val ?? '').trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1);
  }
  return s;
}

export function parseDotEnv(content) {
  const out = {};
  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = stripQuotes(line.slice(eq + 1));
    out[key] = val;
  }
  return out;
}

export function parseAllowedEmails(raw) {
  const seen = new Set();
  const list = [];
  for (const part of String(raw || '').split(',')) {
    const email = stripQuotes(part).trim().toLowerCase();
    if (email && !seen.has(email)) {
      seen.add(email);
      list.push(email);
    }
  }
  return list;
}

function readLocalDotEnv(envFilePath) {
  try {
    const file = envFilePath || path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(file)) return {};
    return parseDotEnv(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function readAuthConfig({ env = null, envFilePath = null } = {}) {
  // On Vercel/serverless there is no .env file on disk; read process.env directly.
  // Locally, read .env fresh so adding comma-separated emails works without a restart.
  const fileEnv = env || process.env.VERCEL ? {} : readLocalDotEnv(envFilePath);
  const src = env || process.env;
  const rawEmail = fileEnv.email ?? fileEnv.AUTH_EMAILS ?? fileEnv.AUTH_EMAIL
    ?? src.email ?? src.AUTH_EMAILS ?? src.AUTH_EMAIL ?? '';
  const rawPassword = fileEnv.password ?? fileEnv.AUTH_PASSWORD
    ?? src.password ?? src.AUTH_PASSWORD ?? '';
  const emails = parseAllowedEmails(rawEmail);
  const password = stripQuotes(rawPassword);
  const configured = emails.length > 0 && password.length > 0;
  const rawPrimaryAdmin = fileEnv.AUTH_PRIMARY_ADMIN ?? src.AUTH_PRIMARY_ADMIN ?? '';
  const explicitPrimary = stripQuotes(rawPrimaryAdmin).trim().toLowerCase();
  const primaryAdminEmail = explicitPrimary || emails[0] || '';
  const explicitSecret = fileEnv.AUTH_SESSION_SECRET ?? src.AUTH_SESSION_SECRET ?? '';
  const secretSeed = explicitSecret || `${password}\n${emails.join(',')}\n${src.GSTINAPI_KEY || ''}\n${src.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || ''}`;
  const secret = configured
    ? crypto.createHmac('sha256', 'fgsb-app-auth-secret-v1').update(secretSeed).digest()
    : null;
  return { emails, password, configured, secret, primaryAdminEmail };
}

function sha256Equal(a, b) {
  const da = crypto.createHash('sha256').update(String(a)).digest();
  const db = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(da, db);
}

export function verifyCredentials(submittedEmail, submittedPassword, config) {
  if (!config?.configured) return { ok: false, reason: 'unconfigured' };
  const normalizedEmail = String(submittedEmail || '').trim().toLowerCase();
  const passwordStr = String(submittedPassword ?? '');
  if (!normalizedEmail || !passwordStr) return { ok: false, reason: 'invalid' };

  let emailMatched = false;
  for (const allowed of config.emails) {
    if (sha256Equal(normalizedEmail, allowed)) emailMatched = true;
  }
  const passwordMatched = sha256Equal(passwordStr, config.password);
  return emailMatched && passwordMatched
    ? { ok: true, email: normalizedEmail }
    : { ok: false, reason: 'invalid' };
}

export function isAdminEmail(email, config) {
  const clean = String(email || '').trim().toLowerCase();
  const primary = String(config?.primaryAdminEmail || config?.emails?.[0] || '').trim().toLowerCase();
  return Boolean(clean && primary && clean === primary);
}

function toBase64Url(bufOrStr) {
  return Buffer.from(bufOrStr).toString('base64url');
}

export function signSessionToken(email, config, now = Date.now(), ttlMs = SESSION_TTL_MS, meta = {}) {
  if (!config?.secret) throw new Error('Auth secret unavailable');
  const exp = now + ttlMs;
  const payload = toBase64Url(JSON.stringify({
    email: String(email).toLowerCase(),
    exp,
    ...(meta?.role ? { role: meta.role } : {}),
    ...(meta?.ver ? { ver: meta.ver } : {}),
  }));
  const sig = crypto.createHmac('sha256', config.secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token, config, now = Date.now()) {
  if (!token || !config?.configured || !config?.secret) return null;
  const parts = String(token).split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  const expectedSig = crypto.createHmac('sha256', config.secret).update(payloadB64).digest('base64url');
  if (!sha256Equal(sigB64, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const email = String(parsed?.email || '').trim().toLowerCase();
    const exp = Number(parsed?.exp);
    const role = parsed?.role === 'user' ? 'user' : (parsed?.role === 'env' ? 'env' : 'admin');
    if (!email || !Number.isFinite(exp) || now >= exp) return null;
    if (role !== 'user' && !config.emails.includes(email)) return null;
    return { email, exp, role, ver: String(parsed?.ver || '') };
  } catch {
    return null;
  }
}

export function readCookieValue(cookieHeader, name) {
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const raw = part.slice(idx + 1).trim();
      try { return decodeURIComponent(raw); } catch { return raw; }
    }
  }
  return '';
}

export function readAuthSession(req, opts = {}) {
  const config = readAuthConfig(opts);
  if (!config.configured) return { authenticated: false, configured: false };
  const token = readCookieValue(req?.headers?.cookie, SESSION_COOKIE);
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const verified = verifySessionToken(token, config, now);
  if (!verified) return { authenticated: false, configured: true };
  const admin = verified.role !== 'user' && isAdminEmail(verified.email, config);
  return {
    authenticated: true,
    configured: true,
    email: verified.email,
    isAdmin: admin,
    role: admin ? 'admin' : verified.role,
    primaryAdminEmail: config.primaryAdminEmail || '',
    expiresAt: verified.exp,
  };
}

export async function resolveAuthSessionAsync(req, opts = {}) {
  const config = readAuthConfig(opts);
  if (!config.configured) return { authenticated: false, configured: false };
  const token = readCookieValue(req?.headers?.cookie, SESSION_COOKIE);
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const verified = verifySessionToken(token, config, now);
  if (!verified) return { authenticated: false, configured: true };
  if (verified.role !== 'user' && config.emails.includes(verified.email)) {
    const admin = isAdminEmail(verified.email, config);
    return {
      authenticated: true,
      configured: true,
      email: verified.email,
      name: '',
      isAdmin: admin,
      role: admin ? 'admin' : 'env',
      permissions: admin ? null : ALL_SECTION_IDS,
      primaryAdminEmail: config.primaryAdminEmail || '',
      expiresAt: verified.exp,
    };
  }
  const rbacUser = await findRbacUserByEmail(verified.email, opts, { force: true });
  if (!rbacUser) {
    return { authenticated: false, configured: true, invalidated: true };
  }
  const ver = rbacUser.passwordHash.slice(0, 24);
  if (verified.ver && verified.ver !== ver) {
    return { authenticated: false, configured: true, invalidated: true };
  }
  return {
    authenticated: true,
    configured: true,
    email: rbacUser.email,
    name: rbacUser.name || '',
    isAdmin: false,
    role: 'user',
    permissions: rbacUser.permissions,
    primaryAdminEmail: config.primaryAdminEmail || '',
    ver,
    expiresAt: verified.exp,
  };
}

export async function requireAuthSession(req, res, opts = {}) {
  const session = readAuthSession(req, opts);
  if (!session.configured) return true;
  if (!session.authenticated) {
    sendJson(res, 401, { success: false, authenticated: false, error: 'Authentication required.' });
    return false;
  }
  if (session.role === 'user') {
    let liveSession;
    try {
      liveSession = await resolveAuthSessionAsync(req, opts);
    } catch (err) {
      sendJson(res, 503, { success: false, error: err?.message || 'Could not verify session.' });
      return false;
    }
    if (!liveSession?.authenticated) {
      const headers = liveSession?.invalidated ? { 'Set-Cookie': buildCookieHeader(req, '', 0) } : {};
      sendJson(res, 401, { success: false, authenticated: false, error: 'Authentication required.' }, headers);
      return false;
    }
  }
  return true;
}

function isHttpsRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || !!req?.socket?.encrypted;
}

function buildCookieHeader(req, value, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function getClientIp(req) {
  // Express and Vite dev do not strip or overwrite client-supplied X-Forwarded-For,
  // so only read Vercel's edge-overwritten headers when running on Vercel.
  if (process.env.VERCEL) {
    const vercelFwd = req?.headers?.['x-vercel-forwarded-for'];
    const realIp = req?.headers?.['x-real-ip'];
    const firstVercel = Array.isArray(vercelFwd) ? vercelFwd[0] : String(vercelFwd || '').split(',')[0];
    const candidate = String(firstVercel || realIp || '').trim();
    if (candidate) return candidate;
  }
  return String(req?.socket?.remoteAddress || req?.ip || 'unknown').trim();
}

function checkLoginLimit(ip, now = Date.now()) {
  if (loginFailures.size > 1000) {
    for (const [k, v] of loginFailures) {
      if (now >= v.resetAt) loginFailures.delete(k);
    }
  }
  const entry = loginFailures.get(ip);
  if (!entry || now >= entry.resetAt) return { blocked: false, retryAfterSec: 0 };
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    return { blocked: true, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { blocked: false, retryAfterSec: 0 };
}

function recordLoginFailure(ip, now = Date.now()) {
  const cur = loginFailures.get(ip);
  if (!cur || now >= cur.resetAt) {
    loginFailures.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    cur.count += 1;
  }
}

async function readJsonBody(req) {
  if (req?.body && typeof req.body === 'object') return req.body;
  if (typeof req?.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 64 * 1024) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function sendJson(res, status, body, headers = {}) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  }
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    return res.status(status).json(body);
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
  return undefined;
}

export async function handleAuthRequest(req, res, action, opts = {}) {
  const method = String(req?.method || 'GET').toUpperCase();
  const act = String(action || '').trim().toLowerCase();

  if (act === 'session') {
    if (method !== 'GET') {
      return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET' });
    }
    try {
      const session = await resolveAuthSessionAsync(req, opts);
      if (session.invalidated) {
        const { invalidated: _inv, ...payload } = session;
        return sendJson(res, 200, payload, { 'Set-Cookie': buildCookieHeader(req, '', 0) });
      }
      const { ver: _ver, ...payload } = session;
      return sendJson(res, 200, payload);
    } catch (err) {
      return sendJson(res, 503, { error: err?.message || 'Could not verify session.' });
    }
  }

  if (act === 'touch') {
    if (method !== 'POST') {
      return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
    }
    const config = readAuthConfig(opts);
    if (!config.configured) {
      return sendJson(res, 200, { authenticated: false, configured: false });
    }
    const now = typeof opts.now === 'number' ? opts.now : Date.now();
    const ttlMs = typeof opts.sessionTtlMs === 'number' && opts.sessionTtlMs > 0 ? opts.sessionTtlMs : SESSION_TTL_MS;
    let session;
    try {
      session = await resolveAuthSessionAsync(req, opts);
    } catch (err) {
      return sendJson(res, 503, { error: err?.message || 'Could not extend session.' });
    }
    if (!session?.authenticated) {
      return sendJson(res, 401, {
        authenticated: false,
        configured: true,
        error: 'Session expired due to inactivity. Please sign in again.',
      }, {
        'Set-Cookie': buildCookieHeader(req, '', 0),
      });
    }
    const nextToken = signSessionToken(session.email, config, now, ttlMs, {
      role: session.role,
      ver: session.ver,
    });
    return sendJson(res, 200, {
      authenticated: true,
      configured: true,
      email: session.email,
      name: session.name || '',
      isAdmin: session.isAdmin,
      role: session.role,
      permissions: session.permissions,
      primaryAdminEmail: session.primaryAdminEmail || '',
      expiresAt: now + ttlMs,
    }, {
      'Set-Cookie': buildCookieHeader(req, nextToken, Math.floor(ttlMs / 1000)),
    });
  }

  if (act === 'logout') {
    if (method !== 'POST') {
      return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
    }
    return sendJson(res, 200, { authenticated: false }, {
      'Set-Cookie': buildCookieHeader(req, '', 0),
    });
  }

  if (act === 'login') {
    if (method !== 'POST') {
      return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
    }
    const ip = getClientIp(req);
    const limit = checkLoginLimit(ip);
    if (limit.blocked) {
      return sendJson(res, 429, {
        authenticated: false,
        error: `Too many failed login attempts. Please wait ${limit.retryAfterSec} seconds and try again.`,
      }, { 'Retry-After': String(limit.retryAfterSec) });
    }
    const config = readAuthConfig(opts);
    if (!config.configured) {
      return sendJson(res, 503, {
        authenticated: false,
        error: 'Login credentials are not configured on the server (.env email and password).',
      });
    }
    let body = {};
    try {
      body = await readJsonBody(req);
    } catch {
      return sendJson(res, 400, { authenticated: false, error: 'Invalid request payload.' });
    }

    const now = typeof opts.now === 'number' ? opts.now : Date.now();
    const ttlMs = typeof opts.sessionTtlMs === 'number' && opts.sessionTtlMs > 0 ? opts.sessionTtlMs : SESSION_TTL_MS;

    const primaryCheck = verifyCredentials(body?.email, body?.password, config);
    if (primaryCheck.ok) {
      loginFailures.delete(ip);
      const admin = isAdminEmail(primaryCheck.email, config);
      const role = admin ? 'admin' : 'env';
      const token = signSessionToken(primaryCheck.email, config, now, ttlMs, { role });
      return sendJson(res, 200, {
        authenticated: true,
        email: primaryCheck.email,
        name: '',
        isAdmin: admin,
        role,
        permissions: admin ? null : ALL_SECTION_IDS,
        primaryAdminEmail: config.primaryAdminEmail || '',
        expiresAt: now + ttlMs,
      }, {
        'Set-Cookie': buildCookieHeader(req, token, Math.floor(ttlMs / 1000)),
      });
    }

    const submittedEmail = String(body?.email || '').trim().toLowerCase();
    const submittedPassword = String(body?.password ?? '');
    let rbacUser = null;
    if (submittedEmail && submittedEmail !== config.primaryAdminEmail) {
      try {
        rbacUser = await findRbacUserByEmail(submittedEmail, opts, { force: true });
      } catch (err) {
        return sendJson(res, 503, { authenticated: false, error: err?.message || 'Unable to verify user access.' });
      }
    }
    if (rbacUser && verifyPasswordHash(submittedPassword, rbacUser.passwordHash)) {
      loginFailures.delete(ip);
      const ver = rbacUser.passwordHash.slice(0, 24);
      const token = signSessionToken(rbacUser.email, config, now, ttlMs, { role: 'user', ver });
      return sendJson(res, 200, {
        authenticated: true,
        email: rbacUser.email,
        name: rbacUser.name || '',
        isAdmin: false,
        role: 'user',
        permissions: rbacUser.permissions,
        primaryAdminEmail: config.primaryAdminEmail || '',
        expiresAt: now + ttlMs,
      }, {
        'Set-Cookie': buildCookieHeader(req, token, Math.floor(ttlMs / 1000)),
      });
    }

    recordLoginFailure(ip);
    return sendJson(res, 401, { authenticated: false, error: 'Invalid email or password.' });
  }

  if (act === 'users') {
    let session;
    try {
      session = await resolveAuthSessionAsync(req, opts);
    } catch (err) {
      return sendJson(res, 503, { success: false, error: err?.message || 'Authentication check failed.' });
    }
    if (!session.configured) {
      return sendJson(res, 503, { success: false, error: 'Authentication is not configured.' });
    }
    if (!session.authenticated) {
      return sendJson(res, 401, { success: false, authenticated: false, error: 'Authentication required.' });
    }
    if (!session.isAdmin) {
      return sendJson(res, 403, { success: false, error: 'Only the primary administrator account can manage users.' });
    }
    if (method === 'GET') {
      try {
        const users = await loadRbacUsers(opts, { force: true });
        return sendJson(res, 200, { success: true, users: users.map(sanitizeRbacUser) });
      } catch (err) {
        return sendJson(res, 500, { success: false, error: err?.message || 'Could not load users.' });
      }
    }
    if (method === 'POST') {
      let body = {};
      try { body = await readJsonBody(req); } catch { return sendJson(res, 400, { success: false, error: 'Invalid request payload.' }); }
      try {
        const result = await saveRbacUser(body, {
          ...opts,
          primaryAdminEmail: session.primaryAdminEmail || '',
        });
        return sendJson(res, 200, { success: true, ...result });
      } catch (err) {
        return sendJson(res, 400, { success: false, error: err?.message || 'Could not save user.' });
      }
    }
    if (method === 'DELETE') {
      let body = {};
      try { body = await readJsonBody(req); } catch { body = {}; }
      const urlQuery = (() => {
        try { return new URL(req?.url || '', 'http://localhost').searchParams; } catch { return new URLSearchParams(); }
      })();
      const idOrEmail = body?.id || body?.email || req?.query?.id || req?.query?.email || urlQuery.get('id') || urlQuery.get('email') || '';
      try {
        const result = await deleteRbacUser(idOrEmail, opts);
        return sendJson(res, 200, { success: true, ...result });
      } catch (err) {
        return sendJson(res, 400, { success: false, error: err?.message || 'Could not delete user.' });
      }
    }
    return sendJson(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, POST, DELETE' });
  }

  return sendJson(res, 404, { error: 'Unknown auth action' });
}
