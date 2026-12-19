import { useEffect, useMemo, useState } from 'react';
import { Package, Search } from 'lucide-react';
import { getAllBills, getAllDebitNotes, getAllProducts, getAllProductions, getAllPurchases, getAllStockAdjustments } from '../store';
import { formatCurrency, trackedStock } from '../utils';
import { stockValueOf } from '../utils/products';
import { stockTimeline } from '../utils/stockTimeline';
import { toast } from './Toast';
import PageHeader from './PageHeader';
import TableExport from './TableExport';

function useInventoryData(includeHistory = false) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let active = true;
    const request = includeHistory
      ? Promise.all([
        getAllProducts(), getAllBills(), getAllPurchases(), getAllProductions(),
        getAllDebitNotes(), getAllStockAdjustments(),
      ]).then(([products, bills, purchases, productions, debitNotes, adjustments]) => ({
        products, bills, purchases, productions, debitNotes, adjustments,
      }))
      : getAllProducts().then((products) => ({ products }));
    request.then((result) => {
      if (active) setData(result);
    }).catch((error) => {
      if (active) toast(`Could not load inventory: ${error?.message || error}`, 'error');
    });
    return () => { active = false; };
  }, [includeHistory]);
  return data;
}

export function WarehouseView() {
  const data = useInventoryData();
  const [search, setSearch] = useState('');
  const rows = useMemo(() => (data?.products || [])
    .filter((product) => trackedStock(product) !== null
      && String(product.name || '').toLowerCase().includes(search.trim().toLowerCase()))
    .map((product) => {
      const quantity = trackedStock(product);
      return { product, quantity, ...stockValueOf(product, quantity) };
    })
    .sort((a, b) => String(a.product.name || '').localeCompare(String(b.product.name || ''))), [data, search]);
  const total = rows.reduce((sum, row) => sum + (row.quantity > 0 ? row.value : 0), 0);

  return (
    <div className="dashboard-container">
      <PageHeader title="Warehouse" subtitle="Current stock across your product catalog" />
      {!data ? <div className="glass-panel" style={{ padding: '1.25rem' }}>Loading warehouse…</div> : (
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <div className="table-header" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
            <div className="search-box" style={{ maxWidth: 360 }}>
              <Search size={16} className="search-icon" />
              <input className="search-input" aria-label="Search warehouse products" placeholder="Search products…"
                value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <TableExport title="Warehouse stock" filename="Warehouse-stock"
              headers={['Product', 'HSN/SAC', 'Unit', 'On hand', 'Rate', 'Stock value']}
              rows={rows.map(({ product, quantity, price, value }) => [product.name, product.hsn || '', product.unit || 'Nos', quantity, price, quantity > 0 ? value : 0])} />
          </div>
          {rows.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Product</th><th>HSN/SAC</th><th>Unit</th><th style={{ textAlign: 'right' }}>On hand</th><th style={{ textAlign: 'right' }}>Rate</th><th style={{ textAlign: 'right' }}>Stock value</th></tr></thead>
                <tbody>
                  {rows.map(({ product, quantity, price, value, atCost }) => (
                    <tr key={product.id}>
                      <td className="font-medium">{product.name}</td><td>{product.hsn || '—'}</td><td>{product.unit || 'Nos'}</td>
                      <td style={{ textAlign: 'right', color: quantity < 0 ? 'var(--danger)' : undefined }}>{quantity}</td>
                      <td style={{ textAlign: 'right' }}>{formatCurrency(price)}{atCost ? '' : ' *'}</td>
                      <td style={{ textAlign: 'right' }}>{quantity > 0 ? formatCurrency(value) : '—'}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}><td colSpan={5}>Total stock value</td><td style={{ textAlign: 'right' }}>{formatCurrency(total)}</td></tr>
                </tbody>
              </table>
            </div>
          ) : <div className="empty-state"><Package size={40} /><p>No stock-tracked products match.</p></div>}
          <p className="text-muted" style={{ fontSize: '0.75rem', marginBottom: 0 }}>
            Valued at purchase price; * indicates the purchase price is missing, so selling price is shown. Products with untracked stock and services are omitted.
          </p>
        </div>
      )}
    </div>
  );
}

export function InventoryTimelineView() {
  const data = useInventoryData(true);
  const [search, setSearch] = useState('');
  const rows = useMemo(() => stockTimeline(data || {}).filter((row) => {
    const query = search.trim().toLowerCase();
    return !query || [row.product, row.type, row.reference, row.note].some((value) => String(value || '').toLowerCase().includes(query));
  }), [data, search]);

  return (
    <div className="dashboard-container">
      <PageHeader title="Inventory Timeline" subtitle="Dated stock movements from purchases, sales, returns, production and adjustments" />
      {!data ? <div className="glass-panel" style={{ padding: '1.25rem' }}>Loading stock timeline…</div> : (
        <div className="glass-panel" style={{ padding: '1rem' }}>
          <div className="table-header" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
            <div className="search-box" style={{ maxWidth: 360 }}>
              <Search size={16} className="search-icon" />
              <input className="search-input" aria-label="Search inventory timeline" placeholder="Search product, type or reference…"
                value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <TableExport title="Inventory timeline" filename="Inventory-timeline"
              headers={['Date', 'Product', 'Movement', 'Quantity', 'Reference', 'Note']}
              rows={rows.map((row) => [row.date, row.product, row.type, row.quantity, row.reference, row.note])} />
          </div>
          {rows.length ? (
            <div className="table-scroll">
              <table className="data-table">
                <thead><tr><th>Date</th><th>Product</th><th>Movement</th><th style={{ textAlign: 'right' }}>Quantity</th><th>Reference</th><th>Note</th></tr></thead>
                <tbody>{rows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.date || 'Undated'}</td><td className="font-medium">{row.product}</td><td>{row.type}</td>
                    <td style={{ textAlign: 'right', color: row.quantity > 0 ? 'var(--success)' : 'var(--danger)' }}>
                      {row.quantity > 0 ? '+' : ''}{row.quantity} {row.unit}
                    </td>
                    <td>{row.reference || '—'}</td><td>{row.note || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <div className="empty-state"><Package size={40} /><p>No stock movements found.</p></div>}
        </div>
      )}
    </div>
  );
}
