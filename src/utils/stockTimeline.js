import { appliedStock, baseQty, isCancelledBill, trackedStock } from '../utils.js';
import { debitNoteStock, isActiveDebitNote } from './debitNotes.js';
import { findLineProduct } from './purchaseStock.js';

const invoiceTypeName = (type) => ({
  'tax-invoice': 'Invoice',
  'bill-of-supply': 'Bill of Supply',
  composition: 'Composition invoice',
  'credit-note': 'Credit Note',
  'delivery-challan': 'Delivery Challan',
}[type] || 'Sales document');

const SALES_STOCK_SIGN = {
  'tax-invoice': -1,
  'bill-of-supply': -1,
  composition: -1,
  'delivery-challan': -1,
  'credit-note': 1,
};

export function stockTimeline({
  products = [],
  bills = [],
  purchases = [],
  productions = [],
  debitNotes = [],
  adjustments = [],
} = {}) {
  const productById = new Map(products.map((product) => [product.id, product]));
  const rows = [];
  const add = (record, changes, type, reference, note = '', meta = {}) => {
    for (const [productId, quantity] of Object.entries(changes || {})) {
      const product = productById.get(productId);
      const amount = Number(quantity) || 0;
      if (!product || !amount) continue;
      rows.push({
        key: `${type}:${record.id}:${productId}`,
        date: record.date || record.invoiceDate || '',
        productId,
        product: product.name || '',
        unit: product.unit || 'Nos',
        quantity: amount,
        type,
        reference: reference || record.invoiceNumber || record.id || '',
        note,
        party: meta.party || '',
        partyRole: meta.partyRole || '',
        voucherNumber: meta.voucherNumber || '',
        docType: meta.docType || '',
        docId: record.id || '',
        invoiceType: meta.invoiceType || '',
      });
    }
  };

  for (const bill of bills) {
    const invType = bill.invoiceType || bill.data?.invoiceType || '';
    const typeName = invoiceTypeName(invType);
    const ref = bill.invoiceNumber || bill.data?.details?.invoiceNumber || bill.id;
    const clientName = bill.clientName || bill.data?.client?.name || bill.data?.clientName || '';
    const partyRole = invType === 'credit-note' ? 'From customer' : 'To customer';
    const applied = appliedStock(bill);
    add(bill, applied, typeName, ref, '', {
      party: clientName,
      partyRole,
      docType: 'bill',
      invoiceType: invType,
    });
    // Fallback for invoices whose items matched a product by name/barcode/materialId
    // without storing item.productId inside stockApplied.
    const fallbackSign = !isCancelledBill(bill) ? (SALES_STOCK_SIGN[invType || 'tax-invoice'] || 0) : 0;
    if (fallbackSign && Array.isArray(bill.data?.items) && bill.data.items.length) {
      const extraChanges = {};
      for (const item of bill.data.items) {
        if (invType === 'credit-note' && (item?.returnCondition ?? 'Good') !== 'Good') continue;
        const product = findLineProduct(products, item);
        const qty = baseQty(item);
        if (!product || !qty || applied[product.id]) continue;
        extraChanges[product.id] = Math.round(((extraChanges[product.id] || 0) + fallbackSign * qty) * 1000) / 1000;
      }
      if (Object.keys(extraChanges).length) {
        add(bill, extraChanges, typeName, ref, '', {
          party: clientName,
          partyRole,
          docType: 'bill',
          invoiceType: invType,
        });
      }
    }
  }
  for (const purchase of purchases) {
    if (purchase.kind === 'po' || String(purchase.paymentStatus || '').toLowerCase() === 'cancelled') continue;
    for (const [index, item] of (purchase.items || []).entries()) {
      const product = findLineProduct(products, item);
      const quantity = baseQty(item);
      if (!product || !quantity) continue;
      rows.push({
        key: `Purchase:${purchase.id}:${product.id}:${index}`,
        date: purchase.date || '',
        productId: product.id,
        product: product.name || '',
        unit: product.unit || 'Nos',
        quantity,
        type: 'Purchase',
        reference: purchase.invoiceNumber || purchase.id || '',
        note: purchase.supplierName || '',
        party: purchase.supplierName || '',
        partyRole: 'From supplier',
        voucherNumber: purchase.voucherNumber || '',
        docType: 'purchase',
        docId: purchase.id || '',
        invoiceType: '',
      });
    }
  }
  for (const production of productions) {
    add(production, production.stockApplied, 'Production', production.id, production.note || '', {
      partyRole: 'Internal',
      docType: 'production',
    });
  }
  for (const note of debitNotes) {
    if (!isActiveDebitNote(note)) continue;
    add(
      note,
      note.stockApplied || debitNoteStock(note, products),
      'Debit Note',
      note.dnNumber || note.number || note.invoiceNumber || note.id,
      note.reason || note.note || '',
      {
        party: note.supplierName || '',
        partyRole: 'To supplier',
        docType: 'debitNote',
      },
    );
  }
  for (const adjustment of adjustments) {
    add(
      adjustment,
      adjustment.stockApplied,
      'Stock Adjustment',
      adjustment.id,
      adjustment.note || adjustment.reason || '',
      {
        partyRole: 'Adjustment',
        docType: 'adjustment',
      },
    );
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
}

export function productTimelineSummary(rows = [], product = null) {
  let totalPurchased = 0;
  let totalSold = 0;
  let totalIn = 0;
  let totalOut = 0;
  for (const r of rows) {
    const q = Number(r.quantity) || 0;
    if (q > 0) totalIn += q;
    else totalOut += Math.abs(q);
    if (r.type === 'Purchase') totalPurchased += q;
    else if (r.docType === 'bill' && q < 0) totalSold += Math.abs(q);
  }
  const current = product ? trackedStock(product) : null;
  let cursor = current;
  const annotated = rows.map((r) => {
    if (cursor === null) return { ...r, balanceAfter: null };
    const balanceAfter = Math.round(cursor * 1000) / 1000;
    cursor = Math.round((cursor - (Number(r.quantity) || 0)) * 1000) / 1000;
    return { ...r, balanceAfter };
  });
  return {
    rows: annotated,
    totalPurchased: Math.round(totalPurchased * 1000) / 1000,
    totalSold: Math.round(totalSold * 1000) / 1000,
    totalIn: Math.round(totalIn * 1000) / 1000,
    totalOut: Math.round(totalOut * 1000) / 1000,
    openingEstimate: cursor === null ? null : Math.round(cursor * 1000) / 1000,
  };
}
