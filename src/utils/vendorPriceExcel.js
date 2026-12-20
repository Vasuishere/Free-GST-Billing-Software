// Vendor Prices Excel (.xlsx) template generator and importer for Material Inquiries.
// Pre-fills inquiry line items so users can enter Vendor Name, Price, Discount, and GST %.

import { buildXlsxMulti } from './xlsx.js';
import { readXlsx } from './xlsxRead.js';
import { effectiveUnitOf } from './inquiries.js';

export const VENDOR_PRICE_TEMPLATE_COLUMNS = [
  'Item Name',
  'Quantity',
  'Unit',
  'Brand Name',
  'HSN / SAC',
  'Vendor Name *',
  'Price (Excl. GST) *',
  'Discount Value',
  'Discount Type',
  'GST % *',
  'Item ID',
];

const HEADER_ALIASES = {
  itemId: ['item id', 'itemid', 'line id', 'inquiry item id'],
  itemName: ['item name', 'item', 'line item', 'description', 'product', 'material'],
  quantity: ['quantity', 'qty'],
  unit: ['unit', 'uom'],
  brandName: ['brand name', 'brand'],
  hsn: ['hsn sac', 'hsn', 'sac'],
  vendorName: ['vendor name', 'vendor', 'supplier', 'supplier name'],
  rate: ['price excl gst', 'rate excl gst', 'vendor rate', 'price', 'rate', 'unit price', 'unit rate'],
  discountValue: ['discount value', 'discount', 'disc', 'disc value'],
  discountType: ['discount type', 'disc type'],
  gstPercent: ['gst', 'gst percent', 'gst %', 'tax', 'tax %', 'tax percent'],
};

const normHeader = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[*()_/.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const matchColumn = (header) => {
  const h = normHeader(header);
  if (!h) return null;
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(h)) return key;
  }
  return null;
};

