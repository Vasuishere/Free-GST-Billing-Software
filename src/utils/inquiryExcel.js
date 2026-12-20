// Bulk Inquiry Excel (.xlsx) template generator and importer.
// Intended solely for importing incoming inquiry items (no vendor rates/discounts).
// Uses the app's existing zero-dependency xlsx.js / xlsxRead.js helpers.

import { buildXlsxMulti } from './xlsx.js';
import { readXlsx, excelSerialToIso } from './xlsxRead.js';
import { COMMON_UNITS, CUSTOM_UNIT_VALUE, localToday } from './inquiries.js';

export const INQUIRY_TEMPLATE_COLUMNS = [
  'Date (YYYY-MM-DD)',
  'Requested By',
  'Item Name *',
  'Quantity *',
  'Unit',
  'Item Type',
  'Brand Name',
  'HSN / SAC *',
];

const HEADER_ALIASES = {
  date: ['date', 'date yyyy mm dd', 'inquiry date', 'req date'],
  requestedBy: ['requested by', 'requester', 'client', 'customer', 'company'],
  itemName: ['item name', 'item', 'description', 'product', 'product name', 'material'],
  quantity: ['quantity', 'qty'],
  unit: ['unit', 'uom'],
  itemType: ['item type', 'type'],
  brandName: ['brand name', 'brand'],
  hsn: ['hsn sac', 'hsn', 'sac'],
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

const parseDateCell = (raw) => {
  const s = String(raw ?? '').trim();
  if (!s) return localToday();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{5}$/.test(s)) return excelSerialToIso(Number(s)) || localToday();
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  return localToday();
};

const parseNum = (raw) => {
  const s = String(raw ?? '').replace(/,/g, '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export function buildInquiryTemplateXlsx() {
  const today = localToday();
  const exampleRows = [
    [today, 'Example Client Ltd', 'Copper Wire 2.5 sqmm', 100, 'm', 'Branded', 'Polycab', '8544'],
    [today, 'Example Client Ltd', 'MS Hex Bolt M10', 250, 'pcs', 'Generic', '', '7318'],
  ];

  const instructionsRows = [
    ['Column', 'Required', 'Description & Example'],
    ['Date (YYYY-MM-DD)', 'Optional', 'Inquiry date (defaults to today if blank).'],
    ['Requested By', 'Optional', 'Customer / department / requester name.'],
    ['Item Name *', 'Yes', 'Exact item or material description.'],
    ['Quantity *', 'Yes', 'Positive numeric quantity (e.g. 100).'],
    ['Unit', 'Optional', `Common units: ${COMMON_UNITS.join(', ')}. Any custom unit (e.g. roll, set) is also supported.`],
    ['Item Type', 'Optional', 'Branded or Generic (defaults to Generic).'],
    ['Brand Name', 'Optional', 'Brand name when Item Type is Branded (e.g. Polycab).'],
    ['HSN / SAC *', 'Yes', 'Mandatory HSN or SAC code (e.g. 8544, 7318).'],
    ['Info', '-', 'Requisition No. is generated automatically on import. Add vendor quotes separately after importing.'],
  ];

  return buildXlsxMulti([
    {
      name: 'Bulk Inquiry',
      rows: [INQUIRY_TEMPLATE_COLUMNS, ...exampleRows],
    },
    {
      name: 'Instructions',
      rows: instructionsRows,
    },
  ]);
}

export function parseInquiryXlsx(bytes, { fallbackRequisitionNumber = '' } = {}) {
  const sheets = readXlsx(bytes);
  if (!sheets.length) throw new Error('The Excel file contains no sheets.');

  const sheet = sheets.find((s) => normHeader(s.name).includes('inquiry')) || sheets[0];
  const rows = Array.isArray(sheet?.rows) ? sheet.rows : [];
  if (rows.length < 2) {
    throw new Error('No data rows found. Fill at least one item row under the header row.');
  }

  const headerMap = {};
  (rows[0] || []).forEach((cell, idx) => {
    const key = matchColumn(cell);
    if (key && headerMap[key] === undefined) headerMap[key] = idx;
  });

  if (headerMap.itemName === undefined || headerMap.quantity === undefined || headerMap.hsn === undefined) {
    throw new Error('Could not find required columns "Item Name *", "Quantity *", and "HSN / SAC *". Please use the downloaded Excel template.');
  }

  const cell = (row, key) => {
    const idx = headerMap[key];
    return idx === undefined ? '' : String(row[idx] ?? '').trim();
  };

  const nowIso = new Date().toISOString();
  const items = [];
  const errors = [];
  let rowCount = 0;
  let date = localToday();
  let requestedBy = '';

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (row.every((v) => String(v ?? '').trim() === '')) continue;
    rowCount += 1;
    const rowNo = r + 1;

    const itemName = cell(row, 'itemName');
    if (!itemName) {
      errors.push(`Row ${rowNo}: Item Name is required.`);
      continue;
    }

    const quantity = parseNum(cell(row, 'quantity'));
    if (quantity === null || Number.isNaN(quantity) || quantity <= 0) {
      errors.push(`Row ${rowNo}: Quantity must be a positive number.`);
      continue;
    }

    const hsn = cell(row, 'hsn');
    if (!hsn) {
      errors.push(`Row ${rowNo}: HSN / SAC is required.`);
      continue;
    }

    const rowDate = parseDateCell(cell(row, 'date'));
    if (items.length === 0) date = rowDate;
    const rowRequester = cell(row, 'requestedBy');
    if (!requestedBy && rowRequester) requestedBy = rowRequester;

    const rawUnit = cell(row, 'unit') || 'pcs';
    const isCommonUnit = COMMON_UNITS.some((u) => u.toLowerCase() === rawUnit.toLowerCase());
    const canonicalUnit = isCommonUnit
      ? COMMON_UNITS.find((u) => u.toLowerCase() === rawUnit.toLowerCase())
      : CUSTOM_UNIT_VALUE;
    const itemTypeRaw = cell(row, 'itemType').toLowerCase();
    const itemType = itemTypeRaw === 'branded' ? 'Branded' : 'Generic';
    const brandName = cell(row, 'brandName');

    items.push({
      id: `item_${Date.now()}_${r}_${Math.random().toString(36).slice(2, 5)}`,
      date: rowDate,
      itemName,
      quantity,
      unit: canonicalUnit,
      customUnit: isCommonUnit ? '' : rawUnit,
      itemType,
      brandName,
      hsn,
    });
  }

  const inquiries = items.length
    ? [
        {
          id: `inq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          requisitionNumber: fallbackRequisitionNumber || `IRN-IMP-${Date.now()}`,
          date,
          requestedBy,
          items,
          vendorQuotes: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]
    : [];

  return { inquiries, rowCount, itemCount: items.length, errors };
}
