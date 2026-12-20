import assert from 'node:assert/strict';
import {
  COMMON_UNITS,
  CUSTOM_UNIT_VALUE,
  createEmptyInquiryItem,
  effectiveUnitOf,
  appendInquiryItem,
  estimateQuotationMargin,
  quotationLinesFromInquiry,
  upsertVendorQuote,
  calculateVendorQuoteTotals,
  lowestVendorRateForItem,
  lowestVendorQuoteForItem,
  compareInquiryVendors,
  poLinesFromInquiry,
  normalizeWhatsAppNumber,
  buildInquiryRequestMessage,
  validateInquiryItems,
  formatRequisitionNumber,
} from '../src/utils/inquiries.js';
import { browserApiFetch } from '../src/utils/browserApi.js';

// 1. Default empty row
const empty = createEmptyInquiryItem('2026-12-05');
assert.equal(empty.date, '2026-12-05');
assert.equal(empty.itemType, 'Generic');
assert.equal(empty.unit, 'pcs');
assert.ok(COMMON_UNITS.includes('pcs'));

// 2. Validation catches missing required fields
const res1 = validateInquiryItems([empty]);
assert.equal(res1.valid, false);
assert.ok(res1.rowErrors[0].itemName);
assert.ok(res1.rowErrors[0].quantity);

// 3. Quantity must be > 0
const res2 = validateInquiryItems([{ ...empty, itemName: 'Copper Wire', quantity: '0' }]);
assert.equal(res2.valid, false);
assert.ok(res2.rowErrors[0].quantity);

// 4. Custom unit requires customUnit text
const res3 = validateInquiryItems([
  { ...empty, itemName: 'Cable', quantity: '5', unit: CUSTOM_UNIT_VALUE, customUnit: '' },
]);
assert.equal(res3.valid, false);
assert.ok(res3.rowErrors[0].customUnit);

const customOk = validateInquiryItems([
  { ...empty, itemName: 'Cable', quantity: '5', unit: CUSTOM_UNIT_VALUE, customUnit: 'roll' },
]);
assert.equal(customOk.valid, true);
assert.equal(effectiveUnitOf({ unit: CUSTOM_UNIT_VALUE, customUnit: 'roll' }), 'roll');

const existingInquiry = {
  id: 'inq-existing',
  requisitionNumber: 'IRN-20261205-0001',
  date: '2026-12-05',
  requestedBy: 'Waare Energies',
  createdAt: '2026-12-05T10:00:00.000Z',
  items: [{ id: 'item-existing', itemName: 'Wire rope', quantity: 10, unit: 'm' }],
};
const appendedItem = { id: 'item-new', itemName: 'Copper cable', quantity: 5, unit: 'pcs' };
const updatedInquiry = appendInquiryItem(existingInquiry, appendedItem, '2026-12-06T10:00:00.000Z');
assert.equal(updatedInquiry.requisitionNumber, existingInquiry.requisitionNumber);
assert.equal(updatedInquiry.createdAt, existingInquiry.createdAt);
assert.deepEqual(updatedInquiry.items, [...existingInquiry.items, appendedItem]);
assert.equal(existingInquiry.items.length, 1);
assert.equal(updatedInquiry.updatedAt, '2026-12-06T10:00:00.000Z');

