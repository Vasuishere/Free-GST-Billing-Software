import assert from 'node:assert/strict';
import { buildInquiryTemplateXlsx, parseInquiryXlsx, INQUIRY_TEMPLATE_COLUMNS } from '../src/utils/inquiryExcel.js';
import { buildXlsx } from '../src/utils/xlsx.js';
import { readXlsx } from '../src/utils/xlsxRead.js';

// 1. Template generates a valid multi-sheet .xlsx with inquiry-only fields
const tplBytes = buildInquiryTemplateXlsx();
const sheets = readXlsx(tplBytes);
assert.equal(sheets.length, 2);
assert.equal(sheets[0].name, 'Bulk Inquiry');
assert.equal(sheets[1].name, 'Instructions');
assert.deepEqual(sheets[0].rows[0], INQUIRY_TEMPLATE_COLUMNS);
assert.deepEqual(INQUIRY_TEMPLATE_COLUMNS, [
  'Date (YYYY-MM-DD)',
  'Requested By',
  'Item Name *',
  'Quantity *',
  'Unit',
  'Item Type',
  'Brand Name',
  'HSN / SAC *',
]);

// 2. Round-trip parse the sample template with auto-generated Requisition No.
const sampleParsed = parseInquiryXlsx(tplBytes, { fallbackRequisitionNumber: '7381654321' });
assert.equal(sampleParsed.errors.length, 0);
assert.equal(sampleParsed.inquiries.length, 1);
assert.equal(sampleParsed.inquiries[0].requisitionNumber, '7381654321');
assert.equal(sampleParsed.itemCount, 2);
assert.deepEqual(sampleParsed.inquiries[0].vendorQuotes, []);

// 3. Bulk 35-item import + custom unit + missing Item Name / missing HSN errors reported cleanly
const bulkRows = [INQUIRY_TEMPLATE_COLUMNS];
for (let i = 1; i <= 35; i++) {
  bulkRows.push([
    '2026-12-19', 'Go Rapid Solutions', `Item ${i}`, i * 2, i === 1 ? 'roll' : 'pcs',
    i % 2 === 0 ? 'Branded' : 'Generic', i % 2 === 0 ? 'BrandX' : '', '8544',
  ]);
}
bulkRows.push(['2026-12-19', 'Go Rapid Solutions', '', 5, 'pcs', 'Generic', '', '8544']);
bulkRows.push(['2026-12-19', 'Go Rapid Solutions', 'No HSN Item', 5, 'pcs', 'Generic', '', '']);
const bulkBytes = buildXlsx(bulkRows, 'Bulk Inquiry');
const bulkParsed = parseInquiryXlsx(bulkBytes, { fallbackRequisitionNumber: '1234567890' });
assert.equal(bulkParsed.inquiries.length, 1);
assert.equal(bulkParsed.inquiries[0].requisitionNumber, '1234567890');
assert.equal(bulkParsed.itemCount, 35);
assert.equal(bulkParsed.inquiries[0].items[0].customUnit, 'roll');
assert.equal(bulkParsed.errors.length, 2);
assert.match(bulkParsed.errors[0], /Item Name is required/);
assert.match(bulkParsed.errors[1], /HSN \/ SAC is required/);

console.log('inquiry-excel-test: all assertions passed');
