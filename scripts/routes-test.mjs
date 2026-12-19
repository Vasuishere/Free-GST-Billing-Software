import assert from 'node:assert/strict';
import { invoiceEditorFromPath, invoiceEditorPath, pathForView, viewForPath } from '../src/utils/routes.js';

const pages = {
  dashboard: '/dashboard',
  new: '/new-invoice',
  invoices: '/invoices',
  creditnote: '/credit-note',
  quotation: '/quotation',
  proforma: '/pro-forma-invoice',
  clients: '/clients',
  vendors: '/vendors',
  inventory: '/products',
  warehouse: '/warehouse',
  inventoryTimeline: '/inventory/timeline',
  expenses: '/expenses',
  purchases: '/purchases',
  'purchase-orders': '/purchase-orders',
  'debit-notes': '/debit-notes',
  suppliers: '/suppliers',
  inquiries: '/inquiries',
  recurring: '/recurring',
  receipts: '/receipts',
  cashbook: '/cash-book',
  reports: '/reports',
  filing: '/gst-returns',
  incometax: '/income-tax',
  settings: '/settings',
  support: '/support',
  '/enquiry/step-1-contact-details': '/enquiry/step-1-contact-details',
  '/enquiry/step-2-requirements': '/enquiry/step-2-requirements',
  '/enquiry/step-3-review': '/enquiry/step-3-review',
};

for (const [view, slug] of Object.entries(pages)) {
  assert.equal(pathForView(view), slug);
  assert.equal(viewForPath(slug), view);
}

assert.equal(viewForPath('/products/'), 'inventory');
assert.equal(viewForPath('/'), 'dashboard');
for (const [type, listPath] of [['quotation', '/quotation'], ['proforma', '/pro-forma-invoice'], ['tax-invoice', '/invoices']]) {
  const editorPath = invoiceEditorPath(type);
  assert.equal(editorPath, `${listPath}/new`);
  assert.equal(viewForPath(editorPath), 'new');
  assert.deepEqual(invoiceEditorFromPath(editorPath), { type, id: null });
  assert.equal(invoiceEditorPath(type, 'bill-123'), `${listPath}/bill-123`);
  assert.equal(viewForPath(`${listPath}/bill-123`), 'new');
  assert.deepEqual(invoiceEditorFromPath(`${listPath}/bill-123`), { type, id: 'bill-123' });
}
const numberedQuotationPath = invoiceEditorPath('quotation', 'QUO/2026-27/0004');
assert.equal(numberedQuotationPath, '/quotation/QUO%2F2026-27%2F0004');
assert.deepEqual(invoiceEditorFromPath(numberedQuotationPath), { type: 'quotation', id: 'QUO/2026-27/0004' });
assert.equal(viewForPath('/not-a-page'), null);
assert.equal(pathForView('unknown'), null);

console.log('routes-test: all assertions passed');
