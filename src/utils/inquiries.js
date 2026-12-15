// Pure helpers and validation for Material Inquiries & Item Requisition Numbers (IRN)

export const COMMON_UNITS = ['pcs', 'kg', 'm', 'L', 'box'];
export const CUSTOM_UNIT_VALUE = '__custom__';
export const ITEM_TYPES = ['Branded', 'Generic'];

export const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const createEmptyInquiryItem = (date = localToday()) => ({
  id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  date,
  itemName: '',
  quantity: '',
  unit: 'pcs',
  customUnit: '',
  itemType: 'Generic',
  brandName: '',
});

export const effectiveUnitOf = (item) => {
  if (!item) return '';
  if (item.unit === CUSTOM_UNIT_VALUE) return String(item.customUnit || '').trim();
  return String(item.unit || '').trim();
};

/**
 * Validate all inquiry line items.
 * Returns { valid: boolean, rowErrors: Array<Record<string, string>> }.
 */
export const validateInquiryItems = (items) => {
  if (!Array.isArray(items) || items.length === 0) {
    return { valid: false, rowErrors: [] };
  }
  let valid = true;
  const rowErrors = items.map((item) => {
    const errs = {};
    const dateVal = String(item?.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      errs.date = 'Date is required.';
    }

    if (!String(item?.itemName || '').trim()) {
      errs.itemName = 'Item name is required.';
    }

    const qtyRaw = String(item?.quantity ?? '').trim();
    const qty = Number(qtyRaw);
    if (!qtyRaw || !Number.isFinite(qty) || qty <= 0) {
      errs.quantity = 'Enter a quantity greater than 0.';
    }

    if (!item?.unit) {
      errs.unit = 'Unit is required.';
    } else if (item.unit === CUSTOM_UNIT_VALUE && !String(item?.customUnit || '').trim()) {
      errs.customUnit = 'Enter a custom unit.';
    }

    if (item?.itemType !== 'Branded' && item?.itemType !== 'Generic') {
      errs.itemType = 'Select Branded or Generic.';
    }

    if (item?.itemType === 'Branded' && !String(item?.brandName || '').trim()) {
      errs.brandName = 'Brand name is required for branded items.';
    }

    if (Object.keys(errs).length > 0) valid = false;
    return errs;
  });

  return { valid, rowErrors };
};

export const compactDateOf = (dateStr = localToday()) => {
  const clean = String(dateStr || '').replace(/-/g, '');
  return /^\d{8}$/.test(clean) ? clean : localToday().replace(/-/g, '');
};

export const formatRequisitionNumber = (dateStr, seq) => {
  const ymd = compactDateOf(dateStr);
  const num = Math.max(1, Math.trunc(Number(seq) || 1));
  return `IRN-${ymd}-${String(num).padStart(4, '0')}`;
};

/**
 * Guarantees uniqueness against an existing set of requisition numbers.
 */
export const buildUniqueRequisitionNumber = (dateStr, startingSeq, existingNumbers) => {
  const existing = existingNumbers instanceof Set ? existingNumbers : new Set(existingNumbers || []);
  let seq = Math.max(1, Math.trunc(Number(startingSeq) || 1));
  let candidate = formatRequisitionNumber(dateStr, seq);
  while (existing.has(candidate)) {
    seq += 1;
    candidate = formatRequisitionNumber(dateStr, seq);
  }
  return candidate;
};
