const VIEW_PATHS = {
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

export function pathForView(view) {
  return VIEW_PATHS[view] || null;
}

export function viewForPath(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PATH_VIEWS.get(path) || LEGACY_PATHS.get(path) || null;
}
