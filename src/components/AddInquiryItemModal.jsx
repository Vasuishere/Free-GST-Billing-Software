import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import {
  COMMON_UNITS,
  CUSTOM_UNIT_VALUE,
  ITEM_TYPES,
  createEmptyInquiryItem,
  effectiveUnitOf,
  validateInquiryItems,
} from '../utils/inquiries';

const errorStyle = {
  color: '#dc2626',
  fontSize: '0.76rem',
  marginTop: '0.25rem',
};

export default function AddInquiryItemModal({ inquiry, onAdd, onClose }) {
  const [item, setItem] = useState(() => createEmptyInquiryItem());
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const updateItem = (patch) => {
    setItem((prev) => ({
      ...prev,
      ...patch,
      ...(patch.itemType === 'Generic' ? { brandName: '' } : {}),
      ...(patch.unit && patch.unit !== CUSTOM_UNIT_VALUE ? { customUnit: '' } : {}),
    }));
    setErrors((prev) => {
      const next = { ...prev };
      Object.keys(patch).forEach((key) => delete next[key]);
      if (patch.itemType === 'Generic') delete next.brandName;
      if (patch.unit && patch.unit !== CUSTOM_UNIT_VALUE) delete next.customUnit;
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const result = validateInquiryItems([item]);
    setErrors(result.rowErrors[0] || {});
    if (!result.valid) return;

    setSaving(true);
    try {
      const added = await onAdd({
        id: item.id,
        date: item.date,
        itemName: item.itemName.trim(),
        quantity: Number(item.quantity),
        unit: effectiveUnitOf(item),
        itemType: item.itemType,
        brandName: item.itemType === 'Branded' ? item.brandName.trim() : '',
      });
      if (added) onClose();
    } finally {
      setSaving(false);
    }
  };

  const isCustomUnit = item.unit === CUSTOM_UNIT_VALUE;
  const fieldStyle = (field) => errors[field] ? { borderColor: '#dc2626' } : undefined;

  return (
    <div
      className="modal-overlay"
      onClick={(event) => { if (!saving && event.target === event.currentTarget) onClose(); }}
    >
      <form
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-inquiry-item-title"
        noValidate
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        style={{ maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <h2 id="add-inquiry-item-title" style={{ margin: 0, fontSize: '1.1rem' }}>Add line item</h2>
            <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Add another requirement to {inquiry.requisitionNumber}.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={saving} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.9rem' }}>
          <div>
            <label className="form-label" htmlFor="add-inquiry-item-date">Date *</label>
            <input
              id="add-inquiry-item-date"
              type="date"
              className="form-input"
              value={item.date}
              onChange={(event) => updateItem({ date: event.target.value })}
              style={fieldStyle('date')}
            />
            {errors.date && <div style={errorStyle} role="alert">{errors.date}</div>}
          </div>

          <div>
            <label className="form-label" htmlFor="add-inquiry-item-name">Item name *</label>
            <input
              id="add-inquiry-item-name"
              className="form-input"
              value={item.itemName}
              onChange={(event) => updateItem({ itemName: event.target.value })}
              placeholder="e.g. Copper Wire 2.5mm"
              style={fieldStyle('itemName')}
            />
            {errors.itemName && <div style={errorStyle} role="alert">{errors.itemName}</div>}
          </div>

          <div>
            <label className="form-label" htmlFor="add-inquiry-item-quantity">Quantity *</label>
            <input
              id="add-inquiry-item-quantity"
              type="number"
              min="0"
              step="any"
              className="form-input"
              value={item.quantity}
              onChange={(event) => updateItem({ quantity: event.target.value })}
              placeholder="e.g. 10"
              style={fieldStyle('quantity')}
            />
            {errors.quantity && <div style={errorStyle} role="alert">{errors.quantity}</div>}
          </div>

          <div>
            <label className="form-label" htmlFor="add-inquiry-item-unit">Unit *</label>
            <select
              id="add-inquiry-item-unit"
              className="form-input"
              value={item.unit}
              onChange={(event) => updateItem({ unit: event.target.value })}
              style={fieldStyle('unit')}
            >
              {COMMON_UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              <option value={CUSTOM_UNIT_VALUE}>Custom unit…</option>
            </select>
            {errors.unit && <div style={errorStyle} role="alert">{errors.unit}</div>}
            {isCustomUnit && (
              <>
                <input
                  type="text"
                  className="form-input"
                  value={item.customUnit}
                  onChange={(event) => updateItem({ customUnit: event.target.value })}
                  placeholder="Enter custom unit"
                  aria-label="Custom unit"
                  style={{ ...fieldStyle('customUnit'), marginTop: '0.45rem' }}
                />
                {errors.customUnit && <div style={errorStyle} role="alert">{errors.customUnit}</div>}
              </>
            )}
          </div>

          <div>
            <label className="form-label" htmlFor="add-inquiry-item-type">Item type *</label>
            <select
              id="add-inquiry-item-type"
              className="form-input"
              value={item.itemType}
              onChange={(event) => updateItem({ itemType: event.target.value })}
              style={fieldStyle('itemType')}
            >
              {ITEM_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            {errors.itemType && <div style={errorStyle} role="alert">{errors.itemType}</div>}
          </div>

          {item.itemType === 'Branded' && (
            <div>
              <label className="form-label" htmlFor="add-inquiry-item-brand">Brand name *</label>
              <input
                id="add-inquiry-item-brand"
                className="form-input"
                value={item.brandName}
                onChange={(event) => updateItem({ brandName: event.target.value })}
                placeholder="e.g. Havells, Polycab, SKF"
                style={fieldStyle('brandName')}
              />
              {errors.brandName && <div style={errorStyle} role="alert">{errors.brandName}</div>}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            <Plus size={16} /> {saving ? 'Adding…' : 'Add to Inquiry'}
          </button>
        </div>
      </form>
    </div>
  );
}