const quotationLines = quotationLinesFromInquiry(
  {
    items: [
      { id: 'inquiry-line-1', itemName: 'Wire', quantity: 12, unit: 'm' },
      { id: 'inquiry-line-2', itemName: 'Unmatched item', quantity: 2, unit: 'pcs' },
      { id: 'inquiry-line-3', itemName: 'Hook', quantity: 3, unit: 'pcs' },
    ],
    vendorQuotes: [
      { vendorName: 'Vendor One', items: [{ itemId: 'inquiry-line-1', rate: 46, gstPercent: 18 }] },
      { vendorName: 'Vendor Two', items: [{ itemId: 'inquiry-line-1', rate: 42, gstPercent: 12 }] },
    ],
  },
  [
    { id: 'product-wire', name: 'wire', hsn: '1234', purchasePrice: 45, sellingPrice: 80, taxPercent: 18 },
    { id: 'product-hook', name: 'Hook', purchasePrice: 19 },
  ],
  5
);
assert.deepEqual(quotationLines.items.map(({ id, name, quantity, unit, rate, productId }) => ({
  id, name, quantity, unit, rate, productId,
})), [
  { id: 'inquiry-line-1', name: 'Wire', quantity: 12, unit: 'm', rate: '', productId: 'product-wire' },
  { id: 'inquiry-line-2', name: 'Unmatched item', quantity: 2, unit: 'pcs', rate: '', productId: undefined },
  { id: 'inquiry-line-3', name: 'Hook', quantity: 3, unit: 'pcs', rate: '', productId: 'product-hook' },
]);
assert.deepEqual(quotationLines.purchaseRates, {
  'inquiry-line-1': { rate: 42, source: 'vendor' },
  'inquiry-line-3': { rate: 19, source: 'product' },
});
assert.ok(quotationLines.items.every((item) => !Object.hasOwn(item, 'purchasePrice')));
assert.ok(quotationLines.items.every((item) => !Object.values(item).some((value) => [45, 19].includes(value))));
assert.deepEqual(estimateQuotationMargin(25, 27, 1), {
  profit: 2,
  profitPerUnit: 2,
  margin: 2 / 27 * 100,
});
assert.deepEqual(estimateQuotationMargin(25, 54, 2), {
  profit: 4,
  profitPerUnit: 2,
  margin: 4 / 54 * 100,
});

const pricedInquiry = {
  ...existingInquiry,
  items: [
    { id: 'wire', quantity: 10, unit: 'm' },
    { id: 'hook', quantity: 5, unit: 'pcs' },
  ],
};
const firstQuote = upsertVendorQuote(
  pricedInquiry,
  'Vendor One',
  [{ itemId: 'wire', rate: 12.5, gstPercent: 18 }],
  '2026-12-06T11:00:00.000Z'
);
assert.equal(firstQuote.vendorQuotes.length, 1);
assert.deepEqual(calculateVendorQuoteTotals(pricedInquiry.items, firstQuote.vendorQuotes[0]), {
  subtotal: 125,
  tax: 22.5,
  total: 147.5,
});
const updatedQuote = upsertVendorQuote(
  firstQuote,
  ' vendor one ',
  [{ itemId: 'hook', rate: 20, gstPercent: 5 }],
  '2026-12-06T12:00:00.000Z'
);
assert.equal(updatedQuote.vendorQuotes.length, 1);
assert.equal(updatedQuote.vendorQuotes[0].id, firstQuote.vendorQuotes[0].id);
assert.equal(updatedQuote.vendorQuotes[0].vendorName, 'vendor one');
assert.deepEqual(calculateVendorQuoteTotals(pricedInquiry.items, updatedQuote.vendorQuotes[0]), {
  subtotal: 100,
  tax: 5,
  total: 105,
});
const secondQuote = upsertVendorQuote(
  updatedQuote,
  'Vendor Two',
  [{ itemId: 'wire', rate: 15, gstPercent: 12 }],
  '2026-12-06T13:00:00.000Z'
);
assert.equal(secondQuote.vendorQuotes.length, 2);
const comparisonQuotes = [
  { items: [{ itemId: 'wire', rate: 212 }, { itemId: 'hook', rate: 1050 }] },
  { items: [{ itemId: 'wire', rate: 200 }, { itemId: 'hook', rate: 950 }] },
  { items: [{ itemId: 'wire', rate: 1100 }, { itemId: 'hook', rate: 850 }] },
  { items: [{ itemId: 'wire', rate: '' }] },
];
assert.equal(lowestVendorRateForItem(comparisonQuotes, 'wire'), 200);
assert.equal(lowestVendorRateForItem(comparisonQuotes, 'hook'), 850);
assert.equal(lowestVendorRateForItem(comparisonQuotes, 'unknown'), null);
assert.equal(normalizeWhatsAppNumber('+91 98765-43210'), '919876543210');
assert.equal(normalizeWhatsAppNumber('9876543210'), '919876543210');
assert.equal(normalizeWhatsAppNumber('+65 8123 4567'), '6581234567');
assert.equal(normalizeWhatsAppNumber('0065 8123 4567'), '6581234567');
assert.equal(normalizeWhatsAppNumber('123'), null);
const requestMessage = buildInquiryRequestMessage(
  {
    requisitionNumber: '5385729017',
    date: '2026-12-15',
    requestedBy: 'Parth',
    phone: '+91 98765 43210',
    notes: 'Urgent',
  },
  [
    { itemName: 'Wire', quantity: 10, unit: 'm', itemType: 'Generic' },
    { itemName: 'Switch', quantity: 2, unit: 'pcs', itemType: 'Branded', brandName: 'Acme' },
  ]
);
assert.match(requestMessage, /Requisition No\.: 5385729017/);
assert.match(requestMessage, /10 m/);
assert.match(requestMessage, /Brand: Acme/);
assert.doesNotMatch(requestMessage, /Parth|98765 43210|buyer@example\.com/);
assert.doesNotMatch(requestMessage, /Requested by:|Phone:|Email:/);