const parseNum = (raw) => {
  const s = String(raw ?? '').replace(/,/g, '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export const computeDiscountedRate = (rawRate, discountValue, discountType) => {
  if (!(discountValue > 0)) return Math.round((rawRate + Number.EPSILON) * 100) / 100;
  const isFixed = /^(fixed|rs|inr|amt|amount|flat)/i.test(String(discountType || '').trim());
  const net = isFixed ? rawRate - discountValue : rawRate * (1 - discountValue / 100);
  return Math.max(0, Math.round((net + Number.EPSILON) * 100) / 100);
};

export function buildVendorPriceTemplateXlsx(inquiry, { vendorName = '', prices = null } = {}) {
  const items = Array.isArray(inquiry?.items) ? inquiry.items : [];
  const rows = items.map((item) => {
    const existing = prices?.[item.id] || {};
    const rateVal = existing.rate !== '' && existing.rate != null ? Number(existing.rate) : '';
    const gstVal = existing.gstPercent !== '' && existing.gstPercent != null ? Number(existing.gstPercent) : '';
    return [
      item.itemName || '',
      Number(item.quantity) || '',
      effectiveUnitOf(item) || '',
      item.brandName || '',
      item.hsn || '',
      vendorName || '',
      Number.isFinite(rateVal) ? rateVal : '',
      '',
      '%',
      Number.isFinite(gstVal) ? gstVal : '',
      item.id || '',
    ];
  });

  const instructionsRows = [
    ['Column', 'Required', 'Description'],
    ['Item Name', 'Pre-filled', 'Line item from the inquiry (do not rename so it matches on import).'],
    ['Quantity / Unit / Brand / HSN', 'Pre-filled', 'Reference details copied from the inquiry.'],
    ['Vendor Name *', 'Yes', 'Vendor name submitting these rates (e.g. ABC Traders). Upload another file with a different Vendor Name to add another vendor.'],
    ['Price (Excl. GST) *', 'Yes', 'Quoted unit price excluding GST. Leave blank to skip an unquoted item.'],
    ['Discount Value', 'Optional', 'Optional vendor discount (% or fixed Rs per unit).'],
    ['Discount Type', 'Optional', '"%" for percentage discount or "Fixed" for Rs off per unit (defaults to %).'],
    ['GST % *', 'Yes', 'GST percentage from 0 to 100 (e.g. 18).'],
    ['Item ID', 'Pre-filled', 'Internal inquiry line ID used to keep duplicate item names distinct.'],
  ];

  return buildXlsxMulti([
    {
      name: 'Vendor Prices',
      rows: [VENDOR_PRICE_TEMPLATE_COLUMNS, ...rows],
      columnFormats: ['', '', '', '', '', '', 'currency', '', '', '', ''],
    },
    {
      name: 'Instructions',
      rows: instructionsRows,
    },
  ]);
}

export function parseVendorPriceXlsx(bytes, inquiry, { fallbackVendorName = '' } = {}) {
  const sheets = readXlsx(bytes);
  if (!sheets.length) throw new Error('The Excel file contains no sheets.');

  const sheet = sheets.find((s) => normHeader(s.name).includes('vendor')) || sheets[0];
  const rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
  if (rows.length < 2) {
    throw new Error('No vendor price rows found. Fill in Vendor Name, Price, and GST % under the header row.');
  }

  const headerMap = {};
  (rows[0] || []).forEach((cell, idx) => {
    const key = matchColumn(cell);
    if (key && headerMap[key] === undefined) headerMap[key] = idx;
  });

  if (headerMap.itemName === undefined || headerMap.rate === undefined) {
    throw new Error('Could not find required columns "Item Name" and "Price (Excl. GST)". Please use the downloaded Vendor Prices template.');
  }

  const cell = (row, key) => {
    const idx = headerMap[key];
    return idx === undefined ? '' : String(row[idx] ?? '').trim();
  };

  const inquiryItems = Array.isArray(inquiry?.items) ? inquiry.items : [];
  const norm = (v) => String(v ?? '').trim().toLowerCase();
  const findInquiryItem = (name, brand, hsn, { itemId = '', unit = '', quantity = null } = {}) => {
    const id = String(itemId || '').trim();
    if (id) {
      const byId = inquiryItems.find((it) => String(it.id || '').trim() === id);
      if (byId) return { item: byId, ambiguous: false };
    }
    const n = norm(name);
    const b = norm(brand);
    const h = norm(hsn);
    const u = norm(unit);
    let candidates = inquiryItems.filter((it) => norm(it.itemName) === n);
    if (candidates.length === 1) return { item: candidates[0], ambiguous: false };
    if (candidates.length > 1) {
      if (h) candidates = candidates.filter((it) => norm(it.hsn) === h);
      if (b) candidates = candidates.filter((it) => norm(it.brandName) === b);
      if (candidates.length > 1 && u) candidates = candidates.filter((it) => norm(effectiveUnitOf(it)) === u);
      if (candidates.length > 1 && quantity !== null && Number.isFinite(quantity)) {
        candidates = candidates.filter((it) => Number(it.quantity) === quantity);
      }
      if (candidates.length === 1) return { item: candidates[0], ambiguous: false };
      if (candidates.length > 1) return { item: null, ambiguous: true };
    }
    return { item: null, ambiguous: false };
  };

  const quotesMap = new Map();
  const errors = [];
  let matchedCount = 0;

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.every((v) => String(v ?? '').trim() === '')) continue;
    const rowNo = r + 1;

    const itemName = cell(row, 'itemName');
    const rawRateStr = cell(row, 'rate');
    const rawGstStr = cell(row, 'gstPercent');
    if (!rawRateStr && !rawGstStr) continue; // unquoted item skipped

    const vendorName = cell(row, 'vendorName') || String(fallbackVendorName || '').trim();
    if (!vendorName) {
      errors.push(`Row ${rowNo}: Vendor Name is required.`);
      continue;
    }

    const rowQty = parseNum(cell(row, 'quantity'));
    const matchRes = findInquiryItem(itemName, cell(row, 'brandName'), cell(row, 'hsn'), {
      itemId: cell(row, 'itemId'),
      unit: cell(row, 'unit'),
      quantity: rowQty !== null && Number.isFinite(rowQty) ? rowQty : null,
    });
    if (matchRes.ambiguous) {
      errors.push(`Row ${rowNo}: Item "${itemName}" matches multiple inquiry items; keep Item ID or specify Brand / HSN to disambiguate.`);
      continue;
    }
    const matched = matchRes.item;
    if (!matched) {
      errors.push(`Row ${rowNo}: Item "${itemName}" does not match this inquiry.`);
      continue;
    }

    const rawRate = parseNum(rawRateStr);
    if (rawRate === null || Number.isNaN(rawRate) || rawRate < 0) {
      errors.push(`Row ${rowNo}: Price must be a valid non-negative number.`);
      continue;
    }

    const gstPercent = rawGstStr === '' ? NaN : parseNum(rawGstStr);
    if (gstPercent === null || Number.isNaN(gstPercent) || gstPercent < 0 || gstPercent > 100) {
      errors.push(`Row ${rowNo}: GST % must be a number from 0 to 100.`);
      continue;
    }

    const rawDiscStr = cell(row, 'discountValue');
    const discValRaw = rawDiscStr === '' ? 0 : parseNum(rawDiscStr);
    if (discValRaw === null || Number.isNaN(discValRaw) || discValRaw < 0) {
      errors.push(`Row ${rowNo}: Discount Value must be a valid non-negative number.`);
      continue;
    }
    const discount = discValRaw;
    const discountTypeRaw = cell(row, 'discountType');
    const discountType = /^(fixed|rs|inr|amt|amount|flat)/i.test(discountTypeRaw) ? 'fixed' : 'percent';
    const netRate = computeDiscountedRate(rawRate, discount, discountType);

    const vKey = vendorName.toLowerCase();
    if (!quotesMap.has(vKey)) quotesMap.set(vKey, { vendorName, items: [] });
    const bucket = quotesMap.get(vKey);

    const entry = {
      itemId: matched.id,
      rate: netRate,
      rawRate,
      ...(discount > 0 ? { discount, discountType } : {}),
      gstPercent,
    };
    const existingIdx = bucket.items.findIndex((x) => x.itemId === matched.id);
    if (existingIdx >= 0) bucket.items[existingIdx] = entry;
    else {
      bucket.items.push(entry);
      matchedCount += 1;
    }
  }

  return { quotes: [...quotesMap.values()], matchedCount, errors };
}
