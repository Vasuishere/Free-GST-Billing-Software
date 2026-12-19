import { appliedStock, baseQty } from '../utils.js';
import { debitNoteStock, isActiveDebitNote } from './debitNotes.js';
import { findLineProduct } from './purchaseStock.js';

const invoiceTypeName = (type) => ({
  'tax-invoice': 'Invoice',
  'bill-of-supply': 'Bill of Supply',
  composition: 'Composition invoice',
  'credit-note': 'Credit Note',
  'delivery-challan': 'Delivery Challan',
}[type] || 'Sales document');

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
  const add = (record, changes, type, reference, note = '') => {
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
      });
    }
  };

  for (const bill of bills) {
    add(bill, appliedStock(bill), invoiceTypeName(bill.invoiceType || bill.data?.invoiceType),
      bill.invoiceNumber || bill.data?.details?.invoiceNumber || bill.id);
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
      });
    }
  }
  for (const production of productions) {
    add(production, production.stockApplied, 'Production', production.id, production.note);
  }
  for (const note of debitNotes) {
    if (!isActiveDebitNote(note)) continue;
    add(note, note.stockApplied || debitNoteStock(note, products), 'Debit Note',
      note.dnNumber || note.number || note.invoiceNumber || note.id, note.reason || note.note);
  }
  for (const adjustment of adjustments) {
    add(adjustment, adjustment.stockApplied, 'Stock Adjustment',
      adjustment.id, adjustment.note || adjustment.reason || '');
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key));
}