// 5. Branded requires brandName; Generic ignores brandName
const brandedMissing = validateInquiryItems([
  { ...empty, itemName: 'Switch', quantity: '12', unit: 'pcs', itemType: 'Branded', brandName: '' },
]);
assert.equal(brandedMissing.valid, false);
assert.ok(brandedMissing.rowErrors[0].brandName);

const brandedOk = validateInquiryItems([
  { ...empty, itemName: 'Switch', quantity: '12', unit: 'pcs', itemType: 'Branded', brandName: 'Havells' },
]);
assert.equal(brandedOk.valid, true);

// 6. Requisition numbers are 10 digits and the persistent counter maps each
// sequence to a distinct value without relying on currently saved inquiries.
const requisitionNumbers = Array.from({ length: 10_000 }, (_, index) => formatRequisitionNumber(index + 1));
assert.ok(requisitionNumbers.every((number) => /^\d{10}$/.test(number)));
assert.equal(new Set(requisitionNumbers).size, requisitionNumbers.length);
assert.equal(formatRequisitionNumber('1'), formatRequisitionNumber(1));
assert.notEqual(formatRequisitionNumber('1'), formatRequisitionNumber('2'));
assert.notEqual(Number(requisitionNumbers[1]), Number(requisitionNumbers[0]) + 1);
assert.match(formatRequisitionNumber(2_147_483_647), /^\d{10}$/);
assert.throws(() => formatRequisitionNumber(0), RangeError);
assert.throws(() => formatRequisitionNumber(2_147_483_648), RangeError);

const browserData = new Map();
globalThis.localStorage = {
  getItem: (key) => browserData.get(key) ?? null,
  setItem: (key, value) => browserData.set(key, value),
};
const inquiryWithQuote = {
  id: 'inq-round-trip',
  items: [{ id: 'item-round-trip', itemName: 'Wire' }],
  vendorQuotes: [{
    id: 'quote-round-trip',
    vendorName: 'Vendor One',
    items: [{ itemId: 'item-round-trip', rate: 12.5, gstPercent: 18 }],
  }],
};
await browserApiFetch('/api/inquiries', {
  method: 'POST',
  body: JSON.stringify(inquiryWithQuote),
});
assert.deepEqual(await browserApiFetch('/api/inquiries'), [inquiryWithQuote]);

