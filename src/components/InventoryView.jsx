import { useState, useEffect, useMemo } from 'react';
import { Package, Search, Plus, Edit3, Trash2, X, Upload, FileUp, Table2, Factory, Barcode, SlidersHorizontal, ClipboardList, History } from 'lucide-react';
import { getAllProducts, saveProduct, deleteProduct, getProfile, getStockAlertSettings, getEnabledModules, activePriceLevels } from '../store';
import { levelCsvHeaders, levelCsvCells, discountCell } from '../utils/priceLevels';
import { getAllUnits, getCountryConfig, formatCurrency, isModuleEnabled, isServiceProduct, trackedStock } from '../utils';
import { productsCsvToList, PRODUCTS_SAMPLE } from '../utils/listCsv';
import CsvListImport from './CsvListImport';
import { unitCost, isKit, kitAvailable } from '../utils/manufacturing';
import { MakeModal, ProductionList } from './Manufacturing';
import { toast } from './Toast';
import { confirmAction } from './ConfirmModal';
import HelpButton from './HelpButton';
import PageHeader, { BarButton } from './PageHeader';
import ProductBulkEdit from './ProductBulkEdit';
import { takeBulkEdit } from '../utils/openBulkEdit';
import TableExport from './TableExport';
import ProductUpdateImport from './ProductUpdateImport';
import BarcodeLabels from './BarcodeLabels';
import { altUnitText, hasAltUnit, productMatches, reorderLines } from '../utils/stock';
import { putReorderDraft } from '../utils/reorderDraft';
// v1.10.86 - sort by a column header, remembered in this browser.
import { useListSort, sortRows } from '../utils/listPrefs';
import SortTh from './SortTh';

const SORT_GETTERS = {
  name: (p) => p.name,
  hsn: (p) => p.hsn,
  rate: (p) => Number(p.rate) || 0,
  gst: (p) => Number(p.taxPercent) || 0,
  stock: (p) => trackedStock(p),
};
import { ProductFilters, StockAdjustModal } from './StockFields';
import ProductFormModal from './ProductFormModal';
// v1.10.88 (#229) - Batch and expiry (Settings -> Features); nothing shows while it is off.
import { useBatchDocs } from './useBatchStock';
import { BatchListModal } from './BatchFields';
import { batchMoves, productBatches, tracksBatches } from '../utils/batches';
import { materialIdForProduct } from '../utils/materialId';

// v1.10.29 — reported: "here purchase price and selling price need".
// Product now carries BOTH: `purchasePrice` (what we paid the supplier) and
// `sellingPrice` (what we charge the customer). Legacy `rate` field is
// still written on save (mirrors sellingPrice) so any pre-v1.10.29 reader
// still gets a valid number, but the form no longer edits it directly —
// dead state removed for clarity.
// The Barcode column of the export: only while Barcodes is on.
const barcodeCols = (on) => (on ? ['Barcode'] : []);

