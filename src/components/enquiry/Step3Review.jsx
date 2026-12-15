import { useState, useEffect } from 'react';
import { ArrowLeft, CheckCircle2, Copy, Check, Pencil } from 'lucide-react';
import {
  effectiveUnitOf,
  localToday,
  compactDateOf,
  buildUniqueRequisitionNumber,
} from '../../utils/inquiries';
import { getAllInquiries, saveInquiry, incrementInquiryCounter } from '../../store';
import { useEnquiryDraft } from '../../context/EnquiryContext';
import { toast } from '../Toast';
import EnquiryStepLayout from './EnquiryStepLayout';

export default function Step3Review({ onNavigateStep, onBackToDashboard }) {
  const {
    draft,
    resetDraft,
    getFirstIncompleteStepSlug,
    confirmation,
    setConfirmation,
  } = useEnquiryDraft();

  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (confirmation) return;
    const redirectSlug = getFirstIncompleteStepSlug('step-3-review');
    if (redirectSlug) onNavigateStep(redirectSlug, { replace: true });
  }, [confirmation, getFirstIncompleteStepSlug, onNavigateStep]);

  const handleCopy = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast('Requisition number copied to clipboard', 'success');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Could not copy automatically — please copy manually', 'error');
    }
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const primaryDate = draft.items[0]?.date || localToday();
      const existingList = await getAllInquiries().catch(() => []);
      const existingNumbers = new Set(
        (Array.isArray(existingList) ? existingList : [])
          .map((inq) => inq?.requisitionNumber)
          .filter(Boolean)
      );

      let nextSeq = 1;
      try {
        const res = await incrementInquiryCounter(compactDateOf(primaryDate));
        nextSeq = Number(res?.value) || 1;
      } catch {
        nextSeq = existingNumbers.size + 1;
      }

      const requisitionNumber = buildUniqueRequisitionNumber(primaryDate, nextSeq, existingNumbers);
      const inquiry = {
        id: `inq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        requisitionNumber,
        date: primaryDate,
        requestedBy: draft.contact.requestedBy.trim(),
        phone: draft.contact.phone.trim(),
        email: draft.contact.email.trim(),
        notes: draft.contact.notes.trim(),
        items: draft.items.map((it) => ({
          id: it.id,
          date: it.date,
          itemName: it.itemName.trim(),
          quantity: Number(it.quantity),
          unit: effectiveUnitOf(it),
          itemType: it.itemType,
          brandName: it.itemType === 'Branded' ? it.brandName.trim() : '',
        })),
        createdAt: new Date().toISOString(),
      };

      await saveInquiry(inquiry);
      setConfirmation({
        requisitionNumber,
        itemCount: inquiry.items.length,
        date: primaryDate,
      });
      resetDraft();
      toast(`Enquiry saved (${requisitionNumber})`, 'success');
    } catch (err) {
      toast(err?.message || 'Failed to save enquiry', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EnquiryStepLayout
      currentStepKey="step-3-review"
      onBackToDashboard={onBackToDashboard}
      onNavigateStep={onNavigateStep}
    >
      {confirmation ? (
        <div
          className="card"
          role="status"
          style={{
            border: '1px solid #10b981',
            background: 'rgba(16, 185, 129, 0.08)',
            padding: '1.5rem',
          }}
        >
          <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start' }}>
              <CheckCircle2 size={28} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
                  Enquiry Recorded Successfully
                </h2>
                <p style={{ margin: '0.25rem 0 0.75rem', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                  Saved {confirmation.itemCount} line item{confirmation.itemCount === 1 ? '' : 's'} linked to Item Requisition Number:
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <code
                    style={{
                      fontSize: '1.15rem',
                      fontWeight: 700,
                      letterSpacing: '0.03em',
                      padding: '0.4rem 0.85rem',
                      borderRadius: 6,
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      color: 'var(--primary)',
                    }}
                  >
                    {confirmation.requisitionNumber}
                  </code>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleCopy(confirmation.requisitionNumber)}
                  >
                    {copied ? <Check size={15} color="#10b981" /> : <Copy size={15} />}
                    {copied ? 'Copied!' : 'Copy Requisition No.'}
                  </button>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setConfirmation(null);
                  onNavigateStep('/enquiry/step-1-contact-details');
                }}
              >
                Add Another Enquiry
              </button>
              <button type="button" className="btn btn-primary" onClick={onBackToDashboard}>
                View Inquiries Dashboard
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="card" style={{ padding: '1.25rem' }}>
          <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.08rem', fontWeight: 700 }}>
            Step 3: Review &amp; Submit
          </h2>
          <p style={{ margin: '0 0 1.15rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            Verify contact details and material requirements before generating the Item Requisition Number.
          </p>

          {/* Contact Summary */}
          <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '0.9rem 1rem', marginBottom: '1rem', background: 'var(--bg)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <strong style={{ fontSize: '0.9rem' }}>Contact Details</strong>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.78rem' }}
                onClick={() => onNavigateStep('/enquiry/step-1-contact-details')}
              >
                <Pencil size={13} /> Edit
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.5rem', fontSize: '0.85rem' }}>
              <div><span style={{ color: 'var(--text-muted)' }}>Requester:</span> <strong>{draft.contact.requestedBy || '—'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Phone:</span> {draft.contact.phone || '—'}</div>
              <div><span style={{ color: 'var(--text-muted)' }}>Email:</span> {draft.contact.email || '—'}</div>
              <div><span style={{ color: 'var(--text-muted)' }}>Notes:</span> {draft.contact.notes || '—'}</div>
            </div>
          </div>

          {/* Line Items Summary */}
          <div style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '0.9rem 1rem', background: 'var(--bg)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
              <strong style={{ fontSize: '0.9rem' }}>Material Requirements ({draft.items.length})</strong>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.78rem' }}
                onClick={() => onNavigateStep('/enquiry/step-2-requirements')}
              >
                <Pencil size={13} /> Edit Items
              </button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%', background: 'var(--surface)', borderRadius: 8 }}>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Date</th>
                    <th>Item Name</th>
                    <th>Quantity</th>
                    <th>Unit</th>
                    <th>Type</th>
                    <th>Brand Name</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td>{idx + 1}</td>
                      <td>{it.date}</td>
                      <td style={{ fontWeight: 600 }}>{it.itemName}</td>
                      <td>{it.quantity}</td>
                      <td>{effectiveUnitOf(it)}</td>
                      <td>{it.itemType}</td>
                      <td>{it.itemType === 'Branded' ? it.brandName : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.35rem', paddingTop: '1rem', borderTop: '1px solid var(--border)', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={() => onNavigateStep('/enquiry/step-2-requirements')}
            >
              <ArrowLeft size={16} /> Back: Requirements
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={submitting}
              onClick={handleSubmit}
            >
              <CheckCircle2 size={16} />
              {submitting ? 'Generating Requisition No…' : 'Submit & Generate Requisition No.'}
            </button>
          </div>
        </div>
      )}
    </EnquiryStepLayout>
  );
}
