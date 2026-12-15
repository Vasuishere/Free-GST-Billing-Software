import { useState, useEffect } from 'react';
import { ArrowLeft, ArrowRight, Plus, Trash2, AlertCircle } from 'lucide-react';
import {
  COMMON_UNITS,
  CUSTOM_UNIT_VALUE,
  ITEM_TYPES,
  localToday,
  createEmptyInquiryItem,
  validateInquiryItems,
} from '../../utils/inquiries';
import { useEnquiryDraft } from '../../context/EnquiryContext';
import { toast } from '../Toast';
import EnquiryStepLayout from './EnquiryStepLayout';

const errStyle = {
  color: '#dc2626',
  fontSize: '0.76rem',
  marginTop: '0.25rem',
  display: 'flex',
  alignItems: 'center',
  gap: '0.25rem',
};

export default function Step2Requirements({ onNavigateStep, onBackToDashboard }) {
  const { draft, setItems, markStepComplete, getFirstIncompleteStepSlug } = useEnquiryDraft();
  const [rowErrors, setRowErrors] = useState([]);

  useEffect(() => {
    const redirectSlug = getFirstIncompleteStepSlug('step-2-requirements');
    if (redirectSlug) onNavigateStep(redirectSlug, { replace: true });
  }, [getFirstIncompleteStepSlug, onNavigateStep]);

  const items = draft.items;

  const updateItem = (index, patch) => {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const next = { ...row, ...patch };
        if (patch.itemType === 'Generic') next.brandName = '';
        if (patch.unit && patch.unit !== CUSTOM_UNIT_VALUE) next.customUnit = '';
        return next;
      })
    );
    setRowErrors((prev) => {
      if (!prev[index]) return prev;
      const copy = [...prev];
      const cleared = { ...copy[index] };
      for (const k of Object.keys(patch)) delete cleared[k];
      if (patch.itemType === 'Generic') delete cleared.brandName;
      if (patch.unit && patch.unit !== CUSTOM_UNIT_VALUE) delete cleared.customUnit;
      copy[index] = cleared;
      return copy;
    });
  };

  const addRow = () => {
    setItems((prev) => [...prev, createEmptyInquiryItem(localToday())]);
    setRowErrors((prev) => [...prev, {}]);
  };

  const removeRow = (index) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
    setRowErrors((prev) => prev.filter((_, i) => i !== index));
  };

  const handleNext = (e) => {
    e.preventDefault();
    const { valid, rowErrors: errs } = validateInquiryItems(items);
    setRowErrors(errs);
    if (!valid) {
      toast('Please fix the highlighted fields before continuing.', 'error');
      return;
    }
    markStepComplete('step2', true);
    onNavigateStep('/enquiry/step-3-review');
  };

  return (
    <EnquiryStepLayout
      currentStepKey="step-2-requirements"
      onBackToDashboard={onBackToDashboard}
      onNavigateStep={onNavigateStep}
    >
      <form onSubmit={handleNext} noValidate className="card" style={{ padding: '1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', gap: '0.75rem', flexWrap: 'wrap' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700 }}>
              Step 2: Material Requirements ({items.length})
            </h2>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Add one or more material line items for {draft.contact.requestedBy || 'this enquiry'}.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={addRow}>
            <Plus size={16} /> Add Item Row
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {items.map((row, idx) => {
            const errs = rowErrors[idx] || {};
            const isBranded = row.itemType === 'Branded';
            const isCustomUnit = row.unit === CUSTOM_UNIT_VALUE;

            return (
              <div
                key={row.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 10,
                  padding: '1rem',
                  background: 'var(--bg)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                  <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                    Item #{idx + 1}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => removeRow(idx)}
                    disabled={items.length <= 1}
                    title={items.length <= 1 ? 'At least one item row is required' : 'Remove item row'}
                    style={{
                      padding: '0.28rem 0.6rem',
                      fontSize: '0.78rem',
                      color: items.length <= 1 ? 'var(--text-muted)' : '#dc2626',
                      opacity: items.length <= 1 ? 0.5 : 1,
                    }}
                  >
                    <Trash2 size={14} /> Remove
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem', alignItems: 'start' }}>
                  <div>
                    <label className="form-label" htmlFor={`enq-date-${idx}`}>Date *</label>
                    <input
                      id={`enq-date-${idx}`}
                      type="date"
                      className="form-input"
                      value={row.date}
                      onChange={(e) => updateItem(idx, { date: e.target.value })}
                      style={errs.date ? { borderColor: '#dc2626' } : undefined}
                    />
                    {errs.date && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.date}</div>}
                  </div>

                  <div>
                    <label className="form-label" htmlFor={`enq-name-${idx}`}>Item Name *</label>
                    <input
                      id={`enq-name-${idx}`}
                      type="text"
                      className="form-input"
                      value={row.itemName}
                      onChange={(e) => updateItem(idx, { itemName: e.target.value })}
                      placeholder="e.g. Copper Wire 2.5mm"
                      style={errs.itemName ? { borderColor: '#dc2626' } : undefined}
                    />
                    {errs.itemName && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.itemName}</div>}
                  </div>

                  <div>
                    <label className="form-label" htmlFor={`enq-qty-${idx}`}>Quantity *</label>
                    <input
                      id={`enq-qty-${idx}`}
                      type="number"
                      min="0"
                      step="any"
                      className="form-input"
                      value={row.quantity}
                      onChange={(e) => updateItem(idx, { quantity: e.target.value })}
                      placeholder="e.g. 10"
                      style={errs.quantity ? { borderColor: '#dc2626' } : undefined}
                    />
                    {errs.quantity && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.quantity}</div>}
                  </div>

                  <div>
                    <label className="form-label" htmlFor={`enq-unit-${idx}`}>Unit of Measurement *</label>
                    <select
                      id={`enq-unit-${idx}`}
                      className="form-input"
                      value={row.unit}
                      onChange={(e) => updateItem(idx, { unit: e.target.value })}
                      style={errs.unit ? { borderColor: '#dc2626' } : undefined}
                    >
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                      <option value={CUSTOM_UNIT_VALUE}>Custom unit…</option>
                    </select>
                    {errs.unit && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.unit}</div>}

                    {isCustomUnit && (
                      <div style={{ marginTop: '0.45rem' }}>
                        <input
                          id={`enq-custom-unit-${idx}`}
                          type="text"
                          className="form-input"
                          value={row.customUnit}
                          onChange={(e) => updateItem(idx, { customUnit: e.target.value })}
                          placeholder="Enter custom unit (e.g. roll)"
                          aria-label="Custom unit"
                          style={errs.customUnit ? { borderColor: '#dc2626' } : undefined}
                        />
                        {errs.customUnit && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.customUnit}</div>}
                      </div>
                    )}
                  </div>

                  <div>
                    <span className="form-label" style={{ display: 'block' }}>Item Type *</span>
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem' }} role="radiogroup" aria-label={`Item Type for row ${idx + 1}`}>
                      {ITEM_TYPES.map((t) => {
                        const selected = row.itemType === t;
                        return (
                          <label
                            key={t}
                            style={{
                              flex: 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '0.4rem',
                              padding: '0.48rem 0.65rem',
                              borderRadius: 8,
                              border: `1px solid ${selected ? 'var(--primary)' : 'var(--border)'}`,
                              background: selected ? 'rgba(59, 130, 246, 0.1)' : 'var(--surface)',
                              color: selected ? 'var(--primary)' : 'var(--text)',
                              fontWeight: selected ? 600 : 500,
                              fontSize: '0.84rem',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="radio"
                              name={`enq-type-${row.id}`}
                              value={t}
                              checked={selected}
                              onChange={() => updateItem(idx, { itemType: t })}
                            />
                            {t}
                          </label>
                        );
                      })}
                    </div>
                    {errs.itemType && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.itemType}</div>}
                  </div>

                  {isBranded && (
                    <div>
                      <label className="form-label" htmlFor={`enq-brand-${idx}`}>Brand Name *</label>
                      <input
                        id={`enq-brand-${idx}`}
                        type="text"
                        className="form-input"
                        value={row.brandName}
                        onChange={(e) => updateItem(idx, { brandName: e.target.value })}
                        placeholder="e.g. Havells, Polycab, SKF"
                        style={errs.brandName ? { borderColor: '#dc2626' } : undefined}
                      />
                      {errs.brandName && <div style={errStyle} role="alert"><AlertCircle size={12} /> {errs.brandName}</div>}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.35rem', gap: '0.75rem', flexWrap: 'wrap', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <button type="button" className="btn btn-secondary" onClick={() => onNavigateStep('/enquiry/step-1-contact-details')}>
            <ArrowLeft size={16} /> Back: Contact Details
          </button>
          <button type="submit" className="btn btn-primary">
            Next: Review &amp; Submit <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </EnquiryStepLayout>
  );
}
