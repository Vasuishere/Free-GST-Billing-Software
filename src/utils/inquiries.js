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

export const appendInquiryItem = (inquiry, item, updatedAt) => ({
  ...inquiry,
  items: [...(Array.isArray(inquiry.items) ? inquiry.items : []), item],
  updatedAt,
});

export const quotationLinesFromInquiry = (inquiry, products, defaultTaxRate) => {
  const productsByName = new Map(
    (Array.isArray(products) ? products : [])
      .filter((product) => String(product?.name || '').trim())
      .map((product) => [String(product.name).trim().toLowerCase(), product])
  );
  const purchaseRates = {};
  const items = (Array.isArray(inquiry?.items) ? inquiry.items : [])
    .filter((item) => item && typeof item === 'object' && String(item.itemName || '').trim())
    .map((item, index) => {
      const product = productsByName.get(String(item.itemName).trim().toLowerCase());
      const id = String(item.id || `quotation_item_${Date.now()}_${index}`);
      const lowestVendorRate = lowestVendorRateForItem(inquiry.vendorQuotes, item.id);
      const purchasePrice = Number(product?.purchasePrice);
      if (lowestVendorRate !== null) {
        purchaseRates[id] = { rate: lowestVendorRate, source: 'vendor' };
      } else if (product && product.purchasePrice !== '' && product.purchasePrice != null
        && Number.isFinite(purchasePrice) && purchasePrice >= 0) {
        purchaseRates[id] = { rate: purchasePrice, source: 'product' };
      }
      return {
        id,
        name: String(item.itemName).trim(),
        hsn: product?.hsn || '',
        quantity: Number(item.quantity) || 1,
        unit: String(item.unit || product?.unit || 'Nos'),
        rate: '',
        discount: 0,
        taxPercent: product?.taxPercent ?? defaultTaxRate,
        cessPercent: 0,
        ...(product ? { productId: product.id, gstTreatment: product.gstTreatment || '' } : {}),
      };
    });
  return { items, purchaseRates };
};

export const estimateQuotationMargin = (purchaseRate, sellingValue, quantity) => {
  const costPerUnit = Number(purchaseRate);
  const saleValue = Number(sellingValue);
  const qty = Number(quantity);
  if (!Number.isFinite(costPerUnit) || costPerUnit < 0
    || !Number.isFinite(saleValue) || saleValue < 0
    || !Number.isFinite(qty) || qty <= 0) return null;

  const profit = saleValue - costPerUnit * qty;
  return {
    profit,
    profitPerUnit: profit / qty,
    margin: saleValue > 0 ? profit / saleValue * 100 : null,
  };
};

