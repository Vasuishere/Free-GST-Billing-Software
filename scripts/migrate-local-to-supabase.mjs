// One-time idempotent migration: copies local ./data/ JSON files into Supabase
// for the active company (oldest row in public.companies).
//
// Run: node scripts/migrate-local-to-supabase.mjs

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return {};
  const raw = fs.readFileSync(envPath, 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const i = trimmed.indexOf('=');
    out[trimmed.slice(0, i).trim()] = trimmed.slice(i + 1).trim();
  }
  return out;
}

function readJsonFile(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err?.code === 'ENOENT') return fallback;
    throw new Error(`Failed reading JSON file ${filePath}: ${err.message}`);
  }
}

function readCollectionDir(dirName) {
  const dir = path.join(DATA_DIR, dirName);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const filePath = path.join(dir, f);
      const item = readJsonFile(filePath);
      if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
      return { sourceId: path.basename(f, '.json'), item };
    })
    .filter(Boolean);
}

const resolveId = (item, sourceId) => {
  const raw = item?.id;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') return String(raw).trim();
  return String(sourceId);
};

const normRef = (val) => (val !== undefined && val !== null && String(val).trim() !== '' ? String(val).trim() : null);

const safeDate = (val) => {
  const s = String(val || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

const safeIntOrNull = (val) => {
  if (val === '' || val == null) return null;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

function toCoreRow(col, item, companyId, sourceId) {
  const id = resolveId(item, sourceId);
  const payload = { ...item, id };
  const base = { company_id: companyId, id, data: payload };

  if (col === 'clients') {
    return {
      ...base,
      name: payload.name || '',
      gstin: payload.gstin || '',
      email: payload.email || '',
      phone: payload.phone || '',
      billing_address: payload.billingAddress || {},
      shipping_addresses: payload.shippingAddresses || [],
    };
  }
  if (col === 'vendors') {
    return {
      ...base,
      name: payload.name || '',
      contact_person: payload.contactPerson || '',
      gstin: payload.gstin || '',
      email: payload.email || '',
      phone: payload.phone || '',
      payment_terms_days: safeIntOrNull(payload.paymentTermsDays),
      bank_details: payload.bankDetails || {},
    };
  }
  if (col === 'products') {
    return {
      ...base,
      name: payload.name || '',
      hsn: payload.hsn || '',
      purchase_price: Number(payload.purchasePrice) || 0,
      selling_price: Number(payload.sellingPrice ?? payload.rate) || 0,
      tax_percent: Number(payload.taxPercent) || 0,
      stock: Number(payload.stock) || 0,
      unit: payload.unit || 'Nos',
    };
  }
  if (col === 'bills') {
    return {
      ...base,
      client_id: normRef(payload.client?.id ?? payload.clientId),
      invoice_number: payload.invoiceNumber || '',
      invoice_type: payload.invoiceType || 'tax-invoice',
      invoice_date: safeDate(payload.invoiceDate),
      total_amount: Number(payload.totalAmount) || 0,
      paid_amount: Number(payload.paidAmount) || 0,
      status: payload.status || 'unpaid',
    };
  }
  if (col === 'purchases') {
    return {
      ...base,
      vendor_id: normRef(payload.vendorId),
      supplier_name: payload.supplierName || '',
      invoice_number: payload.invoiceNumber || '',
      bill_date: safeDate(payload.date),
      due_date: safeDate(payload.dueDate),
      total_amount: Number(payload.totalAmount) || 0,
      paid_amount: Number(payload.paidAmount) || 0,
      payment_status: payload.paymentStatus || 'Unpaid',
    };
  }
  if (col === 'purchase-orders') {
    return {
      ...base,
      vendor_id: normRef(payload.vendorId),
      po_number: payload.poNumber || '',
      po_date: safeDate(payload.date),
      total_amount: Number(payload.totalAmount) || 0,
    };
  }
  if (col === 'expenses') {
    return { ...base, expense_date: safeDate(payload.date), amount: Number(payload.amount) || 0 };
  }
  if (col === 'receipts') {
    return { ...base, receipt_date: safeDate(payload.date), amount: Number(payload.amount) || 0 };
  }
  return base;
}

async function main() {
  const env = loadEnv();
  const url = process.env.VITE_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error('Missing Supabase URL or key in .env');
  }

  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const { data: companies, error: compErr } = await supabase
    .from('companies')
    .select('id, name')
    .order('created_at', { ascending: true })
    .limit(1);
  if (compErr) throw new Error(`Failed reading companies: ${compErr.message}`);
  if (!companies?.length) throw new Error('No company row found in Supabase');

  const companyId = companies[0].id;
  console.log(`Target Supabase company: ${companies[0].name} (${companyId})`);

  // 1. app_settings (profile, meta, local_prefs)
  const profile = readJsonFile(path.join(DATA_DIR, 'profile.json'), {});
  const meta = readJsonFile(path.join(DATA_DIR, 'meta.json'), {});
  const localPrefs = readJsonFile(path.join(DATA_DIR, 'local-prefs.json'), {});

  const { data: existingSettings, error: existingSettingsErr } = await supabase
    .from('app_settings')
    .select('profile, meta, local_prefs')
    .eq('company_id', companyId)
    .maybeSingle();
  if (existingSettingsErr) throw new Error(`app_settings read failed: ${existingSettingsErr.message}`);

  const mergedSettings = {
    company_id: companyId,
    profile: Object.keys(profile || {}).length ? profile : (existingSettings?.profile || {}),
    meta: { ...(existingSettings?.meta || {}), ...(meta || {}) },
    local_prefs: { ...(existingSettings?.local_prefs || {}), ...(localPrefs || {}) },
  };

  const { error: settingsErr } = await supabase
    .from('app_settings')
    .upsert(mergedSettings, { onConflict: 'company_id' });
  if (settingsErr) throw new Error(`app_settings upsert failed: ${settingsErr.message}`);
  console.log('✓ app_settings synced (profile, meta, local_prefs)');

  // 2. Core tables in FK-safe order
  const coreOrder = [
    { dir: 'clients', col: 'clients', table: 'clients' },
    { dir: 'vendors', col: 'vendors', table: 'vendors' },
    { dir: 'suppliers', col: 'vendors', table: 'vendors' },
    { dir: 'products', col: 'products', table: 'products' },
    { dir: 'bills', col: 'bills', table: 'bills' },
    { dir: 'purchases', col: 'purchases', table: 'purchases' },
    { dir: 'purchase-orders', col: 'purchase-orders', table: 'purchase_orders' },
    { dir: 'expenses', col: 'expenses', table: 'expenses' },
    { dir: 'receipts', col: 'receipts', table: 'receipts' },
  ];

  const validClients = new Set(readCollectionDir('clients').map(({ item, sourceId }) => resolveId(item, sourceId)));
  const validVendors = new Set([
    ...readCollectionDir('vendors').map(({ item, sourceId }) => resolveId(item, sourceId)),
    ...readCollectionDir('suppliers').map(({ item, sourceId }) => resolveId(item, sourceId)),
  ]);

  for (const { dir, col, table } of coreOrder) {
    const entries = readCollectionDir(dir);
    if (!entries.length) continue;

    let rows = entries.map(({ item, sourceId }) => toCoreRow(col, item, companyId, sourceId));
    if (col === 'bills') {
      rows = rows.map((r) => (r.client_id && !validClients.has(String(r.client_id)) ? { ...r, client_id: null } : r));
    }
    if (col === 'purchases' || col === 'purchase-orders') {
      rows = rows.map((r) => (r.vendor_id && !validVendors.has(String(r.vendor_id)) ? { ...r, vendor_id: null } : r));
    }

    const { error } = await supabase.from(table).upsert(rows, { onConflict: 'company_id,id' });
    if (error) throw new Error(`${table} (${dir}) upsert failed: ${error.message}`);
    console.log(`✓ ${table} (${dir}): upserted ${rows.length} record(s)`);
  }

  // 3. Document collections -> company_documents
  const docCollections = [
    'templates', 'recurring', 'profiles', 'productions', 'cash-book',
    'debit-notes', 'bank-statements', 'stock-adjustments', 'inquiries', 'transfers',
  ];
  for (const col of docCollections) {
    const entries = readCollectionDir(col);
    if (!entries.length) continue;
    const rows = entries.map(({ item, sourceId }) => {
      const id = resolveId(item, sourceId);
      return { company_id: companyId, collection: col, id, data: { ...item, id } };
    });
    const { error } = await supabase.from('company_documents').upsert(rows, { onConflict: 'company_id,collection,id' });
    if (error) throw new Error(`company_documents (${col}) upsert failed: ${error.message}`);
    console.log(`✓ company_documents (${col}): upserted ${rows.length} record(s)`);
  }

  // 4. Verify final counts in Supabase
  console.log('\n--- Verification Counts in Supabase ---');
  for (const t of ['clients', 'vendors', 'products', 'bills', 'purchases', 'purchase_orders', 'expenses', 'receipts', 'company_documents']) {
    const { count, error } = await supabase.from(t).select('*', { count: 'exact', head: true }).eq('company_id', companyId);
    if (error) throw new Error(`Count check failed for ${t}: ${error.message}`);
    console.log(`  ${t}: ${count}`);
  }
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
