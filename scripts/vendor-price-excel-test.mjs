import assert from 'node:assert/strict';
import {
  VENDOR_PRICE_TEMPLATE_COLUMNS,
  buildVendorPriceTemplateXlsx,
  parseVendorPriceXlsx,
} from '../src/utils/vendorPriceExcel.js';
import { buildXlsx } from '../src/utils/xlsx.js';
import { readXlsx } from '../src/utils/xlsxRead.js';

const inquiry = {
  id: 'inq-1',
  requisitionNumber: '7912346301',
  items: [
    { id: 'it-wire', itemName: 'Copper Wire 2.5 sqmm', quantity: 100, unit: 'm', brandName: 'Polycab', hsn: '8544' },
    { id: 'it-bolt', itemName: 'MS Hex Bolt M10', quantity: 250, unit: 'pcs', brandName: '', hsn: '7318' },
  ],
};

// 1. Template pre-fills inquiry items and has both sheets
const tplBytes = buildVendorPriceTemplateXlsx(inquiry);
const sheets = readXlsx(tplBytes);
assert.equal(sheets.length, 2);
assert.equal(sheets[0].name, 'Vendor Prices');
assert.equal(sheets[1].name, 'Instructions');
assert.deepEqual(sheets[0].rows[0], VENDOR_PRICE_TEMPLATE_COLUMNS);
assert.equal(sheets[0].rows[1][0], 'Copper Wire 2.5 sqmm');
assert.equal(sheets[0].rows[2][0], 'MS Hex Bolt M10');

// 2. Upload Vendor A with % and Fixed discounts
const vendorARows = [
  VENDOR_PRICE_TEMPLATE_COLUMNS,
  ['Copper Wire 2.5 sqmm', 100, 'm', 'Polycab', '8544', 'Alpha Traders', 50, 10, '%', 18],
  ['MS Hex Bolt M10', 250, 'pcs', '', '7318', 'Alpha Traders', 12, 2, 'Fixed', 18],
];
const parsedA = parseVendorPriceXlsx(buildXlsx(vendorARows, 'Vendor Prices'), inquiry);
assert.equal(parsedA.errors.length, 0);
assert.equal(parsedA.quotes.length, 1);
assert.equal(parsedA.quotes[0].vendorName, 'Alpha Traders');
assert.equal(parsedA.quotes[0].items[0].rate, 45); // 50 - 10%
assert.equal(parsedA.quotes[0].items[1].rate, 10); // 12 - 2 fixed

// 3. Upload Vendor B with different prices (unquoted second item skipped)
const vendorBRows = [
  VENDOR_PRICE_TEMPLATE_COLUMNS,
  ['Copper Wire 2.5 sqmm', 100, 'm', 'Polycab', '8544', 'Beta Cables', 44, 0, '%', 18],
  ['MS Hex Bolt M10', 250, 'pcs', '', '7318', 'Beta Cables', '', '', '%', ''],
];
const parsedB = parseVendorPriceXlsx(buildXlsx(vendorBRows, 'Vendor Prices'), inquiry);
assert.equal(parsedB.errors.length, 0);
assert.equal(parsedB.quotes.length, 1);
assert.equal(parsedB.quotes[0].vendorName, 'Beta Cables');
assert.equal(parsedB.quotes[0].items.length, 1);
assert.equal(parsedB.quotes[0].items[0].rate, 44);

// 4. Error reporting for missing vendor name, unknown item, invalid GST, invalid/negative discount
const badRows = [
  VENDOR_PRICE_TEMPLATE_COLUMNS,
  ['Copper Wire 2.5 sqmm', 100, 'm', 'Polycab', '8544', '', 40, 0, '%', 18],
  ['Unknown Item', 10, 'pcs', '', '9999', 'Gamma', 10, 0, '%', 18],
  ['MS Hex Bolt M10', 250, 'pcs', '', '7318', 'Gamma', 10, 0, '%', 150],
  ['MS Hex Bolt M10', 250, 'pcs', '', '7318', 'Gamma', 10, -5, '%', 18],
  ['MS Hex Bolt M10', 250, 'pcs', '', '7318', 'Gamma', 10, 'abc', '%', 18],
];
const parsedBad = parseVendorPriceXlsx(buildXlsx(badRows, 'Vendor Prices'), inquiry);
assert.equal(parsedBad.quotes.length, 0);
assert.equal(parsedBad.errors.length, 5);
assert.match(parsedBad.errors[0], /Vendor Name is required/);
assert.match(parsedBad.errors[1], /does not match this inquiry/);
assert.match(parsedBad.errors[2], /GST % must be a number from 0 to 100/);
assert.match(parsedBad.errors[3], /Discount Value must be a valid non-negative number/);
assert.match(parsedBad.errors[4], /Discount Value must be a valid non-negative number/);

// 5. Repeated item name + HSN with different brands preserves distinct identities and rejects ambiguity
const dupInquiry = {
  id: 'inq-dup',
  requisitionNumber: '7912346302',
  items: [
    { id: 'it-polycab', itemName: 'Copper Wire 2.5 sqmm', quantity: 100, unit: 'm', brandName: 'Polycab', hsn: '8544' },
    { id: 'it-havells', itemName: 'Copper Wire 2.5 sqmm', quantity: 100, unit: 'm', brandName: 'Havells', hsn: '8544' },
  ],
};
const dupTpl = readXlsx(buildVendorPriceTemplateXlsx(dupInquiry));
assert.equal(dupTpl[0].rows[1][10], 'it-polycab');
assert.equal(dupTpl[0].rows[2][10], 'it-havells');

const byBrandWithoutId = [
  VENDOR_PRICE_TEMPLATE_COLUMNS.slice(0, 10),
  ['Copper Wire 2.5 sqmm', 100, 'm', 'Polycab', '8544', 'Alpha Traders', 50, '', '%', 18],
  ['Copper Wire 2.5 sqmm', 100, 'm', 'Havells', '8544', 'Alpha Traders', 60, '', '%', 18],
];
const parsedByBrand = parseVendorPriceXlsx(buildXlsx(byBrandWithoutId, 'Vendor Prices'), dupInquiry);
assert.equal(parsedByBrand.errors.length, 0);
assert.equal(parsedByBrand.quotes[0].items.length, 2);
assert.deepEqual(
  parsedByBrand.quotes[0].items.map((x) => [x.itemId, x.rate]),
  [['it-polycab', 50], ['it-havells', 60]],
);

const ambiguousWithoutBrand = [
  VENDOR_PRICE_TEMPLATE_COLUMNS.slice(0, 10),
  ['Copper Wire 2.5 sqmm', 100, 'm', '', '8544', 'Alpha Traders', 50, '', '%', 18],
];
const parsedAmb = parseVendorPriceXlsx(buildXlsx(ambiguousWithoutBrand, 'Vendor Prices'), dupInquiry);
assert.equal(parsedAmb.quotes.length, 0);
assert.equal(parsedAmb.errors.length, 1);
assert.match(parsedAmb.errors[0], /matches multiple inquiry items/);

console.log('vendor-price-excel-test: all assertions passed');
