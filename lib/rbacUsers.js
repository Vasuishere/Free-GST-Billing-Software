/* global process, Buffer */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  normalizeEmail,
  normalizePermissions,
} from '../src/utils/rbac.js';

const DEFAULT_COMPANY_ID = '00000000-0000-0000-0000-000000000001';
const CACHE_TTL_MS = 10_000;

let cachedCompanyId = null;
const storeCache = new Map();

function stripQuotes(s) {
  const t = String(s || '').trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function readLocalDotEnv(envFilePath) {
  try {
    const file = envFilePath || path.resolve(process.cwd(), '.env');
    if (!fs.existsSync(file)) return {};
    const out = {};
    for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const k = line.slice(0, eq).trim();
      let v = line.slice(eq + 1).trim();
      v = stripQuotes(v);
      if (k) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function resolveEnvSources(opts = {}) {
  const fileEnv = opts?.env || process.env.VERCEL ? {} : readLocalDotEnv(opts?.envFilePath);
  const src = opts?.env || process.env;
  const pick = (...keys) => {
    for (const k of keys) {
      const v = fileEnv[k] ?? src[k];
      if (v && String(v).trim()) return stripQuotes(v);
    }
    return '';
  };
  return pick;
}

export function resolvePrimaryAdminEmail(opts = {}) {
  if (opts?.primaryAdminEmail) return normalizeEmail(opts.primaryAdminEmail);
  const pick = resolveEnvSources(opts);
  const explicit = normalizeEmail(pick('AUTH_PRIMARY_ADMIN'));
  if (explicit) return explicit;
  const rawEmails = pick('email', 'AUTH_EMAILS', 'AUTH_EMAIL');
  const firstEmail = String(rawEmails || '').split(',').map((p) => normalizeEmail(stripQuotes(p))).find(Boolean) || '';
  return firstEmail;
}

function resolveSupabaseConfig(opts = {}) {
  if (opts?.disableSupabase) return null;
  const pick = resolveEnvSources(opts);
  const url = pick('SUPABASE_URL', 'VITE_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL').replace(/\/+$/, '');
  const key = pick('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY');
  if (!url) return null;
  if (!key) {
    if (process.env.VERCEL) {
      throw new Error('SUPABASE_SERVICE_ROLE_KEY is required on Vercel to manage user access securely.');
    }
    return null;
  }
  if (key.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must be a Supabase secret key (sb_secret_... or legacy service_role key), not a publishable key.');
  }
  const publicKey = pick(
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  );
  return { url, key, publicKey };
}

function defaultLocalFilePath() {
  const base = process.env.APPDATA || process.env.HOME || os.tmpdir();
  return path.join(base, 'free-gst-billing-software', 'rbac-users.json');
}

function resolveStoreTarget(opts = {}) {
  if (opts?.rbacFilePath) {
    return { mode: 'file', filePath: opts.rbacFilePath, cacheKey: `file:${opts.rbacFilePath}` };
  }
  const supa = resolveSupabaseConfig(opts);
  if (supa) {
    return { mode: 'supabase', supa, cacheKey: `supa:${supa.url}` };
  }
  const filePath = defaultLocalFilePath();
  return { mode: 'file', filePath, cacheKey: `file:${filePath}` };
}

function supabaseHeaders(supa, extra = {}, keyOverride = '') {
  const key = keyOverride || supa.key;
  const headers = {
    apikey: key,
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'free-gst-billing-server/1.0',
    ...extra,
  };
  if (!key.startsWith('sb_secret_') && !key.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

async function readSupabaseError(res) {
  const raw = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    const parts = [parsed?.code, parsed?.message, parsed?.error, parsed?.hint].filter(Boolean);
    return parts.join(': ') || raw;
  } catch {
    return raw;
  }
}

async function resolveCompanyId(supa) {
  if (cachedCompanyId && cachedCompanyId.url === supa.url) return cachedCompanyId.id;
  const endpoint = `${supa.url}/rest/v1/companies?select=id&order=created_at.asc&limit=1`;
  let res = await fetch(endpoint, { headers: supabaseHeaders(supa) });
  if (!res.ok && res.status === 403 && supa.publicKey) {
    res = await fetch(endpoint, { headers: supabaseHeaders(supa, {}, supa.publicKey) });
  }
  if (!res.ok) {
    const detail = await readSupabaseError(res);
    throw new Error(`Could not resolve company for user access (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  const rows = await res.json().catch(() => []);
  const id = (Array.isArray(rows) && rows[0]?.id) || DEFAULT_COMPANY_ID;
  cachedCompanyId = { url: supa.url, id };
  return id;
}

export function hashPassword(password) {
  const raw = String(password ?? '');
  if (!raw) throw new Error('Password is required');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(raw, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordHash(password, storedHash) {
  const raw = String(password ?? '');
  const parts = String(storedHash || '').split('$');
  if (!raw || parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(raw, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function sanitizeRbacUser(user) {
  if (!user) return null;
  return {
    id: String(user.id || normalizeEmail(user.email)),
    email: normalizeEmail(user.email),
    name: String(user.name || '').trim(),
    permissions: normalizePermissions(user.permissions),
    createdAt: user.createdAt || '',
    updatedAt: user.updatedAt || '',
  };
}

function normalizeUserRecord(rec) {
  const email = normalizeEmail(rec?.email);
  if (!email) return null;
  return {
    id: String(rec?.id || email),
    email,
    name: String(rec?.name || '').trim(),
    permissions: normalizePermissions(rec?.permissions),
    passwordHash: String(rec?.passwordHash || ''),
    createdAt: String(rec?.createdAt || ''),
    updatedAt: String(rec?.updatedAt || ''),
  };
}

function readUsersFromFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.users) ? parsed.users : []);
    return list.map(normalizeUserRecord).filter(Boolean);
  } catch {
    return [];
  }
}

function writeUsersToFile(filePath, users) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ users }, null, 2), 'utf8');
}

export async function loadRbacUsers(opts = {}, { force = false } = {}) {
  const target = resolveStoreTarget(opts);
  const now = Date.now();
  const cached = storeCache.get(target.cacheKey);
  if (!force && cached && cached.expiresAt > now) {
    return cached.users;
  }

  let users;
  if (target.mode === 'file') {
    users = readUsersFromFile(target.filePath);
  } else {
    const companyId = await resolveCompanyId(target.supa);
    const url = `${target.supa.url}/rest/v1/rbac_users?select=id,email,name,permissions,password_hash,created_at,updated_at&company_id=eq.${encodeURIComponent(companyId)}&order=created_at.asc`;
    const res = await fetch(url, { headers: supabaseHeaders(target.supa) });
    if (!res.ok) {
      const detail = await readSupabaseError(res);
      if (res.status === 404 || detail.includes('PGRST205')) {
        throw new Error('Supabase table public.rbac_users was not found. Run the updated supabase/schema.sql in Supabase SQL Editor.');
      }
      throw new Error(`Could not load user access list (${res.status})${detail ? `: ${detail}` : ''}`);
    }
    const rows = await res.json().catch(() => []);
    users = (Array.isArray(rows) ? rows : [])
      .map((r) => normalizeUserRecord({
        id: r.id,
        email: r.email,
        name: r.name,
        permissions: r.permissions,
        passwordHash: r.password_hash,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }))
      .filter(Boolean);
  }

  storeCache.set(target.cacheKey, { users, expiresAt: now + CACHE_TTL_MS });
  return users;
}

export async function findRbacUserByEmail(email, opts = {}, loadOpts = {}) {
  const clean = normalizeEmail(email);
  if (!clean) return null;
  const users = await loadRbacUsers(opts, loadOpts);
  return users.find((u) => u.email === clean) || null;
}

export async function saveRbacUser(input, opts = {}) {
  const email = normalizeEmail(input?.email);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Please enter a valid email address.');
  }
  const primaryAdminEmail = resolvePrimaryAdminEmail(opts);
  if (primaryAdminEmail && email === primaryAdminEmail) {
    throw new Error(`${primaryAdminEmail} is the main administrator account and always has full access.`);
  }

  const target = resolveStoreTarget(opts);
  const existingList = await loadRbacUsers(opts, { force: true });
  const inputId = String(input?.id || '').trim();
  const existing = inputId
    ? existingList.find((u) => u.id === inputId)
    : existingList.find((u) => u.email === email);
  if (inputId && !existing) {
    throw new Error('User record not found.');
  }
  const emailConflict = existingList.find((u) => u.email === email && u.id !== existing?.id);
  if (emailConflict) {
    throw new Error('Another user already uses this email address.');
  }

  const password = String(input?.password ?? '');
  if (!existing && password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }
  if (existing && password && password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const nowIso = new Date().toISOString();
  const nextUser = {
    id: existing?.id || crypto.randomUUID(),
    email,
    name: String(input?.name ?? existing?.name ?? '').trim().slice(0, 80),
    permissions: normalizePermissions(input?.permissions),
    passwordHash: password ? hashPassword(password) : existing.passwordHash,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (target.mode === 'file') {
    const nextList = existing
      ? existingList.map((u) => (u.id === existing.id ? nextUser : u))
      : [...existingList, nextUser];
    writeUsersToFile(target.filePath, nextList);
  } else {
    const companyId = await resolveCompanyId(target.supa);
    const res = await fetch(
      `${target.supa.url}/rest/v1/rbac_users?on_conflict=company_id,id`,
      {
        method: 'POST',
        headers: supabaseHeaders(target.supa, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify([{
          company_id: companyId,
          id: nextUser.id,
          email: nextUser.email,
          name: nextUser.name,
          permissions: nextUser.permissions,
          password_hash: nextUser.passwordHash,
        }]),
      },
    );
    if (!res.ok) {
      const detail = await readSupabaseError(res);
      if (res.status === 404 || detail.includes('PGRST205')) {
        throw new Error('Supabase table public.rbac_users was not found. Run the updated supabase/schema.sql in Supabase SQL Editor.');
      }
      throw new Error(`Failed to save user (${res.status})${detail ? `: ${detail}` : ''}`);
    }
  }

  storeCache.delete(target.cacheKey);
  const updatedList = await loadRbacUsers(opts, { force: true });
  return { user: sanitizeRbacUser(nextUser), users: updatedList.map(sanitizeRbacUser) };
}

export async function deleteRbacUser(idOrEmail, opts = {}) {
  const key = normalizeEmail(idOrEmail);
  if (!key) throw new Error('User identifier is required.');
  const target = resolveStoreTarget(opts);
  const existingList = await loadRbacUsers(opts, { force: true });
  const found = existingList.find((u) => u.id === String(idOrEmail) || u.email === key);
  if (!found) {
    return { users: existingList.map(sanitizeRbacUser) };
  }

  if (target.mode === 'file') {
    const nextList = existingList.filter((u) => u.id !== found.id);
    writeUsersToFile(target.filePath, nextList);
  } else {
    const companyId = await resolveCompanyId(target.supa);
    const res = await fetch(
      `${target.supa.url}/rest/v1/rbac_users?company_id=eq.${encodeURIComponent(companyId)}&id=eq.${encodeURIComponent(found.id)}`,
      {
        method: 'DELETE',
        headers: supabaseHeaders(target.supa),
      },
    );
    if (!res.ok) {
      const detail = await readSupabaseError(res);
      throw new Error(`Failed to delete user (${res.status})${detail ? `: ${detail}` : ''}`);
    }
  }

  storeCache.delete(target.cacheKey);
  const updatedList = await loadRbacUsers(opts, { force: true });
  return { users: updatedList.map(sanitizeRbacUser) };
}

export function clearRbacCache() {
  storeCache.clear();
  cachedCompanyId = null;
}