export default function InventoryView({ onOpenPurchases, onOpenTimeline }) {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  // v1.10.77 (#85) - edit many products at once (see ProductBulkEdit).
  // v1.10.88 - or straight away, from GST Returns -> Fix HSN in Products.
  const [bulkEdit, setBulkEdit] = useState(takeBulkEdit);
  // v1.10.84 (#177) - tick products, then delete them in one go.
  const [picked, setPicked] = useState(() => new Set());
  const [showForm, setShowForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [units, setUnits] = useState(getAllUnits());
  const [profileCountry, setProfileCountry] = useState('India');
  const profileCurrency = getCountryConfig(profileCountry).currency;
  // The colour-coded stock badge in the table respects the user's threshold
  // — defaults to 5 if no setting saved yet. When alerts are disabled
  // entirely, items at or below threshold render in the same plain colour
  // as everything else (still "Out of Stock" red for 0 — that's a hard fact,
  // not an alert preference).
  const [stockAlerts, setStockAlerts] = useState({ enabled: true, threshold: 5 });
  // v1.10.83 (#115) - manufacturing (Settings -> Features). When off, nothing
  // below changes: no Make button, no BOM in the form, no production list.
  const mfgOn = isModuleEnabled('manufacturing', getEnabledModules());
  // v1.10.85 - [] unless Settings -> Features -> Price levels is on.
  const levels = activePriceLevels();
  const [showMake, setShowMake] = useState(false);
  const [mfgReload, setMfgReload] = useState(0);
  const afterProduction = () => { setShowMake(false); setMfgReload((n) => n + 1); loadProducts(); };
  // v1.10.85 (#137, #158) - barcodes (Settings -> Features). When off, the
  // form, list and selection bar show nothing about them.
  const barcodesOn = isModuleEnabled('barcodes', getEnabledModules());
  const [labelIds, setLabelIds] = useState(null);
  // v1.10.85 (#142, #148) - list filters, and the product whose stock is being adjusted.
  const [filters, setFilters] = useState({ category: '', brand: '', lowStock: false });
  const [adjusting, setAdjusting] = useState(null);
  const poOn = isModuleEnabled('purchaseOrders', getEnabledModules());
  // v1.10.88 (#229) - stock by batch, worked out from the bills (utils/batches.js).
  const { on: batchOn, docs: batchDocs } = useBatchDocs();
  const [batchesOf, setBatchesOf] = useState(null);
  const moves = useMemo(() => (batchOn && batchDocs ? batchMoves({ ...batchDocs, products }) : null), [batchOn, batchDocs, products]);

  const loadProducts = async () => {
    try {
      const data = await getAllProducts();
      setProducts(data);
    } catch {
      toast('Failed to load products', 'error');
    }
  };

  useEffect(() => {
    loadProducts();
    setUnits(getAllUnits());
    getProfile().then(p => { if (p?.country) setProfileCountry(p.country); }).catch(() => {});
    getStockAlertSettings().then(setStockAlerts).catch(() => {});
  }, []);

  const isLow = (p) => trackedStock(p) !== null && trackedStock(p) <= Number(stockAlerts.threshold ?? 5);
  const filtered = (search.trim()
    ? products.filter(p =>
        (p.name || '').toLowerCase().includes(search.toLowerCase()) ||
        (p.hsn || '').toLowerCase().includes(search.toLowerCase()) ||
        materialIdForProduct(p).toLowerCase().includes(search.trim().toLowerCase()) ||
        (barcodesOn && (p.barcode || '').toLowerCase().includes(search.trim().toLowerCase())) // #137
      )
    : products)
    // #142 - category (with its sub-levels) and brand; low stock at the alert level.
    .filter((p) => productMatches(p, filters) && (!filters.lowStock || isLow(p)));
  // Low stock -> a purchase order for what the list shows, opened on Purchases.
  const makeReorderPo = () => {
    const lines = reorderLines(filtered.filter(isLow), stockAlerts.threshold ?? 5);
    if (!lines.length) { toast('No low-stock goods in the list', 'info'); return; }
    putReorderDraft(lines);
    onOpenPurchases?.();
  };
  const pickedShown = filtered.filter((p) => picked.has(p.id));
  const { sort, toggle: toggleSort } = useListSort('products', Object.keys(SORT_GETTERS));
  const sortedProducts = sortRows(filtered, sort, SORT_GETTERS);

  const openAdd = () => {
    setEditingProduct(null);
    setShowForm(true);
  };

  const openEdit = (product) => {
    setEditingProduct(product);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingProduct(null);
  };

  const handleDelete = async (id) => {
    // v1.10.83 (#115) - say so when a made product uses it as a raw material.
    const usedIn = mfgOn ? products.filter((p) => p.madeHere && (p.bom || []).some((l) => l.productId === id)).map((p) => p.name) : [];
    if (await confirmAction({
      title: 'Delete this product?',
      message: 'Existing invoices that used this product keep their line items unchanged. This just removes the product from your catalog.'
        + (usedIn.length ? ` It is a raw material of ${usedIn.join(', ')}: remove it from their raw materials list too.` : ''),
      confirmLabel: 'Delete',
      tone: 'danger',
    })) {
      try {
        await deleteProduct(id);
        toast('Product deleted', 'success');
        loadProducts();
      } catch {
        toast('Failed to delete', 'error');
      }
    }
  };

  // #177 - only ticked products the list shows now (the search) are deleted.
  const deletePicked = async (list) => {
    if (!list.length) return;
    const ids = new Set(list.map((p) => p.id));
    const usedIn = mfgOn ? products.filter((p) => p.madeHere && !ids.has(p.id) && (p.bom || []).some((l) => ids.has(l.productId))).map((p) => p.name) : [];
    if (!(await confirmAction({
      title: `Delete ${list.length} product${list.length === 1 ? '' : 's'}?`,
      message: `${list.slice(0, 5).map((p) => p.name).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}. `
        + 'Existing invoices that used them keep their line items unchanged. This just removes them from your catalog.'
        + (usedIn.length ? ` Some are raw materials of ${usedIn.join(', ')}: remove them from their raw materials list too.` : ''),
      confirmLabel: 'Delete',
      tone: 'danger',
    }))) return;
    let done = 0;
    for (const p of list) {
      try { await deleteProduct(p.id); done += 1; } catch { /* counted below */ }
    }
    toast(done === list.length ? `${done} product${done === 1 ? '' : 's'} deleted` : `${done} of ${list.length} deleted; the rest could not be deleted`, done === list.length ? 'success' : 'error');
    setPicked(new Set());
    loadProducts();
  };

  const [showImport, setShowImport] = useState(false);
  const [showUpdates, setShowUpdates] = useState(false);

  return (
    <div className="dashboard-container">
      {/* v1.10.86 - in the top bar: Import CSV, Bulk edit and Make as icons. */}
      <PageHeader
        title="Products"
        help={{ title: 'Products — how to use', doc: 'products' }}
        subtitle="Manage your products and services catalog"
        secondary={<>
          <BarButton icon={Upload} label="Import CSV" onClick={() => setShowImport(true)}
            title="Import CSV: add products from a CSV, an Excel file (.xlsx, such as Vyapar's) or Tally's masters export (.xml)" />
          {/* v1.10.86 (#208, PR #215) - change prices, HSN/SAC and stock of saved products from an edited CSV. */}
          <BarButton icon={FileUp} label="Import product updates" onClick={() => { setShowImport(false); setShowUpdates(true); }} disabled={!products.length || bulkEdit}
            title="Import product updates: change prices, HSN/SAC and (optional) stock of products you already have, from an edited CSV" />
          <BarButton icon={Table2} label="Bulk edit" onClick={() => setBulkEdit(true)} disabled={!products.length || bulkEdit}
            title="Bulk edit: change name, HSN, prices, GST %, unit and stock of many products at once" />
          {mfgOn && (
            <BarButton icon={Factory} label="Make" onClick={() => setShowMake(true)} disabled={bulkEdit}
              title="Make: record production - uses up raw materials and adds the finished product to stock" />
          )}
          {onOpenTimeline && (
            <BarButton icon={History} label="Timeline" onClick={() => onOpenTimeline('')} disabled={bulkEdit}
              title="View detailed purchase and sales history for products" />
          )}
        </>}
        primary={<button className="btn btn-primary" onClick={openAdd} title="Add a new product or service to your list"><Plus size={18} /> Add Product</button>}
      />
      {showUpdates && <ProductUpdateImport onClose={() => setShowUpdates(false)} onDone={(result) => { setShowUpdates(false); loadProducts(); toast(`${result.updated} products updated`, 'success'); }} />}
      {showImport && (
        <CsvListImport what="products" sample={PRODUCTS_SAMPLE} sampleName="Products-sample.csv" doc="products#import"
          intro={`One product or service per row: Name (required), Type (Goods or Service), HSN/SAC, Unit, Purchase Price, Selling Price, MRP (optional), Default Discount (optional: 10% or an amount), GST %, Stock (leave Stock blank for a service) and Barcode (optional).${levels.length ? ` With price levels: ${levelCsvHeaders(levels).join(', ')}.` : ''} For a product already saved, details that are empty on it are filled in from the file; nothing already filled is changed.`}
          parse={(rows) => { const r = productsCsvToList(rows, products, levels, { barcodes: barcodesOn }); return { list: r.products, updates: r.updates, skipped: r.skipped, errors: r.errors }; }}
          save={saveProduct} onClose={() => setShowImport(false)} onDone={() => { setShowImport(false); loadProducts(); }} />
      )}
      {adjusting && <StockAdjustModal product={adjusting} onClose={() => setAdjusting(null)} onSaved={() => { setAdjusting(null); loadProducts(); }} />}
      {labelIds && <BarcodeLabels productIds={labelIds} onClose={() => setLabelIds(null)} onSaved={loadProducts} />}
      {showMake && <MakeModal products={products} currency={profileCurrency} onClose={() => setShowMake(false)} onSaved={afterProduction} />}

      {/* Search, and the filters (#142) */}
      <div className="glass-panel p-4 mb-6" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="search-box" style={{ maxWidth: '400px', flex: '1 1 260px' }}>
          <Search size={16} className="search-icon" />
          <input type="text" placeholder={barcodesOn ? 'Search by name, HSN, material ID or barcode...' : 'Search by name, HSN or material ID...'} value={search}
            onChange={e => setSearch(e.target.value)} className="search-input" disabled={bulkEdit}
            title={bulkEdit ? 'Save or cancel the bulk edit first' : undefined} />
          {search && <button className="icon-btn" onClick={() => setSearch('')} title="Clear search" aria-label="Clear search"><X size={14} /></button>}
        </div>
        {!bulkEdit && <ProductFilters products={products} value={filters} onChange={setFilters} />}
        {filters.lowStock && poOn && !bulkEdit && filtered.some(isLow) && (
          <button type="button" className="btn btn-secondary" onClick={makeReorderPo}
            title="A purchase order for these products, enough to reach twice the low-stock level; you check it before saving">
            <ClipboardList size={15} /> Make purchase order
          </button>
        )}
      </div>

      {/* Add/Edit Modal */}
      {showForm && (
        <ProductFormModal
          key={editingProduct?.id || 'new'}
          product={editingProduct}
          products={products}
          units={units}
          profileCountry={profileCountry}
          onClose={closeForm}
          onSaved={() => { closeForm(); loadProducts(); }}
        />
      )}

      {/* Product Table */}
      <div className="glass-panel">
        <div className="table-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
          <h3>Products & Services <HelpButton title="The product list" doc="products#product-list" size={16} /></h3>
          {!bulkEdit && (
            <TableExport title="Products" filename="Products"
              headers={['Name', 'Material ID', 'Type', 'HSN/SAC', 'Purchase price', 'Selling price', 'MRP', 'Default Discount', 'GST %', 'Unit', 'Stock', ...barcodeCols(barcodesOn), 'Category', 'Brand', ...levelCsvHeaders(levels)]}
              rows={filtered.map((p) => [p.name, materialIdForProduct(p), isServiceProduct(p) ? 'Service' : 'Goods', p.hsn || '', Number(p.purchasePrice) || 0, Number(p.sellingPrice ?? p.rate) || 0, Number(p.mrp) > 0 ? Number(p.mrp) : '', discountCell(p), Number(p.taxPercent) || 0, p.unit || 'Nos', trackedStock(p) ?? '', ...(barcodesOn ? [p.barcode || ''] : []), p.category || '', p.brand || '', ...levelCsvCells(p, levels)])} />
          )}
        </div>
        {bulkEdit && filtered.length > 0 ? (
          <ProductBulkEdit products={filtered} units={units} onDone={(saved) => { setBulkEdit(false); if (saved) loadProducts(); }} />
        ) : filtered.length === 0 ? (
          <div className="empty-state">
            <Package size={48} />
            <p>{products.length === 0 ? 'No products yet. Add your first product.' : 'No products match your search or filters.'}</p>
            {products.length === 0 && (
              <button className="btn btn-primary" onClick={openAdd} title="Add your first product or service"><Plus size={18} /> Add Product</button>
            )}
          </div>
        ) : (
          <div className="table-scroll">
            {pickedShown.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.5rem 0.75rem', margin: '0 0 0.5rem', background: 'var(--primary-light)', borderRadius: 8 }}>
                <strong style={{ fontSize: '0.88rem' }}>{pickedShown.length} selected</strong>
                <button type="button" className="btn btn-secondary" style={{ color: '#dc2626', borderColor: '#dc2626' }} onClick={() => deletePicked(pickedShown)} title="Delete the ticked products">
                  <Trash2 size={14} /> Delete selected
                </button>
                {barcodesOn && (
                  <button type="button" className="btn btn-secondary" onClick={() => setLabelIds(pickedShown.map((p) => p.id))}
                    title="Barcode labels for the ticked products: choose how many of each">
                    <Barcode size={14} /> Print labels
                  </button>
                )}
                <button type="button" className="btn btn-secondary" onClick={() => setPicked(new Set())} title="Untick all products">Clear</button>
              </div>
            )}
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" aria-label="Select all products shown"
                      checked={pickedShown.length === filtered.length}
                      onChange={(e) => setPicked(e.target.checked ? new Set(filtered.map((p) => p.id)) : new Set())} />
                  </th>
                  <SortTh col="name" label="Name" sort={sort} onSort={toggleSort} />
                  <SortTh col="hsn" label="HSN/SAC" sort={sort} onSort={toggleSort} />
                  <SortTh col="rate" label="Rate" sort={sort} onSort={toggleSort} />
                  <SortTh col="gst" label="GST %" sort={sort} onSort={toggleSort} />
                  <th>Unit</th>
                  <SortTh col="stock" label="Stock" sort={sort} onSort={toggleSort} />
                  <th className="col-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedProducts.map(product => (
                  <tr key={product.id}>
                    <td>
                      <input type="checkbox" aria-label={`Select ${product.name}`} checked={picked.has(product.id)}
                        onChange={(e) => setPicked((prev) => { const next = new Set(prev); if (e.target.checked) next.add(product.id); else next.delete(product.id); return next; })} />
                    </td>
                    <td className="font-medium" title={product.description || ''}>
                      <button type="button" className="link-btn font-medium" style={{ textAlign: 'left', padding: 0 }} onClick={() => openEdit(product)} title="Edit product details">
                        {product.name}
                      </button>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }} title="Use this Material ID to find the product on invoices and purchases">
                        {materialIdForProduct(product)}
                      </div>
                      {(product.category || product.brand) && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>{[product.category, product.brand].filter(Boolean).join(' · ')}</div>
                      )}
                      {barcodesOn && product.barcode && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>{product.barcode}</div>
                      )}
                      {mfgOn && product.madeHere && (
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                          {product.kit ? 'Kit, sold from its items' : 'Made here'} · cost {formatCurrency(unitCost(product, products), profileCurrency)} per {product.unit || 'unit'}
                        </div>
                      )}
                    </td>
                    <td className="text-muted">{product.hsn || '-'}</td>
                    <td className="font-bold">
                      {product.rate ? formatCurrency(product.rate, profileCurrency) : '-'}
                      {Number(product.mrp) > 0 && <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 400 }}>MRP {formatCurrency(product.mrp, profileCurrency)}</div>}
                    </td>
                    <td>{product.taxPercent ? `${product.taxPercent}%` : '-'}</td>
                    <td className="text-muted">
                      {product.unit || 'Nos'}
                      {hasAltUnit(product) && <div style={{ fontSize: '0.72rem' }}>{altUnitText(product)}</div>}
                    </td>
                    <td>
                      {/* #121 - a service, or stock never entered, is not counted: never "Out of Stock". */}
                      {isServiceProduct(product) ? (
                        <span className="text-muted" title="A service has no stock">Service</span>
                      ) : isKit(product) ? (
                        <span title="How many kits the stock of its items allows">{kitAvailable(product, products) === null ? '-' : `${kitAvailable(product, products)} kits`}</span>
                      ) : trackedStock(product) === null ? (
                        <span className="text-muted" title="No stock entered, so it is not counted">Not counted</span>
                      ) : trackedStock(product) <= 0 ? (
                        <span style={{ color: '#dc2626', fontWeight: 600 }}>Out of Stock ({product.stock} {product.unit || 'Nos'})</span>
                      ) : (stockAlerts.enabled !== false && trackedStock(product) <= Number(stockAlerts.threshold ?? 5)) ? (
                        <span style={{ color: '#d97706', fontWeight: 600 }}>{product.stock} {product.unit || 'Nos'}</span>
                      ) : (
                        `${product.stock} ${product.unit || 'Nos'}`
                      )}
                      {moves && tracksBatches(product) && (
                        <div>
                          <button type="button" className="link-btn" style={{ fontSize: '0.72rem' }} title="See this product's stock by batch, with the expiry of each"
                            onClick={() => setBatchesOf(product)}>Batches</button>
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="table-actions">
                        <button className="icon-btn icon-btn-blue" onClick={() => openEdit(product)} title="Edit">
                          <Edit3 size={15} />
                        </button>
                        {!isServiceProduct(product) && !isKit(product) && (
                          <button className="icon-btn" onClick={() => setAdjusting(product)} title="Adjust stock (damaged, lost, found...)" aria-label={`Adjust stock of ${product.name}`}>
                            <SlidersHorizontal size={15} />
                          </button>
                        )}
                        {onOpenTimeline && (
                          <button className="icon-btn" onClick={() => onOpenTimeline(product.id)} title="View timeline (purchases & sales)" aria-label={`Timeline for ${product.name}`}>
                            <History size={15} />
                          </button>
                        )}
                        <button className="icon-btn icon-btn-red" onClick={() => handleDelete(product.id)} title="Delete">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {batchesOf && <BatchListModal product={batchesOf} rows={productBatches(batchesOf, moves)} onClose={() => setBatchesOf(null)} />}
      {mfgOn && <ProductionList products={products} currency={profileCurrency} reloadKey={mfgReload} onChanged={afterProduction} />}
    </div>
  );
}
