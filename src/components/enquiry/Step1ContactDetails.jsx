import { useState } from 'react';
import { ArrowRight, AlertCircle } from 'lucide-react';
import { useEnquiryDraft, validateStep1Contact } from '../../context/EnquiryContext';
import EnquiryStepLayout from './EnquiryStepLayout';

const errStyle = {
  color: '#dc2626',
  fontSize: '0.76rem',
  marginTop: '0.25rem',
  display: 'flex',
  alignItems: 'center',
  gap: '0.25rem',
};

export default function Step1ContactDetails({ onNavigateStep, onBackToDashboard }) {
  const { draft, updateContact, markStepComplete, setConfirmation } = useEnquiryDraft();
  const [errors, setErrors] = useState({});

  const handleChange = (field, value) => {
    setConfirmation(null);
    updateContact({ [field]: value });
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const handleNext = (e) => {
    e.preventDefault();
    const res = validateStep1Contact(draft.contact);
    setErrors(res.errors);
    if (!res.valid) return;
    markStepComplete('step1', true);
    onNavigateStep('/enquiry/step-2-requirements');
  };

  return (
    <EnquiryStepLayout
      currentStepKey="step-1-contact-details"
      onBackToDashboard={onBackToDashboard}
      onNavigateStep={onNavigateStep}
    >
      <form onSubmit={handleNext} noValidate className="card" style={{ padding: '1.25rem' }}>
        <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.08rem', fontWeight: 700 }}>
          Step 1: Contact Details
        </h2>
        <p style={{ margin: '0 0 1.1rem', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          Enter who is requesting this material inquiry.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
          <div>
            <label className="form-label" htmlFor="enq-requested-by">Requester / Contact Name *</label>
            <input
              id="enq-requested-by"
              type="text"
              className="form-input"
              value={draft.contact.requestedBy}
              onChange={(e) => handleChange('requestedBy', e.target.value)}
              placeholder="e.g. Rajesh Sharma / Site B"
              style={errors.requestedBy ? { borderColor: '#dc2626' } : undefined}
            />
            {errors.requestedBy && (
              <div style={errStyle} role="alert"><AlertCircle size={12} /> {errors.requestedBy}</div>
            )}
          </div>

          <div>
            <label className="form-label" htmlFor="enq-phone">Phone Number (Optional)</label>
            <input
              id="enq-phone"
              type="tel"
              className="form-input"
              value={draft.contact.phone}
              onChange={(e) => handleChange('phone', e.target.value)}
              placeholder="e.g. +91 98765 43210"
            />
          </div>

          <div>
            <label className="form-label" htmlFor="enq-email">Email Address (Optional)</label>
            <input
              id="enq-email"
              type="email"
              className="form-input"
              value={draft.contact.email}
              onChange={(e) => handleChange('email', e.target.value)}
              placeholder="e.g. procurement@company.com"
              style={errors.email ? { borderColor: '#dc2626' } : undefined}
            />
            {errors.email && (
              <div style={errStyle} role="alert"><AlertCircle size={12} /> {errors.email}</div>
            )}
          </div>

          <div>
            <label className="form-label" htmlFor="enq-notes">Notes / Reference (Optional)</label>
            <input
              id="enq-notes"
              type="text"
              className="form-input"
              value={draft.contact.notes}
              onChange={(e) => handleChange('notes', e.target.value)}
              placeholder="Urgency, delivery location, or project"
            />
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.35rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <button type="button" className="btn btn-secondary" onClick={onBackToDashboard}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Next: Requirements <ArrowRight size={16} />
          </button>
        </div>
      </form>
    </EnquiryStepLayout>
  );
}
