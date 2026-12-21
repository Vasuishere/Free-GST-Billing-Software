import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Edit3, History, Package, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import {
  getAllBills,
  getAllDebitNotes,
  getAllProducts,
  getAllProductions,
  getAllPurchases,
  getAllStockAdjustments,
  getProfile,
  getStockAlertSettings,
} from '../store';
import { formatCurrency, getAllUnits, isServiceProduct, trackedStock } from '../utils';
import { materialIdForProduct } from '../utils/materialId';
import { stockValueOf } from '../utils/products';
import { productTimelineSummary, stockTimeline } from '../utils/stockTimeline';
import PageHeader, { BarButton } from './PageHeader';
import ProductFormModal from './ProductFormModal';
import { StockAdjustModal } from './StockFields';
import TableExport from './TableExport';
import { toast } from './Toast';

function formatShortDate(iso) {
  if (!iso) return 'Undated';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function useInventoryData(includeHistory = false) {
  const [data, setData] = useState(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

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
  }, [includeHistory, reloadTick]);

  return { data, reload };
}

export function WarehouseView({ onOpenTimeline, onOpenProducts }) {
  const { data, reload } = useInventoryData(false);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState('all');
  const [editingProduct, setEditingProduct] = useState(null);
  const [addingProduct, setAddingProduct] = useState(false);
  const [adjustingProduct, setAdjustingProduct] = useState(null);
  const [profileCountry, setProfileCountry] = useState('India');
  const [stockAlerts, setStockAlerts] = useState({ enabled: true, threshold: 5 });

  useEffect(() => {
    getProfile().then((p) => { if (p?.country) setProfileCountry(p.country); }).catch(() => {});
    getStockAlertSettings().then((s) => {
      if (s) setStockAlerts({ enabled: s.enabled !== false, threshold: Number(s.threshold ?? 5) || 0 });
    }).catch(() => {});
  }, []);

  const alertsEnabled = stockAlerts.enabled !== false;
  const threshold = Number(stockAlerts.threshold ?? 5) || 0;

  const goods = useMemo(
    () => (data?.products || []).filter((product) => !isServiceProduct(product)),
    [data],
  );

  const summary = useMemo(() => {
    let totalUnits = 0;
    let totalValue = 0;
    let lowOrOut = 0;
    let outOfStock = 0;
    let untracked = 0;
    for (const product of goods) {
      const stock = trackedStock(product);
      if (stock === null) {
        untracked += 1;
        continue;
      }
      if (stock > 0) totalUnits += stock;
      if (stock <= 0) outOfStock += 1;
      if (stock <= 0 || (alertsEnabled && stock <= threshold)) lowOrOut += 1;
      totalValue += stockValueOf(product, Math.max(stock, 0)).value;
    }
    return {
      totalProducts: goods.length,
      totalUnits: Math.round(totalUnits * 1000) / 1000,
      lowOrOut,
      outOfStock,
      untracked,
      totalValue,
    };
  }, [goods, alertsEnabled, threshold]);

  const activeFilter = !alertsEnabled && stockFilter === 'low' ? 'all' : stockFilter;

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return goods
      .filter((product) => {
        if (q) {
          const hay = [
            product.name,
            product.hsn,
            product.brand,
            product.category,
            materialIdForProduct(product),
          ].some((v) => String(v || '').toLowerCase().includes(q));
          if (!hay) return false;
        }
        const stock = trackedStock(product);
        if (activeFilter === 'in_stock') return stock !== null && stock > (alertsEnabled ? threshold : 0);
        if (activeFilter === 'low') return alertsEnabled && stock !== null && stock > 0 && stock <= threshold;
        if (activeFilter === 'out') return stock !== null && stock <= 0;
        if (activeFilter === 'untracked') return stock === null;
        return true;
      })
      .map((product) => {
        const stock = trackedStock(product);
        const valuation = stockValueOf(product, stock !== null ? Math.max(stock, 0) : 0);
        return { product, stock, ...valuation };
      });
  }, [goods, search, activeFilter, alertsEnabled, threshold]);

  const visibleValue = rows.reduce((sum, row) => sum + row.value, 0);

  return (
    <div className="dashboard-container">
      <PageHeader
        title="Warehouse Stock"
        subtitle="Real-time stock levels, inventory valuation, quick product edits, and stock adjustments"
        secondary={<>
          {onOpenProducts && (
            <BarButton icon={Package} label="Products Catalog" onClick={onOpenProducts} title="Open full Products & Services catalog" />
          )}
          {onOpenTimeline && (
            <BarButton icon={History} label="Stock Timeline" onClick={() => onOpenTimeline('')} title="Open full purchase & sales timeline" />
          )}
        </>}
        primary={(
          <button type="button" className="btn btn-primary" onClick={() => setAddingProduct(true)}>
            <Plus size={18} /> Add Product
          </button>
        )}
      />

      {(addingProduct || editingProduct) && (
        <ProductFormModal
          key={editingProduct?.id || 'new'}
          product={editingProduct}
          products={data?.products || []}
          units={getAllUnits()}
          profileCountry={profileCountry}
          onClose={() => { setAddingProduct(false); setEditingProduct(null); }}
          onSaved={() => { setAddingProduct(false); setEditingProduct(null); reload(); }}
        />
      )}
      {adjustingProduct && (
        <StockAdjustModal
          product={adjustingProduct}
          onClose={() => setAdjustingProduct(null)}
          onSaved={() => { setAdjustingProduct(null); reload(); }}
        />
      )}

      {!data ? <div className="glass-panel" style={{ padding: '1.25rem' }}>Loading warehouse stock…</div> : (
        <>
          <div className="metrics-grid" style={{ marginBottom: '1rem' }}>
            <div className="metric-card">
              <div className="metric-label">Goods in Warehouse</div>
              <div className="metric-value">{summary.totalProducts}</div>
              <div className="metric-sub">{summary.untracked ? `${summary.untracked} without opening stock` : 'All stock counted'}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Total Stock Units</div>
              <div className="metric-value">{summary.totalUnits}</div>
              <div className="metric-sub">Across all tracked goods</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">{alertsEnabled ? 'Low / Out of Stock' : 'Out of Stock'}</div>
              <div className="metric-value" style={{ color: (alertsEnabled ? summary.lowOrOut : summary.outOfStock) ? '#dc2626' : undefined }}>
                {alertsEnabled ? summary.lowOrOut : summary.outOfStock}
              </div>
              <div className="metric-sub">{alertsEnabled ? `Threshold: ≤ ${threshold}` : 'Stock alerts disabled'}</div>
            </div>
            <div className="metric-card">
              <div className="metric-label">Stock Valuation</div>
              <div className="metric-value">{formatCurrency(summary.totalValue)}</div>
              <div className="metric-sub">Cost / selling estimate</div>
            </div>
          </div>

          <div className="glass-panel" style={{ padding: '1rem' }}>
            <div className="table-header" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
              <div className="search-box" style={{ maxWidth: 340, flex: '1 1 240px' }}>
                <Search size={16} className="search-icon" />
                <input
                  className="search-input"
                  aria-label="Search warehouse stock"
                  placeholder="Search product, HSN, material ID, brand…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search && (
                  <button type="button" className="icon-btn" onClick={() => setSearch('')} aria-label="Clear search">
                    <X size={14} />
                  </button>
                )}
              </div>
              <select
                className="form-input"
                aria-label="Filter warehouse stock status"
                value={activeFilter}
                onChange={(event) => setStockFilter(event.target.value)}
                style={{ width: 'auto', minWidth: 165 }}
              >
                <option value="all">All goods ({goods.length})</option>
                <option value="in_stock">Healthy stock</option>
                {alertsEnabled && <option value="low">Low stock (≤ {threshold})</option>}
                <option value="out">Out of stock (0)</option>
                <option value="untracked">Stock not counted</option>
              </select>
              <TableExport
                title="Warehouse stock"
                filename="Warehouse-stock"
                headers={['Product', 'Material ID', 'HSN/SAC', 'Unit', 'Current Stock', 'Purchase Cost', 'Stock Value']}
                rows={rows.map(({ product, stock, price, value }) => [
                  product.name,
                  materialIdForProduct(product),
                  product.hsn || '',
                  product.unit || 'Nos',
                  stock === null ? 'Not counted' : stock,
                  price,
                  value,
                ])}
              />
            </div>

            {rows.length ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>HSN/SAC</th>
                      <th>Current Stock</th>
                      <th style={{ textAlign: 'right' }}>Unit Cost</th>
                      <th style={{ textAlign: 'right' }}>Stock Value</th>
                      <th className="col-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ product, stock, price, value, atCost }) => {
                      const unit = product.unit || 'Nos';
                      return (
                        <tr key={product.id}>
                          <td>
                            <button
                              type="button"
                              className="link-btn font-medium"
                              style={{ textAlign: 'left', padding: 0 }}
                              onClick={() => setEditingProduct(product)}
                              title="Edit product details"
                            >
                              {product.name}
                            </button>
                            <div className="text-muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
                              ID: {materialIdForProduct(product)}
                              {product.brand ? ` · ${product.brand}` : ''}
                              {product.category ? ` · ${product.category}` : ''}
                            </div>
                          </td>
                          <td>{product.hsn || '—'}</td>
                          <td>
                            {stock === null ? (
                              <span className="badge" style={{ background: 'var(--bg-secondary)', color: 'var(--text-muted)' }}>
                                Not counted
                              </span>
                            ) : stock <= 0 ? (
                              <span style={{ color: '#dc2626', fontWeight: 700 }}>Out of Stock ({stock} {unit})</span>
                            ) : alertsEnabled && stock <= threshold ? (
                              <span style={{ color: '#d97706', fontWeight: 700 }}>{stock} {unit} (Low)</span>
                            ) : (
                              <span style={{ color: 'var(--success)', fontWeight: 600 }}>{stock} {unit}</span>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {formatCurrency(price)}
                            {!atCost && <span className="text-muted" title="Estimated at selling price"> *</span>}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatCurrency(value)}</td>
                          <td className="col-center">
                            <div className="table-actions" style={{ justifyContent: 'center', gap: '0.35rem', flexWrap: 'nowrap' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setEditingProduct(product)}
                                title={`Edit ${product.name}`}
                                aria-label={`Edit ${product.name}`}
                              >
                                <Edit3 size={14} /> Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setAdjustingProduct(product)}
                                title={`Adjust stock of ${product.name}`}
                                aria-label={`Adjust stock of ${product.name}`}
                              >
                                <SlidersHorizontal size={14} /> Stock
                              </button>
                              {onOpenTimeline && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => onOpenTimeline(product.id)}
                                  title={`View purchase & sales history for ${product.name}`}
                                  aria-label={`Timeline for ${product.name}`}
                                >
                                  <History size={14} /> Timeline
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} className="font-medium">Total stock value ({rows.length} items)</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{formatCurrency(visibleValue)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <Package size={40} />
                <p>No matching products in the warehouse.</p>
                <button type="button" className="btn btn-primary" onClick={() => setAddingProduct(true)}>
                  <Plus size={16} /> Add Product
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function InventoryTimelineView({
  initialProductId = '',
  onSelectProduct,
  onOpenInvoice,
  onOpenPurchases,
  onOpenWarehouse,
}) {
  const { data, reload } = useInventoryData(true);
  const [localProductId, setLocalProductId] = useState(() => {
    if (initialProductId) return initialProductId;
    try { return new URLSearchParams(window.location.search).get('product') || ''; } catch { return ''; }
  });
  const selectedProductId = onSelectProduct ? (initialProductId || '') : localProductId;
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [editingProduct, setEditingProduct] = useState(null);
  const [adjustingProduct, setAdjustingProduct] = useState(null);
  const [profileCountry, setProfileCountry] = useState('India');

  useEffect(() => {
    getProfile().then((p) => { if (p?.country) setProfileCountry(p.country); }).catch(() => {});
  }, []);

  const chooseProduct = useCallback((productId) => {
    if (onSelectProduct) onSelectProduct(productId);
    else setLocalProductId(productId);
    try {
      const url = new URL(window.location.href);
      if (productId) url.searchParams.set('product', productId);
      else url.searchParams.delete('product');
      window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    } catch { /* ignore */ }
  }, [onSelectProduct]);

  const products = useMemo(
    () => [...(data?.products || [])].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))),
    [data],
  );
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const selectedProduct = selectedProductId ? productById.get(selectedProductId) || null : null;
  const effectiveProductId = selectedProduct ? selectedProduct.id : '';

  useEffect(() => {
    if (!data || !selectedProductId || selectedProduct) return;
    const t = setTimeout(() => chooseProduct(''), 0);
    return () => clearTimeout(t);
  }, [data, selectedProductId, selectedProduct, chooseProduct]);

  const billById = useMemo(() => new Map((data?.bills || []).map((b) => [b.id, b])), [data]);
  const purchaseById = useMemo(() => new Map((data?.purchases || []).map((p) => [p.id, p])), [data]);

  const allRows = useMemo(() => stockTimeline(data || {}), [data]);

  const productRows = useMemo(
    () => (effectiveProductId ? allRows.filter((row) => row.productId === effectiveProductId) : allRows),
    [allRows, effectiveProductId],
  );

  const summary = useMemo(
    () => (selectedProduct ? productTimelineSummary(productRows, selectedProduct) : null),
    [productRows, selectedProduct],
  );

  const displayRows = useMemo(() => {
    const baseRows = summary ? summary.rows : productRows;
    const query = search.trim().toLowerCase();
    return baseRows.filter((row) => {
      if (typeFilter === 'purchases' && row.type !== 'Purchase') return false;
      if (typeFilter === 'sales' && !(row.docType === 'bill' && row.type !== 'Credit Note')) return false;
      if (typeFilter === 'returns' && row.type !== 'Credit Note' && row.type !== 'Debit Note') return false;
      if (typeFilter === 'other' && row.docType !== 'adjustment' && row.docType !== 'production') return false;
      if (!query) return true;
      return [
        row.product,
        row.type,
        row.party,
        row.reference,
        row.voucherNumber,
        row.note,
      ].some((value) => String(value || '').toLowerCase().includes(query));
    });
  }, [summary, productRows, typeFilter, search]);

  const openDocument = (row) => {
    if (row.docType === 'bill' && onOpenInvoice) {
      const bill = billById.get(row.docId);
      if (bill) { onOpenInvoice(bill); return; }
    }
    if (row.docType === 'purchase' && onOpenPurchases) {
      const purchase = purchaseById.get(row.docId);
      if (purchase) onOpenPurchases(purchase);
    }
  };

  const selectedStock = selectedProduct ? trackedStock(selectedProduct) : null;

  return (
    <div className="dashboard-container">
      <PageHeader
        title="Inventory Timeline"
        subtitle="Full stock movement history — supplier purchases with bill numbers & customer sales with invoice numbers"
        secondary={onOpenWarehouse && (
          <BarButton icon={Building2} label="Warehouse Stock" onClick={onOpenWarehouse} title="View live stock & edit products in Warehouse" />
        )}
      />

      {editingProduct && (
        <ProductFormModal
          key={editingProduct.id}
          product={editingProduct}
          products={products}
          units={getAllUnits()}
          profileCountry={profileCountry}
          onClose={() => setEditingProduct(null)}
          onSaved={() => { setEditingProduct(null); reload(); }}
        />
      )}
      {adjustingProduct && (
        <StockAdjustModal
          product={adjustingProduct}
          onClose={() => setAdjustingProduct(null)}
          onSaved={() => { setAdjustingProduct(null); reload(); }}
        />
      )}

      {!data ? <div className="glass-panel" style={{ padding: '1.25rem' }}>Loading stock timeline…</div> : (
        <>
          {selectedProduct && summary && (
            <div className="glass-panel" style={{ padding: '1rem 1.25rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                <div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 700 }}>{selectedProduct.name}</div>
                  <div className="text-muted" style={{ fontSize: '0.8rem', marginTop: 2 }}>
                    Material ID: {materialIdForProduct(selectedProduct)}
                    {selectedProduct.hsn ? ` · HSN/SAC: ${selectedProduct.hsn}` : ''}
                    {` · Purchase: ${formatCurrency(selectedProduct.purchasePrice || 0)} · Selling: ${formatCurrency(selectedProduct.sellingPrice ?? selectedProduct.rate ?? 0)}`}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingProduct(selectedProduct)}>
                    <Edit3 size={14} /> Edit Product
                  </button>
                  {!isServiceProduct(selectedProduct) && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAdjustingProduct(selectedProduct)}>
                      <SlidersHorizontal size={14} /> Adjust Stock
                    </button>
                  )}
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => chooseProduct('')}>
                    <X size={14} /> All Products
                  </button>
                </div>
              </div>
              <div className="metrics-grid">
                <div className="metric-card">
                  <div className="metric-label">Current Stock</div>
                  <div className="metric-value">
                    {isServiceProduct(selectedProduct)
                      ? 'Service'
                      : selectedStock === null
                        ? 'Not counted'
                        : `${selectedStock} ${selectedProduct.unit || 'Nos'}`}
                  </div>
                  <div className="metric-sub">Live balance on hand</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">Total Purchased (In)</div>
                  <div className="metric-value" style={{ color: 'var(--success)' }}>
                    +{summary.totalPurchased} {selectedProduct.unit || 'Nos'}
                  </div>
                  <div className="metric-sub">From supplier purchase bills</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">Total Sold / Issued (Out)</div>
                  <div className="metric-value" style={{ color: '#dc2626' }}>
                    -{summary.totalSold} {selectedProduct.unit || 'Nos'}
                  </div>
                  <div className="metric-sub">To customers on invoices & challans</div>
                </div>
                <div className="metric-card">
                  <div className="metric-label">Recorded Movements</div>
                  <div className="metric-value">{productRows.length}</div>
                  <div className="metric-sub">
                    {summary.openingEstimate !== null
                      ? `Opening stock before history: ${summary.openingEstimate} ${selectedProduct.unit || 'Nos'}`
                      : 'All dated entries'}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="glass-panel" style={{ padding: '1rem' }}>
            <div className="table-header" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
              <select
                className="form-input"
                aria-label="Filter timeline by product"
                value={effectiveProductId}
                onChange={(event) => chooseProduct(event.target.value)}
                style={{ minWidth: 220, maxWidth: 320 }}
              >
                <option value="">All Products ({products.length})</option>
                {products.map((product) => {
                  const st = trackedStock(product);
                  return (
                    <option key={product.id} value={product.id}>
                      {product.name}{st !== null ? ` (${st} ${product.unit || 'Nos'})` : ''}
                    </option>
                  );
                })}
              </select>

              <select
                className="form-input"
                aria-label="Filter timeline by movement type"
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value)}
                style={{ width: 'auto', minWidth: 165 }}
              >
                <option value="all">All movements</option>
                <option value="purchases">Purchases (In)</option>
                <option value="sales">Sales & Challans (Out)</option>
                <option value="returns">Returns (Credit / Debit)</option>
                <option value="other">Adjustments & Production</option>
              </select>

              <div className="search-box" style={{ maxWidth: 320, flex: '1 1 220px' }}>
                <Search size={16} className="search-icon" />
                <input
                  className="search-input"
                  aria-label="Search inventory timeline"
                  placeholder="Search supplier, customer, bill / invoice no…"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search && (
                  <button type="button" className="icon-btn" onClick={() => setSearch('')} aria-label="Clear search">
                    <X size={14} />
                  </button>
                )}
              </div>

              <TableExport
                title={selectedProduct ? `Stock timeline - ${selectedProduct.name || 'product'}` : 'Inventory timeline'}
                filename={selectedProduct ? `Timeline-${String(selectedProduct.name || 'product').replace(/[^A-Za-z0-9_-]/g, '_')}` : 'Inventory-timeline'}
                headers={['Date', 'Product', 'Movement', 'From / To (Party)', 'Bill / Invoice No.', 'Voucher No.', 'Quantity', 'Unit', 'Balance After', 'Note']}
                rows={displayRows.map((row) => [
                  row.date,
                  row.product,
                  row.type,
                  row.party ? `${row.partyRole ? `${row.partyRole}: ` : ''}${row.party}` : (row.partyRole || ''),
                  row.reference,
                  row.voucherNumber || '',
                  row.quantity,
                  row.unit,
                  row.balanceAfter ?? '',
                  row.note,
                ])}
              />
            </div>

            {displayRows.length ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Product</th>
                      <th>Type</th>
                      <th>From / To (Supplier / Customer)</th>
                      <th>Bill / Invoice No.</th>
                      <th style={{ textAlign: 'right' }}>Quantity</th>
                      <th style={{ textAlign: 'right' }}>{selectedProduct ? 'Balance' : 'Current Stock'}</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayRows.map((row) => {
                      const prod = productById.get(row.productId);
                      const prodStock = prod ? trackedStock(prod) : null;
                      const canOpenDoc = (row.docType === 'bill' && onOpenInvoice && billById.has(row.docId))
                        || (row.docType === 'purchase' && onOpenPurchases && purchaseById.has(row.docId));
                      return (
                        <tr key={row.key}>
                          <td style={{ whiteSpace: 'nowrap' }}>{formatShortDate(row.date)}</td>
                          <td>
                            <button
                              type="button"
                              className="link-btn font-medium"
                              style={{ textAlign: 'left', padding: 0 }}
                              onClick={() => chooseProduct(row.productId)}
                              title={`Filter timeline to ${row.product}`}
                            >
                              {row.product}
                            </button>
                          </td>
                          <td>
                            <span
                              className="badge"
                              style={{
                                background: row.quantity > 0 ? 'rgba(22, 163, 74, 0.12)' : 'rgba(220, 38, 38, 0.12)',
                                color: row.quantity > 0 ? 'var(--success)' : '#dc2626',
                              }}
                            >
                              {row.type}
                            </span>
                          </td>
                          <td>
                            {row.party ? (
                              <div>
                                {row.partyRole && (
                                  <span className="text-muted" style={{ fontSize: '0.72rem', marginRight: 4 }}>
                                    {row.partyRole}:
                                  </span>
                                )}
                                <span className="font-medium">{row.party}</span>
                              </div>
                            ) : (
                              <span className="text-muted">{row.partyRole || '—'}</span>
                            )}
                          </td>
                          <td>
                            {row.reference ? (
                              canOpenDoc ? (
                                <button
                                  type="button"
                                  className="link-btn"
                                  style={{ padding: 0, fontWeight: 600 }}
                                  onClick={() => openDocument(row)}
                                  title={row.docType === 'bill' ? `Open ${row.type} ${row.reference}` : `Open purchase ${row.reference}`}
                                >
                                  {row.reference}
                                </button>
                              ) : (
                                <span className="invoice-badge">{row.reference}</span>
                              )
                            ) : '—'}
                            {row.voucherNumber && (
                              <div className="text-muted" style={{ fontSize: '0.72rem', marginTop: 2 }}>
                                Voucher: {row.voucherNumber}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', color: row.quantity > 0 ? 'var(--success)' : '#dc2626', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {row.quantity > 0 ? '+' : ''}{row.quantity} {row.unit}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {selectedProduct
                              ? (row.balanceAfter !== null && row.balanceAfter !== undefined ? `${row.balanceAfter} ${row.unit}` : '—')
                              : (prodStock !== null ? `${prodStock} ${row.unit}` : '—')}
                          </td>
                          <td>{row.note && row.note !== row.party ? row.note : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state">
                <Package size={40} />
                <p>{selectedProduct ? `No stock movements recorded for ${selectedProduct.name} yet.` : 'No stock movements found.'}</p>
                {selectedProduct && (
                  <button type="button" className="btn btn-secondary" onClick={() => chooseProduct('')}>
                    Show all products
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
