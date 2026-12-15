import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { createEmptyInquiryItem, localToday, validateInquiryItems } from '../utils/inquiries';

const DRAFT_STORAGE_KEY = 'gst_enquiry_draft_v1';

export const ENQUIRY_STEPS = [
  {
    key: 'step-1-contact-details',
    slug: '/enquiry/step-1-contact-details',
    number: 1,
    label: 'Contact Details',
  },
  {
    key: 'step-2-requirements',
    slug: '/enquiry/step-2-requirements',
    number: 2,
    label: 'Requirements',
  },
  {
    key: 'step-3-review',
    slug: '/enquiry/step-3-review',
    number: 3,
    label: 'Review & Submit',
  },
];

const emptyDraft = () => ({
  contact: { requestedBy: '', phone: '', email: '', notes: '' },
  items: [createEmptyInquiryItem(localToday())],
  completedSteps: { step1: false, step2: false },
});

export function validateStep1Contact(contact) {
  const errs = {};
  if (!String(contact?.requestedBy || '').trim()) {
    errs.requestedBy = 'Requester / Contact name is required.';
  }
  const email = String(contact?.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errs.email = 'Enter a valid email address.';
  }
  return { valid: Object.keys(errs).length === 0, errors: errs };
}

const EnquiryContext = createContext(null);

export function EnquiryProvider({ children }) {
  const [draft, setDraft] = useState(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.contact && Array.isArray(parsed.items) && parsed.items.length > 0) {
          return {
            ...emptyDraft(),
            ...parsed,
            completedSteps: { step1: false, step2: false, ...(parsed.completedSteps || {}) },
          };
        }
      }
    } catch { /* ignore storage errors */ }
    return emptyDraft();
  });

  const [confirmation, setConfirmation] = useState(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch { /* ignore storage errors */ }
  }, [draft]);

  const updateContact = useCallback((patch) => {
    setDraft((prev) => ({
      ...prev,
      contact: { ...prev.contact, ...patch },
    }));
  }, []);

  const setItems = useCallback((updater) => {
    setDraft((prev) => ({
      ...prev,
      items: typeof updater === 'function' ? updater(prev.items) : updater,
    }));
  }, []);

  const markStepComplete = useCallback((stepKey, done = true) => {
    setDraft((prev) => ({
      ...prev,
      completedSteps: { ...prev.completedSteps, [stepKey]: done },
    }));
  }, []);

  const resetDraft = useCallback(() => {
    const fresh = emptyDraft();
    setDraft(fresh);
    try { sessionStorage.removeItem(DRAFT_STORAGE_KEY); } catch { /* ignore */ }
  }, []);

  const getFirstIncompleteStepSlug = useCallback(
    (targetKey) => {
      const s1Ok = draft.completedSteps.step1 && validateStep1Contact(draft.contact).valid;
      const s2Ok = draft.completedSteps.step2 && validateInquiryItems(draft.items).valid;
      if (targetKey === 'step-2-requirements' && !s1Ok) {
        return '/enquiry/step-1-contact-details';
      }
      if (targetKey === 'step-3-review') {
        if (!s1Ok) return '/enquiry/step-1-contact-details';
        if (!s2Ok) return '/enquiry/step-2-requirements';
      }
      return null;
    },
    [draft]
  );

  return (
    <EnquiryContext.Provider
      value={{
        draft,
        updateContact,
        setItems,
        markStepComplete,
        resetDraft,
        getFirstIncompleteStepSlug,
        confirmation,
        setConfirmation,
      }}
    >
      {children}
    </EnquiryContext.Provider>
  );
}

export function useEnquiryDraft() {
  const ctx = useContext(EnquiryContext);
  if (!ctx) throw new Error('useEnquiryDraft must be used inside EnquiryProvider');
  return ctx;
}
