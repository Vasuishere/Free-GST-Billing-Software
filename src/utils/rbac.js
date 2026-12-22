export const APP_SECTIONS = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    description: 'Overview metrics, recent invoices, cash/bank balances, and shortcuts',
    views: ['dashboard'],
    defaultView: 'dashboard',
  },
  {
    id: 'sales',
    label: 'Sales & Invoices',
    description: 'Create and manage Tax Invoices, Sales list, and Credit Notes',
    views: ['new', 'invoices', 'creditnote'],
    defaultView: 'invoices',
    module: 'invoicing',
  },
  {
    id: 'quotations',
    label: 'Quotations & Recurring',
    description: 'Quotations, Pro Forma Invoices, and Recurring Invoices',
    views: ['quotation', 'proforma', 'recurring'],
    defaultView: 'quotation',
    module: 'invoicing',
  },
  {
    id: 'purchases',
    label: 'Purchases & Vendors',
    description: 'Purchase Bills, Purchase Orders, Debit Notes, and Vendors/Suppliers',
    views: ['purchases', 'purchase-orders', 'debit-notes', 'suppliers'],
    defaultView: 'purchases',
    module: 'purchases',
  },
  {
    id: 'inquiries',
    label: 'Inquiries',
    description: 'Material inquiries, requisition numbers, and vendor rate comparison',
    views: ['inquiries', '/enquiry/step-1-contact-details', '/enquiry/step-2-requirements', '/enquiry/step-3-review'],
    defaultView: 'inquiries',
    module: 'inquiries',
  },
  {
    id: 'inventory',
    label: 'Products Catalog',
    description: 'Add, edit, import, and manage products and services',
    views: ['inventory'],
    defaultView: 'inventory',
    module: 'inventory',
  },
  {
    id: 'warehouse',
    label: 'Warehouse & Stock Timeline',
    description: 'Live warehouse stock levels, adjustments, and detailed movement timeline',
    views: ['warehouse', 'inventoryTimeline'],
    defaultView: 'warehouse',
    module: 'inventory',
  },
  {
    id: 'clients',
    label: 'Clients',
    description: 'Client directory, billing/shipping addresses, dues, and statements',
    views: ['clients', 'vendors'],
    defaultView: 'clients',
    module: 'clients',
  },
  {
    id: 'receipts',
    label: 'Payments & Receipts',
    description: 'Payment receipts and collections tracking',
    views: ['receipts'],
    defaultView: 'receipts',
    module: 'receipts',
  },
  {
    id: 'expenses',
    label: 'Expenses',
    description: 'Business expenses and expense tracking',
    views: ['expenses'],
    defaultView: 'expenses',
    module: 'expenses',
  },
  {
    id: 'cashbook',
    label: 'Cash & Bank',
    description: 'Cash book, bank accounts, transfers, and ledgers',
    views: ['cashbook'],
    defaultView: 'cashbook',
    module: 'cashBook',
  },
  {
    id: 'reports',
    label: 'Reports',
    description: 'Sales, profit & loss, dues, and stock reports',
    views: ['reports'],
    defaultView: 'reports',
    module: 'reports',
  },
  {
    id: 'filing',
    label: 'GST Returns',
    description: 'GSTR-1 and GSTR-3B summaries and JSON exports',
    views: ['filing'],
    defaultView: 'filing',
    module: 'gstReturns',
  },
  {
    id: 'incometax',
    label: 'Income Tax',
    description: 'Income tax calculator and bank statement helper',
    views: ['incometax'],
    defaultView: 'incometax',
    module: 'incomeTax',
  },
  {
    id: 'settings',
    label: 'Settings (General)',
    description: 'Business details, invoice defaults, print, and backups (User Access remains admin-only)',
    views: ['settings'],
    defaultView: 'settings',
  },
  {
    id: 'support',
    label: 'Support & About',
    description: 'App version, user guide links, and support info',
    views: ['support'],
    defaultView: 'support',
  },
];

export const VALID_SECTION_IDS = new Set(APP_SECTIONS.map((s) => s.id));
const SECTION_BY_ID = new Map(APP_SECTIONS.map((s) => [s.id, s]));

const VIEW_TO_SECTION = {};
for (const section of APP_SECTIONS) {
  for (const v of section.views) {
    VIEW_TO_SECTION[v] = section.id;
  }
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function isPrimaryAdminEmail(email, primaryAdminEmail = '') {
  const clean = normalizeEmail(email);
  const primary = normalizeEmail(primaryAdminEmail);
  return Boolean(clean && primary && clean === primary);
}

export function normalizePermissions(permissions) {
  if (!Array.isArray(permissions)) return [];
  const seen = new Set();
  const out = [];
  for (const id of permissions) {
    const clean = String(id || '').trim();
    if (VALID_SECTION_IDS.has(clean) && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function sectionForInvoiceType(invoiceType) {
  const t = String(invoiceType || '').trim().toLowerCase();
  if (t === 'quotation' || t === 'proforma') return 'quotations';
  return 'sales';
}

export function sectionForView(view, { invoiceType = '' } = {}) {
  const v = String(view || '').trim();
  if (!v) return null;
  if (v === 'new' && invoiceType) return sectionForInvoiceType(invoiceType);
  return VIEW_TO_SECTION[v] || null;
}

export function isUserAdmin(authUser) {
  return Boolean(authUser?.isAdmin || isPrimaryAdminEmail(authUser?.email, authUser?.primaryAdminEmail));
}

export function canAccessSection(authUser, sectionId) {
  if (isUserAdmin(authUser)) return true;
  if (!sectionId) return false;
  return Array.isArray(authUser?.permissions) && authUser.permissions.includes(sectionId);
}

export function canAccessView(authUser, view, opts = {}) {
  if (isUserAdmin(authUser)) return true;
  const sectionId = sectionForView(view, opts);
  if (!sectionId) return false;
  return canAccessSection(authUser, sectionId);
}

export function firstAllowedView(authUser, enabledModules = null) {
  if (isUserAdmin(authUser)) return 'dashboard';
  const perms = normalizePermissions(authUser?.permissions);
  for (const section of APP_SECTIONS) {
    if (!perms.includes(section.id)) continue;
    if (section.module && enabledModules && enabledModules[section.module] === false) continue;
    return section.defaultView;
  }
  return null;
}

export function sectionMeta(sectionId) {
  return SECTION_BY_ID.get(sectionId) || null;
}
