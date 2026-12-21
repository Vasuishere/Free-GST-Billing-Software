import { useRef, useState } from 'react';
import { Barcode, Save } from 'lucide-react';
import { activePriceLevels, getAllProducts, getEnabledModules, saveProduct } from '../store';
import {
  filterUnitsByMode,
  getAllUnits,
  getCountryConfig,
  getDefaultUnitForMode,
  isModuleEnabled,
  isServiceProduct,
} from '../utils';
import { barcodeProblem, nextInternalCode, normaliseBarcode } from '../utils/barcode';
import { bomError } from '../utils/manufacturing';
import { materialIdForProduct } from '../utils/materialId';
import { altUnitProblem, categoryProblem, normaliseCategory } from '../utils/stock';
import HelpButton from './HelpButton';
import { BomEditor } from './Manufacturing';
import { PriceLevelPrices } from './PriceLevelFields';
import { cleanLevelPrices, productDiscountFields, productDiscountProblem } from '../utils/priceLevels';
import { AltUnitFields, CategoryBrandFields } from './StockFields';
import { toast } from './Toast';

const emptyForm = {
  kind: 'goods',
  name: '',
  hsn: '',
  purchasePrice: '',
  sellingPrice: '',
  mrp: '',
  defaultDiscount: '',
  defaultDiscountType: 'percent',
  taxPercent: '',
  gstTreatment: '',
  unit: 'Pcs',
  stock: '',
  description: '',
  madeHere: false,
  bom: [],
  kit: false,
  barcode: '',
  levelPrices: {},
  category: '',
  brand: '',
  altUnit: '',
  altFactor: '',
  altPrice: '',
  trackBatches: false,
};

const toFormState = (product) => {
  if (!product) return { ...emptyForm };
  return {
    kind: isServiceProduct(product) ? 'service' : 'goods',
    name: product.name || '',
    hsn: product.hsn || '',
    purchasePrice: product.purchasePrice ?? '',
    sellingPrice: product.sellingPrice ?? product.rate ?? '',
    mrp: product.mrp ?? '',
    defaultDiscount: product.defaultDiscount ?? '',
    defaultDiscountType: product.defaultDiscountType || 'percent',
    taxPercent: product.taxPercent || '',
    gstTreatment: product.gstTreatment || '',
    unit: product.unit || 'Nos',
    stock: product.stock ?? '',
    description: product.description || '',
    madeHere: !!product.madeHere,
    kit: !!product.kit,
    bom: (product.bom || []).map((l) => ({ productId: l.productId, qty: String(l.qty ?? '') })),
    barcode: product.barcode || '',
    levelPrices: product.levelPrices || {},
    category: product.category || '',
    brand: product.brand || '',
    altUnit: product.altUnit || '',
    altFactor: product.altFactor ?? '',
    altPrice: product.altPrice ?? '',
    trackBatches: !!product.trackBatches,
  };
};

/**
 * Shared modal for creating or editing a product across Products, Warehouse, and Timeline views.
 */
