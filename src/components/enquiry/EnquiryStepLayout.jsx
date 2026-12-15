import { ArrowLeft, Check, ClipboardList } from 'lucide-react';
import { ENQUIRY_STEPS, useEnquiryDraft } from '../../context/EnquiryContext';

export default function EnquiryStepLayout({ currentStepKey, onBackToDashboard, onNavigateStep, children }) {
  const { draft, confirmation } = useEnquiryDraft();

  const canJumpTo = (step) => {
    if (confirmation) return false;
    if (step.key === 'step-1-contact-details') return true;
    if (step.key === 'step-2-requirements') return draft.completedSteps.step1;
    if (step.key === 'step-3-review') return draft.completedSteps.step1 && draft.completedSteps.step2;
    return false;
  };

  return (
    <div style={{ maxWidth: 1040, margin: '0 auto', paddingBottom: '2.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={onBackToDashboard}>
            <ArrowLeft size={16} /> Back to Inquiries
          </button>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <ClipboardList size={22} color="var(--primary)" /> New Material Enquiry
            </h1>
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Complete each step to record material requirements and generate an Item Requisition Number.
            </p>
          </div>
        </div>
      </div>

      {/* Step Progress Indicator */}
      <nav aria-label="Enquiry steps" className="card" style={{ padding: '0.85rem 1rem', marginBottom: '1.15rem' }}>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem' }}>
          {ENQUIRY_STEPS.map((step) => {
            const isActive = step.key === currentStepKey;
            const isDone =
              (step.number === 1 && draft.completedSteps.step1) ||
              (step.number === 2 && draft.completedSteps.step2) ||
              Boolean(confirmation);
            const clickable = canJumpTo(step) && !isActive;

            return (
              <li key={step.key}>
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && onNavigateStep(step.slug)}
                  aria-current={isActive ? 'step' : undefined}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.55rem',
                    padding: '0.55rem 0.75rem',
                    borderRadius: 8,
                    border: `1px solid ${isActive ? 'var(--primary)' : isDone ? '#10b981' : 'var(--border)'}`,
                    background: isActive ? 'rgba(59, 130, 246, 0.1)' : isDone ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg)',
                    color: isActive ? 'var(--primary)' : 'var(--text)',
                    cursor: clickable ? 'pointer' : 'default',
                    textAlign: 'left',
                    fontSize: '0.85rem',
                    fontWeight: isActive ? 700 : 600,
                  }}
                >
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      flexShrink: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      background: isActive ? 'var(--primary)' : isDone ? '#10b981' : 'var(--border)',
                      color: isActive || isDone ? '#fff' : 'var(--text)',
                    }}
                  >
                    {isDone && !isActive ? <Check size={14} /> : step.number}
                  </span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {step.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {children}
    </div>
  );
}
