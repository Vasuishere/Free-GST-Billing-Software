const VIEW_PATHS = {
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

const PATH_VIEWS = new Map(
  Object.entries(VIEW_PATHS).map(([view, path]) => [path, view])
);

const LEGACY_PATHS = new Map([
  ['/', 'dashboard'],
  ['/new', 'new'],
  ['/inventory', 'inventory'],
  ['/cashbook', 'cashbook'],
  ['/filing', 'filing'],
  ['/incometax', 'incometax'],
  ['/enquiry', 'inquiries'],
]);

const INVOICE_EDITOR_BASES = {
  quotation: '/quotation',
  proforma: '/pro-forma-invoice',
  'tax-invoice': '/invoices',
};

const EDITOR_TYPES_BY_BASE = Object.fromEntries(
  Object.entries(INVOICE_EDITOR_BASES).map(([type, base]) => [base, type])
);

export function invoiceEditorPath(type, id = null) {
  const base = INVOICE_EDITOR_BASES[type];
  if (!base) return VIEW_PATHS.new;
  const segment = id == null || String(id) === '' ? 'new' : encodeURIComponent(String(id));
  return `${base}/${segment}`;
}

export function invoiceEditorFromPath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const match = /^(\/quotation|\/pro-forma-invoice|\/invoices)\/([^/]+)$/.exec(path);
  if (!match) return null;
  let segment;
  try { segment = decodeURIComponent(match[2]); } catch { return null; }
  const type = EDITOR_TYPES_BY_BASE[match[1]];
  if (segment === 'new') return { type, id: null };
  return segment ? { type, id: segment } : null;
}

export function pathForView(view) {
  return VIEW_PATHS[view] || null;
}

export function viewForPath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PATH_VIEWS.get(path) || LEGACY_PATHS.get(path) || (invoiceEditorFromPath(path) ? 'new' : null);
}
