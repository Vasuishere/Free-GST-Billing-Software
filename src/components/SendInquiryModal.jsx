import { useState } from 'react';
import { ArrowLeft, Mail, MessageCircle, X } from 'lucide-react';
import { buildInquiryRequestMessage, normalizeWhatsAppNumber } from '../utils/inquiries';

const errorStyle = {
  color: '#dc2626',
  fontSize: '0.76rem',
  marginTop: '0.3rem',
};

const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());

export default function SendInquiryModal({ inquiry, onClose }) {
  const items = Array.isArray(inquiry.items) ? inquiry.items : [];
  const [selectedIndexes, setSelectedIndexes] = useState(() => new Set());
  const [channel, setChannel] = useState(null);
  const [email, setEmail] = useState('');
  const [whatsAppNumber, setWhatsAppNumber] = useState('');

  const selectedItems = items.filter((_, index) => selectedIndexes.has(index));
  const message = buildInquiryRequestMessage(inquiry, selectedItems);
  const subject = `Material Inquiry - ${inquiry.requisitionNumber}`;
  const emailHref = `mailto:${encodeURIComponent(email.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
  const whatsAppDigits = normalizeWhatsAppNumber(whatsAppNumber);
  const whatsAppHref = whatsAppDigits
    ? `https://wa.me/${whatsAppDigits}?text=${encodeURIComponent(message)}`
    : '';

  const toggleItem = (index) => {
    setSelectedIndexes((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIndexes((previous) => (
      previous.size === items.length
        ? new Set()
        : new Set(items.map((_, index) => index))
    ));
  };

  return (
    <div className="modal-overlay" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="send-inquiry-title"
        onClick={(event) => event.stopPropagation()}
        style={{ maxWidth: 720, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1rem' }}>
          <div>
            <h2 id="send-inquiry-title" style={{ margin: 0, fontSize: '1.1rem' }}>Send Inquiry</h2>
            <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Select the line items to request a quotation for {inquiry.requisitionNumber}.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {!channel ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.65rem' }}>
              <strong style={{ fontSize: '0.86rem' }}>Choose line items ({selectedItems.length} selected)</strong>
              <button type="button" className="btn btn-secondary" onClick={toggleAll} style={{ fontSize: '0.78rem', padding: '0.3rem 0.6rem' }}>
                {selectedIndexes.size === items.length ? 'Clear selection' : 'Select all'}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: 360, overflowY: 'auto' }}>
              {items.map((item, index) => (
                <label
                  key={item.id || index}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.65rem',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '0.7rem',
                    background: selectedIndexes.has(index) ? 'rgba(59,130,246,0.08)' : 'var(--surface)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={selectedIndexes.has(index)}
                    onChange={() => toggleItem(index)}
                    aria-label={`Select ${item.itemName}`}
                    style={{ marginTop: '0.2rem' }}
                  />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>{item.itemName}</strong>
                    <span style={{ color: 'var(--text-muted)' }}> — {item.quantity} {item.unit}</span>
                    <span style={{ display: 'block', marginTop: '0.15rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {item.itemType === 'Branded' ? `Branded${item.brandName ? `: ${item.brandName}` : ''}` : 'Generic'}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              {selectedItems.length > 0 && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setChannel('email')}>
                    <Mail size={15} /> via Email
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setChannel('whatsapp')}>
                    <MessageCircle size={15} /> via WhatsApp
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setChannel(null)} style={{ marginBottom: '1rem', fontSize: '0.8rem', padding: '0.35rem 0.65rem' }}>
              <ArrowLeft size={14} /> Back to item selection
            </button>

            <div style={{ marginBottom: '0.8rem' }}>
              <strong>{selectedItems.length} item{selectedItems.length === 1 ? '' : 's'} selected</strong>
            </div>

            {channel === 'email' ? (
              <div>
                <label className="form-label" htmlFor="send-inquiry-email">Vendor email address *</label>
                <input
                  id="send-inquiry-email"
                  type="email"
                  className="form-input"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="vendor@example.com"
                  aria-invalid={Boolean(email) && !validEmail(email)}
                  style={Boolean(email) && !validEmail(email) ? { borderColor: '#dc2626' } : undefined}
                />
                {Boolean(email) && !validEmail(email) && <div style={errorStyle} role="alert">Enter a valid email address.</div>}
                <p style={{ margin: '0.45rem 0 0', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                  This opens a prefilled email draft in your default mail app. Review it and press Send there.
                </p>
              </div>
            ) : (
              <div>
                <label className="form-label" htmlFor="send-inquiry-whatsapp">Vendor WhatsApp number *</label>
                <input
                  id="send-inquiry-whatsapp"
                  type="tel"
                  className="form-input"
                  value={whatsAppNumber}
                  onChange={(event) => setWhatsAppNumber(event.target.value)}
                  placeholder="+91 98765 43210"
                  aria-invalid={Boolean(whatsAppNumber) && !whatsAppDigits}
                  style={Boolean(whatsAppNumber) && !whatsAppDigits ? { borderColor: '#dc2626' } : undefined}
                />
                {Boolean(whatsAppNumber) && !whatsAppDigits && (
                  <div style={errorStyle} role="alert">Enter a valid number with country code. A 10-digit Indian number is accepted.</div>
                )}
                <p style={{ margin: '0.45rem 0 0', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                  WhatsApp opens with the message ready. Review it and press Send in WhatsApp.
                </p>
              </div>
            )}

            <details style={{ marginTop: '1rem' }}>
              <summary style={{ cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>Preview message</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 240, overflowY: 'auto', padding: '0.75rem', borderRadius: 8, background: 'var(--bg)', fontFamily: 'inherit', fontSize: '0.8rem' }}>
                {message}
              </pre>
            </details>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              {channel === 'email' ? (
                validEmail(email) ? (
                  <a className="btn btn-primary" href={emailHref} target="_blank" rel="noopener noreferrer">
                    <Mail size={15} /> Open email draft
                  </a>
                ) : (
                  <button type="button" className="btn btn-primary" disabled>Open email draft</button>
                )
              ) : (
                whatsAppHref ? (
                  <a className="btn btn-primary" href={whatsAppHref} target="_blank" rel="noopener noreferrer">
                    <MessageCircle size={15} /> Open WhatsApp
                  </a>
                ) : (
                  <button type="button" className="btn btn-primary" disabled>Open WhatsApp</button>
                )
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