export default function ProductFormModal({
  product = null,
  products = [],
  units: initialUnits,
  profileCountry = 'India',
  onClose,
  onSaved,
}) {
  const editingId = product?.id || null;
  const [form, setForm] = useState(() => toFormState(product));
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const units = initialUnits && initialUnits.length ? initialUnits : getAllUnits();
  const profileCurrency = getCountryConfig(profileCountry).currency;
  const modules = getEnabledModules();
  const mfgOn = isModuleEnabled('manufacturing', modules);
  const barcodesOn = isModuleEnabled('barcodes', modules);
  const batchOn = isModuleEnabled('batches', modules);
  const levels = activePriceLevels();

  const updateField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const serviceUnits = filterUnitsByMode(units, 'services');
  const setKind = (kind) => setForm((prev) => ({
    ...prev,
    kind,
    ...(kind === 'service' && !serviceUnits.some((u) => u.label === prev.unit)
      ? { unit: getDefaultUnitForMode('services') }
      : {}),
  }));

  const handleSave = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    const abortValidation = (msg) => {
      if (msg) toast(msg, 'warning');
      savingRef.current = false;
      setSaving(false);
    };
    if (!form.name.trim()) { abortValidation('Product name is required'); return; }
    const gst = form.taxPercent === '' ? 0 : Number(form.taxPercent);
    if (!Number.isFinite(gst) || gst < 0 || gst > 100) { abortValidation('GST % must be between 0 and 100'); return; }
    const bom = form.bom.map((l) => ({ productId: l.productId, qty: Number(l.qty) }));
    if (mfgOn && form.madeHere && form.kind !== 'service') {
      const err = bomError(editingId || '_new', bom, products);
      if (err) { abortValidation(err); return; }
    }
    const barcode = normaliseBarcode(form.barcode);
    if (barcodesOn) {
      const latest = barcode ? await getAllProducts().catch(() => products) : products;
      const problem = barcodeProblem(barcode, latest, editingId);
      if (problem) { abortValidation(problem); return; }
    }
    const catProblem = categoryProblem(form.category);
    if (catProblem) { abortValidation(catProblem); return; }
    const altProblem = form.kind === 'service' ? '' : altUnitProblem(form);
    if (altProblem) { abortValidation(altProblem); return; }
    const discProblem = productDiscountProblem(form.defaultDiscount, form.defaultDiscountType);
    if (discProblem) { abortValidation(discProblem); return; }
    const alt = form.kind !== 'service' && String(form.altUnit || '').trim();
    try {
      const sellingPrice = form.sellingPrice ? parseFloat(form.sellingPrice) : 0;
      const purchasePrice = form.purchasePrice ? parseFloat(form.purchasePrice) : 0;
      const service = form.kind === 'service';
      const nextProduct = {
        ...(editingId ? (products.find((p) => p.id === editingId) || product || {}) : {}),
        ...(editingId ? { id: editingId } : {}),
        name: form.name.trim(),
        hsn: form.hsn.trim(),
        purchasePrice,
        sellingPrice,
        rate: sellingPrice,
        mrp: Number(form.mrp) > 0 ? Number(form.mrp) : undefined,
        ...productDiscountFields(form.defaultDiscount, form.defaultDiscountType),
        taxPercent: form.taxPercent ? parseFloat(form.taxPercent) : 0,
        gstTreatment: form.gstTreatment || '',
        unit: form.unit,
        kind: service ? 'service' : 'goods',
        stock: service || form.stock === '' || (mfgOn && form.madeHere && form.kit) ? undefined : parseFloat(form.stock),
        description: form.description.trim(),
        ...(mfgOn
          ? (form.madeHere && !service
            ? { madeHere: true, bom, kit: form.kit ? true : undefined }
            : { madeHere: false, kit: undefined })
          : {}),
        ...(barcodesOn ? { barcode } : {}),
        ...(levels.length ? { levelPrices: cleanLevelPrices(form.levelPrices) } : {}),
        category: normaliseCategory(form.category),
        brand: String(form.brand || '').trim(),
        altUnit: alt || undefined,
        altFactor: alt ? Number(form.altFactor) : undefined,
        altPrice: alt && String(form.altPrice ?? '').trim() !== '' ? Number(form.altPrice) : undefined,
        ...(batchOn ? { trackBatches: !service && form.trackBatches ? true : undefined } : {}),
      };
      const saved = await saveProduct(nextProduct);
      toast(editingId ? 'Product updated' : 'Product added', 'success');
      if (onSaved) onSaved(saved);
    } catch (err) {
      toast(err?.message || 'Failed to save product', 'error');
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={editingId ? 'Edit Product' : 'Add Product'}>
        <h3 className="section-title">
          {editingId ? 'Edit Product' : 'Add Product'} <HelpButton title="Adding a product or service" doc="products#add-product" size={16} />
        </h3>
        <div className="grid grid-cols-2 gap-4">
          <div className="form-group" style={{ gridColumn: 'span 2' }}>
            <label className="form-label">Product / Service Name *</label>
            <input type="text" className="form-input" value={form.name}
              onChange={(e) => updateField('name', e.target.value)} placeholder="e.g. Web Development" />
            <small style={{ display: 'block', marginTop: 3, color: 'var(--text-muted)' }}>
              {editingId
                ? <>Material ID: <code>{materialIdForProduct(products.find((p) => p.id === editingId) || product)}</code></>
                : 'A unique 6-digit numeric Material ID will be generated when you save this product.'}
            </small>
          </div>
          <div className="form-group" style={{ gridColumn: 'span 2' }}>
            <span className="form-label" id="product-kind-label">This is a <HelpButton title="Goods or service" doc="products#goods-or-service" size={14} /></span>
            <div role="radiogroup" aria-labelledby="product-kind-label" style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {[['goods', 'Goods (stock counted)'], ['service', 'Service (no stock)']].map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={form.kind === id}
                  title={id === 'goods' ? 'Goods: stock is counted when you buy and sell' : 'Service: no stock is kept, e.g. a repair or a fee'}
                  className={`type-chip ${form.kind === id ? 'type-chip-active' : ''}`} onClick={() => setKind(id)}>{label}</button>
              ))}
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">{form.kind === 'service' ? 'SAC Code' : 'HSN / SAC Code'}</label>
            <input type="text" className="form-input" value={form.hsn}
              onChange={(e) => updateField('hsn', e.target.value)} placeholder={form.kind === 'service' ? 'e.g. 998314' : 'e.g. 4802'} />
          </div>
          <div className="form-group">
            <label className="form-label">Purchase Price</label>
            <input type="number" className="form-input" value={form.purchasePrice}
              onChange={(e) => updateField('purchasePrice', e.target.value)}
              placeholder="0.00" min="0" step="any"
              title="What you pay the supplier. Auto-fills on new Purchase Bills." />
          </div>
          <div className="form-group">
            <label className="form-label">Selling Price</label>
            <input type="number" className="form-input" value={form.sellingPrice}
              onChange={(e) => updateField('sellingPrice', e.target.value)}
              placeholder="0.00" min="0" step="any"
              title="What you charge the customer. Auto-fills on new Invoices." />
          </div>
          <div className="form-group">
            <label className="form-label">MRP (optional)</label>
            <input type="number" className="form-input" value={form.mrp}
              onChange={(e) => updateField('mrp', e.target.value)}
              placeholder="0.00" min="0" step="any"
              title="Maximum retail price printed on the pack. Comes onto the invoice line; it never changes the rate or GST." />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="product-default-discount">Default discount <HelpButton title="Default discount" doc="products#default-discount" size={14} /></label>
            <div style={{ display: 'flex', gap: 4 }}>
              <input id="product-default-discount" type="number" className="form-input" value={form.defaultDiscount}
                onChange={(e) => updateField('defaultDiscount', e.target.value)}
                placeholder="None" min="0" step="any" style={{ flex: 1, minWidth: 0 }}
                title="Put on the invoice line when this product is picked. You can still change it on the line." />
              <select className="form-input" value={form.defaultDiscountType} aria-label="Default discount in % or amount"
                onChange={(e) => updateField('defaultDiscountType', e.target.value)} style={{ width: 58 }}>
                <option value="percent">%</option>
                <option value="fixed">{getCountryConfig(profileCountry).currencySymbol || profileCurrency}</option>
              </select>
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">GST %</label>
            <input type="number" className="form-input" value={form.taxPercent}
              onChange={(e) => updateField('taxPercent', e.target.value)} placeholder="18" min="0" max="100" />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="gst-treatment">If no GST is charged</label>
            <select id="gst-treatment" className="form-input" value={form.gstTreatment}
              onChange={(e) => updateField('gstTreatment', e.target.value)}
              title="How GSTR-1 reports this item when it is sold at 0% or on a bill of supply">
              <option value="">Automatic (0% = nil-rated, bill of supply = exempt)</option>
              <option value="nil">Nil-rated</option>
              <option value="exempt">Exempt</option>
              <option value="nongst">Non-GST supply</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Unit</label>
            <select className="form-input" value={form.unit}
              onChange={(e) => updateField('unit', e.target.value)}>
              {form.unit && !units.some((u) => u.label === form.unit) && (
                <option value={form.unit}>{form.unit}</option>
              )}
              {(form.kind === 'service' ? serviceUnits : units).map((u) => <option key={u.label} value={u.label}>{u.label}{u.custom ? ' ★' : ''}</option>)}
            </select>
          </div>
          {form.kind !== 'service' && !(mfgOn && form.madeHere && form.kit) && (
            <div className="form-group">
              <label className="form-label">Stock Quantity</label>
              <input type="number" className="form-input" value={form.stock}
                onChange={(e) => updateField('stock', e.target.value)} placeholder="Blank = not counted" min="0" />
            </div>
          )}
          {batchOn && form.kind !== 'service' && (
            <div className="form-group" style={{ gridColumn: 'span 2' }}>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={!!form.trackBatches} onChange={(e) => updateField('trackBatches', e.target.checked)}
                  style={{ width: 16, height: 16, accentColor: 'var(--primary)', marginTop: 2 }} />
                <span>
                  <strong>Track batches</strong> <HelpButton title="Batch and expiry" doc="products#batches" size={14} />
                  <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    Purchase bills take the batch no. and expiry of this product, and invoices pick the batch that expires first. Stock you have now counts as Unbatched.
                  </span>
                </span>
              </label>
            </div>
          )}
          {barcodesOn && (
            <div className="form-group" style={{ gridColumn: 'span 2' }}>
              <label className="form-label" htmlFor="product-barcode">Barcode (optional) <HelpButton title="Barcodes" doc="products#barcodes" size={14} /></label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input id="product-barcode" type="text" className="form-input" value={form.barcode} maxLength={40}
                  onChange={(e) => updateField('barcode', e.target.value)}
                  placeholder="Scan or type the code on the pack" autoComplete="off" />
                {!form.barcode.trim() && (
                  <button type="button" className="btn btn-secondary" style={{ whiteSpace: 'nowrap' }}
                    title="Gives this product the next code of the shop's own (20000001, 20000002, ...), to print on labels"
                    onClick={() => updateField('barcode', nextInternalCode(products))}>
                    <Barcode size={15} /> Make one
                  </button>
                )}
              </div>
            </div>
          )}
          <CategoryBrandFields form={form} products={products} onChange={updateField} />
          {form.kind !== 'service' && <AltUnitFields form={form} units={units} onChange={updateField} />}
          <PriceLevelPrices levels={levels} prices={form.levelPrices} onChange={(v) => updateField('levelPrices', v)} />
          <div className="form-group" style={{ gridColumn: 'span 2' }}>
            <label className="form-label">Description (optional)</label>
            <input type="text" className="form-input" value={form.description}
              onChange={(e) => updateField('description', e.target.value)} placeholder="Brief description..." />
          </div>
          {mfgOn && form.kind !== 'service' && (
            <BomEditor productId={editingId} madeHere={form.madeHere} kit={form.kit} bom={form.bom} products={products} currency={profileCurrency}
              onChange={({ madeHere, kit, bom }) => setForm((prev) => ({ ...prev, madeHere, kit, bom }))} />
          )}
        </div>
        <div className="flex gap-2 justify-end mt-4">
          <button type="button" className="btn btn-secondary" onClick={onClose} title="Close without saving">Cancel</button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving} title={editingId ? 'Save the changes to this product' : 'Save this product'}>
            <Save size={16} /> {saving ? 'Saving…' : (editingId ? 'Update' : 'Save')}
          </button>
        </div>
      </div>
    </div>
  );
}
