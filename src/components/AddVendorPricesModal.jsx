import { useState, useRef } from 'react';
import { Plus, Save, X, Download, Upload } from 'lucide-react';
import { toast } from './Toast';
import { buildVendorPriceTemplateXlsx, parseVendorPriceXlsx } from '../utils/vendorPriceExcel';

const errorStyle = {
  color: '#dc2626',
  fontSize: '0.76rem',
  marginTop: '0.25rem',
};

const normalizeVendorName = (name) => String(name || '').trim().toLowerCase();

export default function AddVendorPricesModal({ inquiry, initialQuote, onSave, onClose }) {
  const items = Array.isArray(inquiry.items) ? inquiry.items : [];
  const vendorQuotes = Array.isArray(inquiry.vendorQuotes) ? inquiry.vendorQuotes : [];
  const pricesForQuote = (quote) => {
    const savedPrices = new Map(
      (Array.isArray(quote?.items) ? quote.items : []).map((price) => [price.itemId, price])
    );
    return Object.fromEntries(items.map((item) => {
      const price = savedPrices.get(item.id);
      return [item.id, price
        ? { rate: String(price.rate), gstPercent: String(price.gstPercent) }
        : { rate: '', gstPercent: '' }];
    }));
  };
  const emptyPrices = () => pricesForQuote(null);
  const [vendorName, setVendorName] = useState(() => initialQuote?.vendorName || '');
  const [prices, setPrices] = useState(() => pricesForQuote(initialQuote));
  const [loadedVendorName, setLoadedVendorName] = useState(() => initialQuote?.vendorName || '');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef(null);

  const handleDownloadTemplate = () => {
    try {
      const bytes = buildVendorPriceTemplateXlsx(inquiry, { vendorName: vendorName.trim(), prices });
      const blob = new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vendor-prices-${String(inquiry.requisitionNumber || 'inquiry').replace(/[^\w-]+/g, '-')}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Vendor price template downloaded', 'success');
    } catch (err) {
      toast(err?.message || 'Could not generate template', 'error');
    }
  };

  const handleImportExcel = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImporting(true);
    setErrors({});
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { quotes, matchedCount, errors: rowErrors } = parseVendorPriceXlsx(bytes, inquiry, {
        fallbackVendorName: vendorName.trim(),
      });
      if (!quotes.length) {
        const msg = rowErrors[0] || 'No valid vendor rates found in the Excel file.';
        setErrors({ prices: msg });
        toast(msg, 'error', 7000);
        return;
      }
      setSaving(true);
      let savedAny = false;
      for (const q of quotes) {
        const ok = await onSave({ vendorName: q.vendorName, items: q.items });
        if (ok) savedAny = true;
      }
      if (rowErrors.length) {
        toast(`Saved ${matchedCount} item rate(s). ${rowErrors.length} row(s) skipped: ${rowErrors[0]}`, 'warning', 7000);
      }
      if (savedAny) onClose();
    } catch (err) {
      const msg = err?.message || 'Failed to import vendor prices';
      setErrors({ prices: msg });
      toast(msg, 'error', 7000);
    } finally {
      setSaving(false);
      setImporting(false);
    }
  };

  const updateVendorName = (value) => {
    setVendorName(value);
    if (loadedVendorName && normalizeVendorName(value) !== normalizeVendorName(loadedVendorName)) {
      setLoadedVendorName('');
      setPrices(emptyPrices());
    }
    setErrors((previous) => ({ ...previous, vendorName: '' }));
  };

  const loadExistingPrices = () => {
    if (loadedVendorName && normalizeVendorName(vendorName) === normalizeVendorName(loadedVendorName)) return;
    const existing = vendorQuotes.find(
      (quote) => normalizeVendorName(quote.vendorName) === normalizeVendorName(vendorName)
    );
    if (!existing) return;

    setPrices(pricesForQuote(existing));
    setVendorName(existing.vendorName);
    setLoadedVendorName(existing.vendorName);
  };

  const updatePrice = (itemId, field, value) => {
    setPrices((previous) => ({
      ...previous,
      [itemId]: { ...previous[itemId], [field]: value },
    }));
    setErrors((previous) => {
      const next = { ...previous };
      if (next[itemId]) {
        next[itemId] = { ...next[itemId] };
        delete next[itemId][field];
        if (!Object.keys(next[itemId]).length) delete next[itemId];
      }
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    const quoteItems = [];

    if (!vendorName.trim()) nextErrors.vendorName = 'Vendor name is required.';
    for (const item of items) {
      const price = prices[item.id] || { rate: '', gstPercent: '' };
      const rateText = String(price.rate).trim();
      const gstText = String(price.gstPercent).trim();
      if (!rateText && !gstText) continue;

      const rowErrors = {};
      if (!rateText) {
        rowErrors.rate = 'Enter a rate when GST is provided.';
      } else {
        const rate = Number(rateText);
        if (!Number.isFinite(rate) || rate < 0) rowErrors.rate = 'Enter a valid non-negative rate.';
      }
      if (!gstText) {
        rowErrors.gstPercent = 'GST percentage is required for a quoted rate.';
      } else {
        const gstPercent = Number(gstText);
        if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
          rowErrors.gstPercent = 'Enter a GST percentage from 0 to 100.';
        }
      }

      if (Object.keys(rowErrors).length) {
        nextErrors[item.id] = rowErrors;
      } else {
        quoteItems.push({
          itemId: item.id,
          rate: Number(rateText),
          gstPercent: Number(gstText),
        });
      }
    }

    const isExistingQuote = vendorQuotes.some(
      (quote) => normalizeVendorName(quote.vendorName) === normalizeVendorName(vendorName)
    );
    if (!quoteItems.length && !isExistingQuote && !Object.keys(nextErrors).length) {
      nextErrors.prices = 'Enter at least one vendor rate.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    setSaving(true);
    try {
      const saved = await onSave({ vendorName: vendorName.trim(), items: quoteItems });
      if (saved) onClose();
    } finally {
      setSaving(false);
    }
  };

  const fieldStyle = (itemId, field) => (
    errors[itemId]?.[field] ? { borderColor: '#dc2626' } : undefined
  );

  return (
    <div
      className="modal-overlay"
      onClick={(event) => { if (!saving && event.target === event.currentTarget) onClose(); }}
    >
      <form
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-vendor-prices-title"
        noValidate
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        style={{ maxWidth: 760, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <h2 id="add-vendor-prices-title" style={{ margin: 0, fontSize: '1.1rem' }}>
              {initialQuote ? 'Edit Vendor Prices' : 'Add Vendor Prices'}
            </h2>
            <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              {initialQuote
                ? `Update ${initialQuote.vendorName}'s GST-exclusive rates for ${inquiry.requisitionNumber}.`
                : `Enter GST-exclusive rates for ${inquiry.requisitionNumber}. Unquoted items are excluded from totals.`}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', padding: '0.65rem 0.75rem', marginBottom: '1rem', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-secondary)' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            Bulk upload vendor name, price, discount &amp; GST % using Excel (.xlsx)
          </span>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx"
              onChange={handleImportExcel}
              style={{ display: 'none' }}
              aria-label="Import vendor prices Excel file"
            />
            <button type="button" className="btn btn-secondary" onClick={handleDownloadTemplate} disabled={saving || importing} style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}>
              <Download size={14} /> Template (.xlsx)
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={saving || importing} style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem' }}>
              <Upload size={14} /> {importing ? 'Importing…' : 'Import (.xlsx)'}
            </button>
          </div>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label className="form-label" htmlFor="vendor-prices-name">Vendor name *</label>
          <input
            id="vendor-prices-name"
            className="form-input"
            list="vendor-prices-existing-vendors"
            value={vendorName}
            onChange={(event) => updateVendorName(event.target.value)}
            onBlur={loadExistingPrices}
            readOnly={Boolean(initialQuote)}
            placeholder="e.g. ABC Traders"
            aria-invalid={Boolean(errors.vendorName)}
            style={errors.vendorName ? { borderColor: '#dc2626' } : undefined}
          />
          <datalist id="vendor-prices-existing-vendors">
            {vendorQuotes.map((quote) => <option key={quote.id} value={quote.vendorName} />)}
          </datalist>
          {errors.vendorName && <div style={errorStyle} role="alert">{errors.vendorName}</div>}
          {errors.prices && <div style={errorStyle} role="alert">{errors.prices}</div>}
          <div style={{ marginTop: '0.3rem', color: 'var(--text-muted)', fontSize: '0.76rem' }}>
            {initialQuote
              ? 'Edit the rates below; saving updates this vendor’s existing comparison column.'
              : 'Type an existing vendor name to load its saved prices. Clear both price fields to remove that item from the quote.'}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', minWidth: 560, tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '40%' }} />
              <col style={{ width: '15%' }} />
              <col style={{ width: '22.5%' }} />
              <col style={{ width: '22.5%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Line item</th>
                <th style={{ textAlign: 'right' }}>Quantity</th>
                <th>Rate (excl. GST)</th>
                <th>GST %</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{item.itemName}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{item.quantity} {item.unit}</td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="form-input"
                      value={prices[item.id]?.rate ?? ''}
                      onChange={(event) => updatePrice(item.id, 'rate', event.target.value)}
                      aria-label={`Rate for ${item.itemName}`}
                      aria-invalid={Boolean(errors[item.id]?.rate)}
                      style={fieldStyle(item.id, 'rate')}
                    />
                    {errors[item.id]?.rate && <div style={errorStyle} role="alert">{errors[item.id].rate}</div>}
                  </td>
                  <td>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      className="form-input"
                      value={prices[item.id]?.gstPercent ?? ''}
                      onChange={(event) => updatePrice(item.id, 'gstPercent', event.target.value)}
                      aria-label={`GST percentage for ${item.itemName}`}
                      aria-invalid={Boolean(errors[item.id]?.gstPercent)}
                      style={fieldStyle(item.id, 'gstPercent')}
                    />
                    {errors[item.id]?.gstPercent && <div style={errorStyle} role="alert">{errors[item.id].gstPercent}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {initialQuote ? <Save size={16} /> : <Plus size={16} />}
            {saving ? 'Saving…' : initialQuote ? 'Save Changes' : 'Save Vendor Prices'}
          </button>
        </div>
      </form>
    </div>
  );
}