export const upsertVendorQuote = (inquiry, vendorName, items, updatedAt) => {
  const name = String(vendorName || '').trim();
  if (!name) throw new Error('Vendor name is required');

  const quotes = Array.isArray(inquiry.vendorQuotes) ? inquiry.vendorQuotes : [];
  const existingIndex = quotes.findIndex(
    (quote) => String(quote.vendorName || '').trim().toLowerCase() === name.toLowerCase()
  );
  const existing = existingIndex >= 0 ? quotes[existingIndex] : null;
  const quote = {
    id: existing?.id || `vendor_quote_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    vendorName: name,
    items,
    createdAt: existing?.createdAt || updatedAt,
    updatedAt,
  };
  const nextQuotes = [...quotes];
  if (existingIndex >= 0) nextQuotes[existingIndex] = quote;
  else nextQuotes.push(quote);

  return { ...inquiry, vendorQuotes: nextQuotes, updatedAt };
};

export const calculateVendorQuoteTotals = (lineItems, quote) => {
  const itemById = new Map((Array.isArray(lineItems) ? lineItems : []).map((item) => [item.id, item]));
  let subtotalCents = 0;
  let taxCents = 0;

  for (const price of Array.isArray(quote?.items) ? quote.items : []) {
    const item = itemById.get(price.itemId);
    const quantity = Number(item?.quantity);
    const rate = Number(price.rate);
    const gstPercent = Number(price.gstPercent);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(rate) || rate < 0
      || !Number.isFinite(gstPercent) || gstPercent < 0) continue;

    const lineSubtotalCents = Math.round((quantity * rate + Number.EPSILON) * 100);
    subtotalCents += lineSubtotalCents;
    taxCents += Math.round((lineSubtotalCents * gstPercent / 100 + Number.EPSILON));
  }

  return {
    subtotal: subtotalCents / 100,
    tax: taxCents / 100,
    total: (subtotalCents + taxCents) / 100,
  };
};

export const lowestVendorRateForItem = (quotes, itemId) => {
  const best = lowestVendorQuoteForItem(quotes, itemId);
  return best ? best.rate : null;
};

export const lowestVendorQuoteForItem = (quotes, itemId) => {
  let best = null;

  for (const quote of Array.isArray(quotes) ? quotes : []) {
    const price = (Array.isArray(quote?.items) ? quote.items : [])
      .find((entry) => entry.itemId === itemId);
    if (!price || price.rate === '' || price.rate == null) continue;

    const rate = Number(price.rate);
    const gstPercent = Number(price.gstPercent) || 0;
    if (Number.isFinite(rate) && rate >= 0 && (best === null || rate < best.rate)) {
      best = { vendorName: String(quote.vendorName || '').trim(), rate, gstPercent };
    }
  }

  return best;
};

export const compareInquiryVendors = (inquiry) => {
  const lineItems = (Array.isArray(inquiry?.items) ? inquiry.items : [])
    .filter((item) => item && typeof item === 'object' && String(item.itemName || '').trim());
  const quotes = Array.isArray(inquiry?.vendorQuotes) ? inquiry.vendorQuotes : [];
  const itemCount = lineItems.length;

  const perItemLowest = {};
  const itemQuotes = {};
  for (const item of lineItems) {
    const best = lowestVendorQuoteForItem(quotes, item.id);
    if (best) perItemLowest[item.id] = best;
    const entries = [];
    for (const q of quotes) {
      const p = (Array.isArray(q?.items) ? q.items : []).find((entry) => entry.itemId === item.id);
      if (!p || p.rate === '' || p.rate == null) continue;
      const rate = Number(p.rate);
      if (!Number.isFinite(rate) || rate < 0) continue;
      entries.push({
        vendorName: String(q.vendorName || '').trim(),
        rate,
        gstPercent: Number(p.gstPercent) || 0,
        isLowest: best ? rate === best.rate : false,
      });
    }
    entries.sort((a, b) => a.rate - b.rate);
    itemQuotes[item.id] = entries;
  }

  const vendors = quotes
    .map((quote) => {
      const quoteByItem = new Map(
        (Array.isArray(quote?.items) ? quote.items : [])
          .filter((entry) => entry && entry.rate !== '' && entry.rate != null && Number.isFinite(Number(entry.rate)) && Number(entry.rate) >= 0)
          .map((entry) => [entry.itemId, { rate: Number(entry.rate), gstPercent: Number(entry.gstPercent) || 0 }])
      );
      const quotedCount = lineItems.filter((item) => quoteByItem.has(item.id)).length;
      const totals = calculateVendorQuoteTotals(lineItems, quote);
      return {
        vendorName: String(quote.vendorName || '').trim(),
        quotedCount,
        itemCount,
        coversAll: itemCount > 0 && quotedCount === itemCount,
        ...totals,
        quoteByItem: Object.fromEntries(quoteByItem),
      };
    })
    .filter((v) => v.vendorName && v.quotedCount > 0)
    .sort((a, b) => {
      if (a.coversAll !== b.coversAll) return a.coversAll ? -1 : 1;
      if (b.quotedCount !== a.quotedCount) return b.quotedCount - a.quotedCount;
      return a.total - b.total;
    });

  return {
    vendors,
    bestVendor: vendors[0] || null,
    perItemLowest,
    itemQuotes,
  };
};

export const poLinesFromInquiry = (inquiry, products, preferredVendorName = null) => {
  const productList = Array.isArray(products) ? products : [];
  const productsById = new Map(
    productList.filter((product) => product?.id).map((product) => [product.id, product])
  );
  const productsByName = new Map(
    productList
      .filter((product) => String(product?.name || '').trim())
      .map((product) => [String(product.name).trim().toLowerCase(), product])
  );
  const comparison = compareInquiryVendors(inquiry);
  const chosenVendorName = preferredVendorName !== undefined && preferredVendorName !== null
    ? String(preferredVendorName).trim()
    : (comparison.bestVendor?.vendorName || '');
  const chosenVendor = chosenVendorName
    ? comparison.vendors.find((v) => v.vendorName.toLowerCase() === chosenVendorName.toLowerCase()) || null
    : null;

  const items = (Array.isArray(inquiry?.items) ? inquiry.items : [])
    .filter((item) => item && typeof item === 'object' && String(item.itemName || '').trim())
    .map((item) => {
      const product = (item.productId && productsById.get(item.productId))
        || productsByName.get(String(item.itemName).trim().toLowerCase());
      const vendorQuote = chosenVendor?.quoteByItem?.[item.id] || null;
      const lowestQuote = comparison.perItemLowest[item.id] || null;
      const quote = vendorQuote || lowestQuote;
      const fallbackRate = Number(product?.purchasePrice);
      const rate = quote
        ? quote.rate
        : (Number.isFinite(fallbackRate) && fallbackRate >= 0 ? fallbackRate : 0);
      const taxPercent = quote
        ? quote.gstPercent
        : (Number(product?.taxPercent) || 0);
      const unit = effectiveUnitOf(item) || product?.unit || 'Nos';
      const itemHsn = item.hsn != null && String(item.hsn).trim() !== '' ? String(item.hsn) : '';
      const prodHsn = product?.hsn != null && String(product.hsn).trim() !== '' ? String(product.hsn) : '';

      return {
        name: String(item.itemName).trim(),
        hsn: itemHsn || prodHsn || '',
        quantity: Number(item.quantity) || 1,
        unit,
        rate,
        taxPercent,
        cessPercent: Number(product?.cessPercent) || 0,
        ...(product ? { productId: product.id } : {}),
        _inquiryItemId: item.id,
      };
    });

  return {
    items,
    comparison,
    suggestedVendorName: comparison.bestVendor?.vendorName || '',
    appliedVendorName: chosenVendor?.vendorName || '',
  };
};

export const normalizeWhatsAppNumber = (value) => {
  const input = String(value || '').trim();
  const hasInternationalPrefix = /^(?:\+|00)/.test(input);
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!hasInternationalPrefix && digits.length === 10) digits = `91${digits}`;
  else if (!hasInternationalPrefix && digits.length === 11 && digits.startsWith('0')) digits = `91${digits.slice(1)}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
};

export const buildInquiryRequestMessage = (inquiry, selectedItems) => {
  const lines = [
    'MATERIAL INQUIRY',
    `Requisition No.: ${inquiry.requisitionNumber || '—'}`,
    `Date: ${inquiry.date || selectedItems[0]?.date || '—'}`,
  ];
  if (inquiry.notes) lines.push(`Reference: ${inquiry.notes}`);
  lines.push('', 'Please provide your quotation for the following items:');

  selectedItems.forEach((item, index) => {
    lines.push(
      `${index + 1}. ${item.itemName}`,
      `   Quantity: ${item.quantity} ${item.unit}`
    );
    if (item.itemType === 'Branded' && item.brandName) lines.push(`   Brand: ${item.brandName}`);
  });

  lines.push(
    '',
    'Please include your unit rate, applicable GST percentage, availability, and delivery timeline.'
  );
  return lines.join('\n');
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

const REQUISITION_NUMBER_MIN = 1_000_000_000n;
const REQUISITION_NUMBER_RANGE = 9_000_000_000n;
// This multiplier permutes the 10-digit number space; the persistent counter
// selects each number once, even after its inquiry has been deleted.
const REQUISITION_NUMBER_MULTIPLIER = 7_381_654_321n;
const REQUISITION_NUMBER_OFFSET = 4_385_729_017n;

export const formatRequisitionNumber = (sequence) => {
  const counter = Number(sequence);
  if (!Number.isSafeInteger(counter) || counter < 1 || counter > 2_147_483_647) {
    throw new RangeError('Could not generate a requisition number. Please contact support.');
  }

  const offset = (
    BigInt(counter - 1) * REQUISITION_NUMBER_MULTIPLIER + REQUISITION_NUMBER_OFFSET
  ) % REQUISITION_NUMBER_RANGE;
  return String(REQUISITION_NUMBER_MIN + offset);
};