// Purchase order import & vendor comparison from Requisition No.
const poInquiry = {
  id: 'inq-po-1',
  requisitionNumber: 'IRN-20261219-0001',
  items: [
    { id: 'i1', itemName: 'Copper Wire', quantity: 10, unit: 'm' },
    { id: 'i2', itemName: 'Switch Box', quantity: 5, unit: 'pcs' },
  ],
  vendorQuotes: [
    {
      vendorName: 'Alpha Traders',
      items: [
        { itemId: 'i1', rate: 120, gstPercent: 18 },
        { itemId: 'i2', rate: 250, gstPercent: 18 },
      ],
    },
    {
      vendorName: 'Beta Supplies',
      items: [
        { itemId: 'i1', rate: 100, gstPercent: 18 },
        { itemId: 'i2', rate: 200, gstPercent: 18 },
      ],
    },
    {
      vendorName: 'Gamma Partial',
      items: [
        { itemId: 'i1', rate: 90, gstPercent: 18 },
      ],
    },
  ],
};
assert.deepEqual(lowestVendorQuoteForItem(poInquiry.vendorQuotes, 'i1'), {
  vendorName: 'Gamma Partial',
  rate: 90,
  gstPercent: 18,
});
const cmp = compareInquiryVendors(poInquiry);
assert.equal(cmp.bestVendor?.vendorName, 'Beta Supplies');
assert.equal(cmp.bestVendor?.total, 2360);
assert.equal(cmp.vendors.map((v) => v.vendorName).join(','), 'Beta Supplies,Alpha Traders,Gamma Partial');

const poDefault = poLinesFromInquiry(poInquiry, [
  { id: 'prod-wire', name: 'Copper Wire', hsn: '8544', purchasePrice: 130, taxPercent: 18 },
]);
assert.equal(poDefault.suggestedVendorName, 'Beta Supplies');
assert.equal(poDefault.appliedVendorName, 'Beta Supplies');
assert.deepEqual(
  poDefault.items.map(({ name, hsn, quantity, unit, rate, taxPercent, productId }) => ({ name, hsn, quantity, unit, rate, taxPercent, productId })),
  [
    { name: 'Copper Wire', hsn: '8544', quantity: 10, unit: 'm', rate: 100, taxPercent: 18, productId: 'prod-wire' },
    { name: 'Switch Box', hsn: '', quantity: 5, unit: 'pcs', rate: 200, taxPercent: 18, productId: undefined },
  ]
);

const poAlpha = poLinesFromInquiry(poInquiry, [], 'Alpha Traders');
assert.equal(poAlpha.appliedVendorName, 'Alpha Traders');
assert.deepEqual(poAlpha.items.map((it) => it.rate), [120, 250]);

// Numeric HSN from Excel normalizes to string in PO form items
const numericHsnInquiry = {
  id: 'inq-num-hsn',
  requisitionNumber: '7912346399',
  items: [{ id: 'nh1', itemName: 'Steel Structure', hsn: 7308, quantity: 5, unit: 'pcs' }],
  vendorQuotes: [],
};
const poNumHsn = poLinesFromInquiry(numericHsnInquiry, []);
assert.equal(typeof poNumHsn.items[0].hsn, 'string');
assert.equal(poNumHsn.items[0].hsn, '7308');

// browserApiFetch suppliers omits plaintext accountNumber and preserves branchName/upiId
const savedSup = await browserApiFetch('/api/suppliers', {
  method: 'POST',
  body: JSON.stringify({
    name: 'Test Metal Works',
    bankDetails: {
      accountHolderName: 'Test Metal Works',
      bankName: 'HDFC',
      branchName: 'Ankleshwar GIDC',
      accountNumber: '123456789012',
      routingCode: 'HDFC0001234',
      upiId: 'test@hdfcbank',
    },
  }),
});
assert.equal(savedSup.supplier.bankDetails.accountNumber, undefined);
assert.equal(savedSup.supplier.bankDetails.accountNumberMasked, '••••••••9012');
assert.equal(savedSup.supplier.bankDetails.branchName, 'Ankleshwar GIDC');
assert.equal(savedSup.supplier.bankDetails.upiId, 'test@hdfcbank');
const supList = await browserApiFetch('/api/suppliers');
assert.equal(supList[0].bankDetails.accountNumber, undefined);
assert.equal(supList[0].bankDetails.accountNumberMasked, '••••••••9012');

console.log('inquiries-test: all assertions passed');
