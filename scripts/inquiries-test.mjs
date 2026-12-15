import assert from 'node:assert/strict';
import {
  COMMON_UNITS,
  CUSTOM_UNIT_VALUE,
  createEmptyInquiryItem,
  effectiveUnitOf,
  validateInquiryItems,
  formatRequisitionNumber,
  buildUniqueRequisitionNumber,
} from '../src/utils/inquiries.js';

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

// 6. IRN formatting and uniqueness guarantee
assert.equal(formatRequisitionNumber('2026-12-05', 1), 'IRN-20261205-0001');
assert.equal(formatRequisitionNumber('2026-12-05', 42), 'IRN-20261205-0042');

const existing = new Set(['IRN-20261205-0001', 'IRN-20261205-0002']);
assert.equal(buildUniqueRequisitionNumber('2026-12-05', 1, existing), 'IRN-20261205-0003');

console.log('inquiries-test: all assertions passed');
