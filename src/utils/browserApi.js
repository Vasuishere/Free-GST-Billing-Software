// Browser-only localStorage fallback for static deployments (e.g. Vercel)
// where the local Express server (server.js) is not running.
import { isMaterialId, materialIdNumber, MATERIAL_ID_MAX, MATERIAL_ID_MIN } from './materialId.js';

const PREFIX = 'fgsb_browser_v1:';
let browserMode = false;

export function isLocalhostOrigin() {
  if (typeof window === 'undefined') return true;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

export function isBrowserMode() {
  return browserMode;
}

export function enableBrowserMode() {
  browserMode = true;
}

function readKey(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeKey(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

function maskVal(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  return s.length <= 4 ? '•'.repeat(s.length) : '•'.repeat(Math.min(12, s.length - 4)) + s.slice(-4);
}

function sanitiseVendor(v) {
  const b = v?.bankDetails || {};
  const acc = b.accountNumber || '';
  const route = b.routingCode || b.ifsc || '';
  return {
    ...v,
    bankDetails: {
      accountHolderName: b.accountHolderName || '',
      bankName: b.bankName || '',
      branchName: b.branchName || '',
      upiId: b.upiId || '',
      accountNumberMasked: acc ? maskVal(acc) : (b.accountNumberMasked || ''),
      routingCodeMasked: route ? maskVal(route) : (b.routingCodeMasked || ''),
      hasAccountNumber: !!(acc || b.hasAccountNumber),
      hasRoutingCode: !!(route || b.hasRoutingCode),
    },
  };
}

const COLLECTIONS = new Set([
  'bills', 'clients', 'vendors', 'suppliers', 'templates', 'products', 'expenses',
  'recurring', 'receipts', 'profiles', 'purchases', 'productions',
  'purchase-orders', 'cash-book', 'debit-notes', 'bank-statements', 'stock-adjustments', 'inquiries',
]);

export async function browserApiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const [pathname, queryStr] = String(url).replace(/^\/api/, '').split('?');
  const params = new URLSearchParams(queryStr || '');
  const body = options.body ? JSON.parse(options.body) : null;
  const parts = pathname.split('/').filter(Boolean);

  // /profile
  if (parts[0] === 'profile') {
    if (method === 'POST') {
      writeKey('profile', body || {});
      return { success: true };
    }
    return readKey('profile', { businessName: '', gstin: '', address: '', state: '', country: 'India' });
  }

  // /local-prefs
  if (parts[0] === 'local-prefs') {
    if (method === 'POST') {
      const cur = readKey('local-prefs', {});
      writeKey('local-prefs', { ...cur, ...(body || {}) });
      return { success: true };
    }
    return readKey('local-prefs', {});
  }

  // /lock/status
  if (parts[0] === 'lock' && parts[1] === 'status') {
    return { enabled: false, unlocked: true };
  }

  // /check-update, /version
  if (parts[0] === 'check-update') return { current: '1.10.86', latest: '1.10.86', updateAvailable: false };
  if (parts[0] === 'version') return { current: '1.10.86' };

  // /meta/:key(/increment)
  if (parts[0] === 'meta') {
    const meta = readKey('meta', {});
    if (parts.length === 1) {
      if (method === 'POST') {
        const next = { ...meta, ...(body || {}) };
        writeKey('meta', next);
        return { success: true };
      }
      return meta;
    }
    const key = decodeURIComponent(parts[1]);
    if (parts[2] === 'increment') {
      const nextVal = (Number(meta[key]) || 0) + 1;
      meta[key] = nextVal;
      writeKey('meta', meta);
      return { value: nextVal };
    }
    if (method === 'POST') {
      meta[key] = body?.value ?? body;
      writeKey('meta', meta);
      return { success: true };
    }
    return { value: meta[key] ?? 0 };
  }

  // /vendors/:id/bank-details
  if (parts[0] === 'vendors' && parts[1] && parts[2] === 'bank-details') {
    const list = readKey('col:vendors', []);
    const found = list.find((v) => v.id === decodeURIComponent(parts[1]));
    if (!found) throw new Error('Vendor not found');
    const b = found.bankDetails || {};
    return {
      accountHolderName: b.accountHolderName || '',
      bankName: b.bankName || '',
      accountNumber: b.accountNumber || '',
      routingCode: b.routingCode || '',
    };
  }

  // /products/price-update
  if (parts[0] === 'products' && parts[1] === 'price-update' && method === 'POST') {
    const list = readKey('col:products', []);
    const byId = new Map(list.map((p) => [p.id, p]));
    for (const ch of body?.changes || []) {
      if (ch.id && byId.has(ch.id)) byId.set(ch.id, { ...byId.get(ch.id), ...ch });
    }
    writeKey('col:products', [...byId.values()]);
    return { success: true };
  }
  if (parts[0] === 'products' && parts[2] === 'material-id' && method === 'POST') {
    const list = readKey('col:products', []);
    const index = list.findIndex((product) => product.id === decodeURIComponent(parts[1]));
    if (index < 0) throw new Error('Product no longer exists');
    const product = list[index];
    const materialId = materialIdNumber(product.materialId);
    const duplicate = list.some((other, otherIndex) => otherIndex !== index
      && materialIdNumber(other.materialId) === materialId);
    if (isMaterialId(product.materialId) && !duplicate) return { success: true, id: product.id, materialId: product.materialId };
    const meta = readKey('meta', {});
    const currentMax = list.reduce((max, entry) => Math.max(max, materialIdNumber(entry.materialId)), MATERIAL_ID_MIN - 1);
    const storedCounter = Number(meta.counter_materialId);
    const counter = Math.max(storedCounter > MATERIAL_ID_MAX ? MATERIAL_ID_MIN - 1 : (storedCounter || MATERIAL_ID_MIN - 1), currentMax);
    if (counter >= MATERIAL_ID_MAX) throw new Error('No unused 6-digit Material IDs remain');
    const nextMaterialId = String(counter + 1);
    list[index] = { ...product, materialId: nextMaterialId };
    meta.counter_materialId = counter + 1;
    writeKey('meta', meta);
    writeKey('col:products', list);
    return { success: true, id: product.id, materialId: nextMaterialId };
  }

  // /export & /import
  if (parts[0] === 'export') {
    const out = { profile: readKey('profile', {}), meta: readKey('meta', {}), exportedAt: new Date().toISOString() };
    for (const c of COLLECTIONS) out[c === 'templates' ? 'termsTemplates' : c] = readKey(`col:${c}`, []);
    return out;
  }
  if (parts[0] === 'import' && method === 'POST') {
    if (body?.profile) writeKey('profile', body.profile);
    if (body?.meta) writeKey('meta', body.meta);
    for (const c of COLLECTIONS) {
      const src = c === 'templates' ? body?.termsTemplates : body?.[c];
      if (Array.isArray(src)) writeKey(`col:${c}`, src);
    }
    return { success: true };
  }

  // Generic collection CRUD: /:col(/:id)
  const col = parts[0];
  if (COLLECTIONS.has(col)) {
    const list = readKey(`col:${col}`, []);
    if (method === 'GET') {
      if (col === 'vendors' || col === 'suppliers') return list.map(sanitiseVendor);
      return list;
    }
    if (method === 'POST') {
      const item = { ...(body || {}) };
      if (!item.id) item.id = `${col.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const idx = list.findIndex((x) => x.id === item.id);
      if (col === 'products') {
        const meta = readKey('meta', {});
        const currentMax = list.reduce((max, product) => Math.max(max, materialIdNumber(product.materialId)), MATERIAL_ID_MIN - 1);
        const storedCounter = Number(meta.counter_materialId);
        const counter = Math.max(storedCounter > MATERIAL_ID_MAX ? MATERIAL_ID_MIN - 1 : (storedCounter || MATERIAL_ID_MIN - 1), currentMax);
        if (!isMaterialId(item.materialId)) {
          const previous = idx >= 0 ? list[idx] : null;
          const previousId = previous && materialIdNumber(previous.materialId);
          const previousOwner = previousId && list.find((product) => product.id !== item.id
            && materialIdNumber(product.materialId) === previousId);
          if (previous && isMaterialId(previous.materialId) && !previousOwner) {
            item.materialId = previous.materialId;
          } else {
            if (counter >= MATERIAL_ID_MAX) throw new Error('No unused 6-digit Material IDs remain');
            item.materialId = String(counter + 1);
            meta.counter_materialId = counter + 1;
          }
        } else {
          item.materialId = String(item.materialId).trim();
          const code = materialIdNumber(item.materialId);
          const duplicate = list.find((product) => product.id !== item.id && materialIdNumber(product.materialId) === code);
          if (duplicate) throw new Error(`Material ID ${item.materialId} is already used by another product`);
          if (idx >= 0 && isMaterialId(list[idx].materialId)
            && materialIdNumber(list[idx].materialId) !== code) {
            throw new Error('A product Material ID cannot be changed');
          }
          if (idx < 0 && code <= counter) throw new Error(`Material ID ${item.materialId} has already been used`);
          meta.counter_materialId = Math.max(counter, code);
        }
        writeKey('meta', meta);
      }
      if (col === 'bills' && idx >= 0 && params.get('overwrite') !== '1' && params.get('overwrite') !== 'true') {
        // Allow normal saves
      }
      if (col === 'vendors') {
        const prevBank = idx >= 0 ? (list[idx].bankDetails || {}) : {};
        const inBank = item.bankDetails || {};
        const inRoute = inBank.routingCode || inBank.ifsc || '';
        item.bankDetails = {
          accountHolderName: inBank.accountHolderName || '',
          bankName: inBank.bankName || '',
          branchName: inBank.branchName || '',
          upiId: inBank.upiId || '',
          accountNumber: inBank.accountNumber && !String(inBank.accountNumber).includes('•') ? inBank.accountNumber : (prevBank.accountNumber || ''),
          routingCode: inRoute && !String(inRoute).includes('•') ? inRoute : (prevBank.routingCode || prevBank.ifsc || ''),
        };
      }
      if (col === 'suppliers') {
        const prevBank = idx >= 0 ? (list[idx].bankDetails || {}) : {};
        const inBank = item.bankDetails || {};
        const rawAcc = String(inBank.accountNumber || '').trim();
        const rawRoute = String(inBank.routingCode || inBank.ifsc || '').trim();
        const keepPrevAcc = !rawAcc || rawAcc.includes('•');
        const keepPrevRoute = !rawRoute || rawRoute.includes('•');
        item.bankDetails = {
          accountHolderName: (inBank.accountHolderName || '').trim(),
          bankName: (inBank.bankName || '').trim(),
          branchName: (inBank.branchName || '').trim(),
          upiId: (inBank.upiId || '').trim(),
          accountNumberMasked: rawAcc ? (keepPrevAcc ? (prevBank.accountNumberMasked || rawAcc) : maskVal(rawAcc)) : '',
          routingCodeMasked: rawRoute ? (keepPrevRoute ? (prevBank.routingCodeMasked || rawRoute) : maskVal(rawRoute)) : '',
          hasAccountNumber: !!(rawAcc && (!keepPrevAcc || prevBank.hasAccountNumber)),
          hasRoutingCode: !!(rawRoute && (!keepPrevRoute || prevBank.hasRoutingCode)),
        };
      }
      if (idx >= 0) list[idx] = item;
      else list.unshift(item);
      writeKey(`col:${col}`, list);
      if (col === 'vendors') return { success: true, id: item.id, vendor: sanitiseVendor(item) };
      if (col === 'suppliers') return { success: true, id: item.id, supplier: sanitiseVendor(item) };
      if (col === 'products') return { success: true, id: item.id, materialId: item.materialId };
      return { success: true, id: item.id };
    }
    if (method === 'DELETE' && parts[1]) {
      const id = decodeURIComponent(parts[1]);
      writeKey(`col:${col}`, list.filter((x) => x.id !== id));
      return { success: true };
    }
  }

  return {};
}
