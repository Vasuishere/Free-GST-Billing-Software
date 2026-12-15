import assert from 'node:assert/strict';
import { pathForView, viewForPath } from '../src/utils/routes.js';

const pages = {
  dashboard: '/dashboard',
  new: '/new-invoice',
  clients: '/clients',
  vendors: '/vendors',
  inventory: '/products',
  expenses: '/expenses',
  purchases: '/purchases',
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
assert.equal(viewForPath('/not-a-page'), null);
assert.equal(pathForView('unknown'), null);

console.log('routes-test: all assertions passed');
