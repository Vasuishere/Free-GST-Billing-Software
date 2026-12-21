// v1.10.87 (#194) - Purchases -> Suppliers: suppliers saved by hand (name,
// GSTIN, address, phone, email, state), listed first in a purchase bill's
// Supplier box. Kept per business, as purchase bills are. A bill keeps its own
// copy of the supplier's details, so editing or deleting one here changes no
// saved bill.
// v1.10.88 (#238) - an opening balance (what you owed them, or they owed you,
// when you started), paid off with "Pay opening balance" on the row: a
// payment on no bill, kept on the supplier (utils/purchasePayments.js).
import { useState, useRef } from 'react';
import { Users, Plus, Edit3, Trash2, Save, IndianRupee, X } from 'lucide-react';
import HelpButton from './HelpButton';
import AccountPicker from './AccountPicker';
import { toast } from './Toast';
import { confirmAction } from './ConfirmModal';
import { saveSupplier, deleteSupplier } from '../store';
import { INDIAN_STATES, decodeGstin, formatCurrency, localToday } from '../utils';
import { PURCHASE_PAYMENT_MODES, purchasePaymentModeName, newPurchasePaymentId, supplierOpeningOf, supplierOpeningDue, supplierOpeningFields, validateSupplierOpening } from '../utils/purchasePayments';

const fyStart = () => supplierOpeningFields({ openingBalance: 1 }, localToday()).openingBalanceDate;
const EMPTY = {
  name: '', legalName: '', gstin: '', pan: '', msmeNumber: '', cin: '',
  address: '', city: '', pin: '', state: '', phone: '', email: '',
  drugLicence: '', isSEZ: false, isComposition: false,
  paymentTermsDays: '', openingBalance: '', openingBalanceType: 'payable',
  bankDetails: {
    accountHolderName: '', bankName: '', branchName: '', accountNumber: '', ifsc: '', upiId: '',
  },
};
const blankForm = (s = {}) => {
  const b = s.bankDetails || {};
  return {
    ...EMPTY,
    ...s,
    bankDetails: {
      ...EMPTY.bankDetails,
      ...b,
      accountNumber: b.accountNumberMasked || b.accountNumber || '',
      ifsc: b.routingCodeMasked || b.ifsc || b.routingCode || '',
    },
    openingBalanceDate: s.openingBalanceDate || fyStart(),
    openingBalanceType: s.openingBalanceType || 'payable',
  };
};
const showDate = (d) => (d ? new Date(`${d}T00:00:00`).toLocaleDateString('en-IN') : '');

// The state a GSTIN is registered in, or '' (short, mistyped or unknown code).
export const gstinState = (gstin) => {
  const d = decodeGstin(gstin);
  return d?.checksumOk && d.state ? d.state : '';
};

export default function SuppliersTab({ suppliers, ownerProfile, onChanged, fromBills = 0, onAddFromBills }) {
  const [form, setForm] = useState(null); // null: closed; else the supplier being added / edited
  const [pay, setPay] = useState(null); // null: closed; else { supplier, amount, date, mode, reference }
  const [verifyingGstin, setVerifyingGstin] = useState(false);
  const [gstinVerifyResult, setGstinVerifyResult] = useState(null);
  const [contactError, setContactError] = useState('');
  const gstinRunRef = useRef(0);
  const openForm = (next) => {
    gstinRunRef.current += 1;
    setVerifyingGstin(false);
    setGstinVerifyResult(null);
    setContactError('');
    setForm(next);
  };
  const closeForm = () => openForm(null);
  const set = (field, value) => {
    if ((field === 'phone' || field === 'email') && contactError) setContactError('');
    setForm(prev => ({ ...prev, [field]: value }));
  };
  const setBank = (field, value) => setForm(prev => ({ ...prev, bankDetails: { ...(prev.bankDetails || {}), [field]: value } }));
  const setGstin = (value) => {
    gstinRunRef.current += 1;
    setVerifyingGstin(false);
    setGstinVerifyResult(null);
    setForm(prev => {
      if (!prev) return prev;
      const gstin = value.toUpperCase();
      const d = decodeGstin(gstin);
      const state = d?.checksumOk && d.state ? d.state : '';
      return {
        ...prev,
        gstin,
        ...(state ? { state } : {}),
        ...(d?.checksumOk && d.pan && !prev.pan ? { pan: d.pan } : {}),
      };
    });
  };
  const verifyGstin = async () => {
    const gstin = String(form?.gstin || '').trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin)) {
      setGstinVerifyResult({ ok: false, message: 'Enter a valid 15-character GSTIN first.' });
      return;
    }
    const run = ++gstinRunRef.current;
    setVerifyingGstin(true);
    setGstinVerifyResult(null);
    try {
      const res = await fetch(`/api/gstin/${encodeURIComponent(gstin)}`);
      let payload = null;
      try { payload = await res.json(); } catch { payload = null; }
      if (run !== gstinRunRef.current) return;
      if (!res.ok || !payload?.success || !payload?.data) {
        setGstinVerifyResult({ ok: false, message: payload?.error || `Verification failed (HTTP ${res.status}).` });
        return;
      }
      const d = payload.data;
      const decoded = decodeGstin(gstin);
      let applied = false;
      setForm(prev => {
        if (!prev || String(prev.gstin || '').trim().toUpperCase() !== gstin) return prev;
        applied = true;
        return {
          ...prev,
          gstin,
          name: prev.name?.trim() || d.trade_name || d.legal_name || '',
          legalName: d.legal_name || prev.legalName || '',
          address: d.formatted_address || d.address || prev.address || '',
          city: d.resolved_city || d.city || prev.city || '',
          pin: d.resolved_pincode || d.pincode || prev.pin || '',
          state: decoded?.state || prev.state || '',
          pan: decoded?.pan || prev.pan || '',
        };
      });
      if (!applied) return;
      setGstinVerifyResult({
        ok: true,
        status: d.status || 'Verified',
        message: d.status === 'Active'
          ? `Verified · ${d.status}${d.taxpayer_type ? ` (${d.taxpayer_type})` : ''}`
          : `GSTIN status: ${d.status || 'Unknown'}${d.taxpayer_type ? ` (${d.taxpayer_type})` : ''}`,
      });
    } catch {
      if (run !== gstinRunRef.current) return;
      setGstinVerifyResult({ ok: false, message: 'Could not reach the GSTIN verification server.' });
    } finally {
      if (run === gstinRunRef.current) setVerifyingGstin(false);
    }
  };

  const save = async () => {
    const name = form.name.trim();
    const gstin = form.gstin.trim().toUpperCase();
    const phone = form.phone.trim();
    const email = form.email.trim();
    const paymentTermsDays = form.paymentTermsDays === '' ? '' : Number(form.paymentTermsDays);
    if (!name) { toast('Supplier name is required', 'warning'); return; }
    if (!phone && !email) {
      const msg = 'Provide either a phone number or an email address';
      setContactError(msg);
      toast(msg, 'warning');
      return;
    }
    if (paymentTermsDays !== '' && (!Number.isInteger(paymentTermsDays) || paymentTermsDays < 0)) {
      toast('Credit terms must be a whole number of days (0 or more)', 'warning');
      return;
    }
    if (gstin && !decodeGstin(gstin)?.checksumOk) { toast('This GSTIN does not look right (15 characters, the last one a check character). Look for a typo.', 'warning'); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('This email address does not look right', 'warning'); return; }
    if (suppliers.some(s => s.id !== form.id && String(s.name || '').trim().toLowerCase() === name.toLowerCase())) {
      toast(`${name} is already saved`, 'warning');
      return;
    }
    const record = {
      ...form,
      name, gstin, email,
      legalName: (form.legalName || '').trim(),
      pan: (form.pan || '').trim().toUpperCase(),
      msmeNumber: (form.msmeNumber || '').trim().toUpperCase(),
      cin: (form.cin || '').trim().toUpperCase(),
      address: form.address.trim(),
      city: (form.city || '').trim(),
      pin: (form.pin || '').trim(),
      phone: form.phone.trim(),
      drugLicence: form.drugLicence.trim(),
      isSEZ: !!form.isSEZ,
      isComposition: !!form.isComposition,
      bankDetails: {
        accountHolderName: (form.bankDetails?.accountHolderName || '').trim(),
        bankName: (form.bankDetails?.bankName || '').trim(),
        branchName: (form.bankDetails?.branchName || '').trim(),
        accountNumber: (form.bankDetails?.accountNumber || '').trim(),
        routingCode: (form.bankDetails?.ifsc || form.bankDetails?.routingCode || '').trim().toUpperCase(),
        upiId: (form.bankDetails?.upiId || '').trim(),
      },
      paymentTermsDays,
      state: gstinState(gstin) || form.state,
      ...supplierOpeningFields(form, localToday()),
      // A new supplier belongs to this business; an edited one keeps its own.
      ownerGstin: form.id ? (form.ownerGstin || '') : (ownerProfile?.gstin || ''),
      ownerName: form.id ? (form.ownerName || '') : (ownerProfile?.businessName || ''),
    };
    const problem = validateSupplierOpening(record);
    if (problem) { toast(problem, 'warning'); return; }
    try {
      await saveSupplier(record);
      toast(form.id ? `${name} updated` : `${name} saved`, 'success');
      closeForm();
      onChanged();
    } catch {
      toast('Could not save the supplier', 'error');
    }
  };

  const remove = async (s) => {
    if (!await confirmAction({
      title: `Delete ${s.name}?`,
      message: 'Purchase bills already saved keep this supplier\'s name, GSTIN and address as they are.',
      confirmLabel: 'Delete',
      tone: 'danger',
    })) return;
    try {
      await deleteSupplier(s.id);
      toast(`${s.name} deleted`, 'success');
      onChanged();
    } catch {
      toast('Could not delete the supplier', 'error');
    }
  };

  const gstinLocked = !!gstinState(form?.gstin);
  const hasOpening = suppliers.some(s => supplierOpeningOf(s) !== 0);

  // Pay opening balance: a payment on no bill, saved on the supplier.
  const openPay = (s) => setPay({ supplier: s, amount: String(supplierOpeningDue(s)), date: localToday(), mode: 'cash', reference: '', accountId: '' });
  const savePayments = async (s, openingPayments, done) => {
    const record = { ...s, openingPayments };
    const problem = validateSupplierOpening(record);
    if (problem) { toast(problem, 'warning'); return false; }
    try {
      await saveSupplier(record);
      toast(done, 'success');
      onChanged();
      return true;
    } catch {
      toast('Could not save the payment', 'error');
      return false;
    }
  };
  const savePay = async () => {
    const s = pay.supplier;
    const x = { id: newPurchasePaymentId(), amount: Math.round(Number(pay.amount) * 100) / 100, date: pay.date, mode: pay.mode, reference: pay.reference.trim(), note: '', recordedAt: new Date().toISOString(),
      // v1.10.88 (#245) - the bank account it was paid from, when one was chosen.
      ...(pay.accountId ? { accountId: pay.accountId } : {}) };
    if (await savePayments(s, [...(s.openingPayments || []), x], `Payment to ${s.name} saved`)) setPay(null);
  };
  const removePay = async (s, x) => {
    if (!await confirmAction({ title: 'Delete this payment?', message: `${formatCurrency(x.amount)} paid on ${showDate(x.date)} goes back into what you owe ${s.name}.`, confirmLabel: 'Delete', tone: 'danger' })) return;
    const rest = (s.openingPayments || []).filter(p => p.id !== x.id);
    if (await savePayments(s, rest, 'Payment deleted')) setPay(prev => (prev ? { ...prev, supplier: { ...s, openingPayments: rest } } : prev));
  };
  // "Rs 5,000 you owe" / "Rs 800 they owe you" / '-'.
  const openingText = (s) => {
    if (supplierOpeningOf(s) === 0) return '-';
    const due = supplierOpeningDue(s);
    return due > 0.005 ? `${formatCurrency(due)} you owe` : due < -0.005 ? `${formatCurrency(-due)} they owe you` : 'Paid';
  };

  return (
    <div className="glass-panel">
      <div className="table-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
        <h3>Suppliers <HelpButton title="Suppliers" doc="purchases#suppliers" size={16} /></h3>
        {/* v1.10.89 (#272) - a bill saves its supplier; this adds those from older bills. */}
        {fromBills > 0 && (
          <button type="button" className="btn btn-secondary" style={{ marginLeft: 'auto' }} onClick={onAddFromBills}
            title="Add every supplier named on your purchase bills that is not in this list, with the GSTIN and address from the latest bill">Add {fromBills} from your bills</button>
        )}
        <button className="btn btn-primary" style={fromBills > 0 ? undefined : { marginLeft: 'auto' }} onClick={() => openForm(blankForm())} title="Save a new supplier's name, GSTIN and contact details"><Plus size={16} /> Add supplier</button>
      </div>
      {suppliers.length === 0 ? (
        <div className="empty-state">
          <Users size={48} />
          <p>No suppliers saved yet. A supplier is added when you save a purchase bill, or add one here: their GSTIN and address then fill in on a purchase bill when you pick the name.</p>
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table" style={{ minWidth: '740px' }}>
            <thead>
              <tr><th>Name</th><th>GSTIN</th><th>State</th><th>Phone</th><th>Email</th><th>Credit terms</th>{hasOpening && <th title="What is left of the opening balance">Opening balance</th>}<th className="col-center">Actions</th></tr>
            </thead>
            <tbody>
              {suppliers.map(s => (
                <tr key={s.id}>
                  <td className="font-medium" style={{ whiteSpace: 'normal', minWidth: 170, overflowWrap: 'anywhere' }}>{s.name}
                    {s.address && <div className="text-muted" style={{ fontSize: '0.75rem', fontWeight: 400 }}>{s.address}</div>}</td>
                  <td className="text-muted" style={{ fontSize: '0.78rem' }}>{s.gstin || '-'}</td>
                  <td className="text-muted">{s.state || '-'}</td>
                  <td className="text-muted">{s.phone || '-'}</td>
                  <td className="text-muted" style={{ wordBreak: 'break-all' }}>{s.email || '-'}</td>
                  <td className="text-muted" style={{ whiteSpace: 'nowrap' }}>
                    {s.paymentTermsDays === '' || s.paymentTermsDays === undefined || s.paymentTermsDays === null
                      ? '-'
                      : Number(s.paymentTermsDays) === 0 ? 'On receipt' : `${s.paymentTermsDays} days`}
                  </td>
                  {hasOpening && <td style={{ whiteSpace: 'nowrap' }}>{openingText(s)}</td>}
                  <td>
                    <div className="table-actions" style={{ justifyContent: 'center' }}>
                      {supplierOpeningOf(s) > 0 && (
                        <button className="icon-btn icon-btn-green" onClick={() => openPay(s)} title="Pay opening balance: record a payment against what you owed them when you started" aria-label={`Pay opening balance to ${s.name}`}><IndianRupee size={15} /></button>
                      )}
                      <button className="icon-btn icon-btn-blue" onClick={() => openForm(blankForm(s))} title="Edit" aria-label={`Edit supplier ${s.name}`}><Edit3 size={15} /></button>
                      <button className="icon-btn icon-btn-red" onClick={() => remove(s)} title="Delete" aria-label={`Delete supplier ${s.name}`}><Trash2 size={15} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="modal-overlay" onClick={closeForm}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '560px' }}>
            <h3 className="section-title">{form.id ? 'Edit supplier' : 'Add supplier'}</h3>
            {/* Four columns, one on a phone (.form-fit). */}
            <div className="grid form-fit gap-4">
              <div className="form-group form-half">
                <label className="form-label" htmlFor="sup-name">Supplier name *</label>
                <input id="sup-name" type="text" className="form-input" value={form.name} onChange={e => set('name', e.target.value)} autoFocus />
              </div>
              <div className="form-group form-half">
                <label className="form-label" htmlFor="sup-gstin">GSTIN</label>
                <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                  <input id="sup-gstin" type="text" className="form-input" value={form.gstin} maxLength={15}
                    onChange={e => setGstin(e.target.value)} placeholder="15-digit GSTIN (optional)" />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={verifyGstin}
                    disabled={verifyingGstin || !form.gstin.trim()}
                    title="Verify GSTIN and auto-fill legal name, address, city, PIN, state and PAN"
                    style={{ whiteSpace: 'nowrap', padding: '0.45rem 0.75rem', fontSize: '0.78rem' }}
                  >
                    {verifyingGstin ? 'Checking…' : 'Verify'}
                  </button>
                </div>
                {gstinVerifyResult && (
                  <small style={{ color: gstinVerifyResult.ok ? (gstinVerifyResult.status === 'Active' ? '#059669' : '#d97706') : '#dc2626', fontSize: '0.72rem', display: 'block', marginTop: '0.2rem' }}>
                    {gstinVerifyResult.ok ? '✓ ' : '⚠ '}{gstinVerifyResult.message}
                  </small>
                )}
              </div>
              <div className="form-group form-half">
                <label className="form-label" htmlFor="sup-legal-name">Legal / Registered name</label>
                <input id="sup-legal-name" type="text" className="form-input" value={form.legalName || ''} onChange={e => set('legalName', e.target.value)} placeholder="As on GST certificate" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-state">State</label>
                <select id="sup-state" className="form-input" value={form.state} disabled={gstinLocked}
                  title={gstinLocked ? 'From the GSTIN' : undefined} onChange={e => set('state', e.target.value)}>
                  <option value="">-</option>
                  {INDIAN_STATES.map(st => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div className="form-group form-half">
                <label className="form-label" htmlFor="sup-address">Address</label>
                <input id="sup-address" type="text" className="form-input" value={form.address} onChange={e => set('address', e.target.value)} placeholder="Street, locality" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-city">City</label>
                <input id="sup-city" type="text" className="form-input" value={form.city || ''} onChange={e => set('city', e.target.value)} placeholder="e.g. Silvassa" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-pin">PIN code</label>
                <input id="sup-pin" type="text" className="form-input" maxLength={6} inputMode="numeric" value={form.pin || ''} onChange={e => set('pin', e.target.value)} placeholder="6 digits" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-pan">PAN</label>
                <input id="sup-pan" type="text" className="form-input" maxLength={10} value={form.pan || ''} onChange={e => set('pan', e.target.value.toUpperCase())} placeholder="e.g. AAAAA1234A" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-msme">MSME / Udyam no.</label>
                <input id="sup-msme" type="text" className="form-input" value={form.msmeNumber || ''} onChange={e => set('msmeNumber', e.target.value.toUpperCase())} placeholder="UDYAM-..." />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-cin">CIN / Reg. no.</label>
                <input id="sup-cin" type="text" className="form-input" value={form.cin || ''} onChange={e => set('cin', e.target.value.toUpperCase())} placeholder="Optional" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-phone">Phone <span className="text-muted" style={{ fontWeight: 400 }}>(phone or email *)</span></label>
                <input id="sup-phone" type="tel" className="form-input" style={contactError ? { borderColor: '#dc2626' } : undefined} value={form.phone} onChange={e => set('phone', e.target.value)} />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-email">Email <span className="text-muted" style={{ fontWeight: 400 }}>(phone or email *)</span></label>
                <input id="sup-email" type="email" className="form-input" style={contactError ? { borderColor: '#dc2626' } : undefined} value={form.email} onChange={e => set('email', e.target.value)} />
              </div>
              {contactError && (
                <small style={{ color: '#dc2626', fontSize: '0.75rem', gridColumn: '1 / -1', marginTop: '-0.35rem' }} role="alert">
                  {contactError}
                </small>
              )}
              <div className="form-group">
                <label className="form-label" htmlFor="sup-payment-terms">Credit terms (days)</label>
                <input id="sup-payment-terms" type="number" min="0" step="1" className="form-input" value={form.paymentTermsDays}
                  onChange={e => set('paymentTermsDays', e.target.value)} placeholder="e.g. 10"
                  title="Days after the supplier bill date before payment is due. Leave blank if not set." />
              </div>
              {/* v1.10.89 (#277) */}
              <div className="form-group">
                <label className="form-label" htmlFor="sup-dl">Drug licence no.</label>
                <input id="sup-dl" type="text" className="form-input" value={form.drugLicence} maxLength={80} onChange={e => set('drugLicence', e.target.value)}
                  placeholder="e.g. 20B/1234, 21B/1235" title="For medicines: this supplier's drug licence number" />
              </div>
              {/* v1.10.88 (#238) - opening balance, optional. */}
              <div className="form-group">
                <label className="form-label" htmlFor="sup-opening">Opening balance <HelpButton title="Supplier opening balance" doc="purchases#supplier-opening-balance" size={14} /></label>
                <input id="sup-opening" type="number" min="0" step="any" className="form-input" value={form.openingBalance} placeholder="0"
                  onChange={e => set('openingBalance', e.target.value)} title="What you owed this supplier, or they owed you, when you started using this app" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-opening-date">As on</label>
                <input id="sup-opening-date" type="date" className="form-input" value={form.openingBalanceDate}
                  onChange={e => set('openingBalanceDate', e.target.value)} title="The date of that balance" />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="sup-opening-type">It is</label>
                <select id="sup-opening-type" className="form-input" value={form.openingBalanceType}
                  onChange={e => set('openingBalanceType', e.target.value)} title="Who owes whom">
                  <option value="payable">You owe them</option>
                  <option value="receivable">They owe you</option>
                </select>
              </div>
              <div className="form-group" style={{ gridColumn: '1 / -1', display: 'flex', gap: '1.25rem', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', cursor: 'pointer', margin: 0 }}>
                  <input type="checkbox" checked={!!form.isSEZ} onChange={e => set('isSEZ', e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--primary)' }} />
                  <span>SEZ unit / Developer</span>
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', cursor: 'pointer', margin: 0 }}>
                  <input type="checkbox" checked={!!form.isComposition} onChange={e => set('isComposition', e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--primary)' }} />
                  <span>Composition scheme</span>
                </label>
              </div>
              <div className="form-group" style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border)', paddingTop: '0.7rem', marginTop: '0.2rem' }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>
                  Bank Details (for vendor payments)
                </div>
                <div className="grid form-fit gap-3">
                  <div className="form-group">
                    <label className="form-label" htmlFor="sup-bank-holder">Account holder</label>
                    <input id="sup-bank-holder" type="text" className="form-input" value={form.bankDetails?.accountHolderName || ''} onChange={e => setBank('accountHolderName', e.target.value)} placeholder="Beneficiary name" />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="sup-bank-name">Bank name</label>
                    <input id="sup-bank-name" type="text" className="form-input" value={form.bankDetails?.bankName || ''} onChange={e => setBank('bankName', e.target.value)} placeholder="e.g. HDFC Bank" />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="sup-bank-acc">Account number</label>
                    <input id="sup-bank-acc" type="text" className="form-input" value={form.bankDetails?.accountNumber || ''} onChange={e => setBank('accountNumber', e.target.value)} placeholder="Account no." />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="sup-bank-ifsc">IFSC code</label>
                    <input id="sup-bank-ifsc" type="text" className="form-input" value={form.bankDetails?.ifsc || ''} onChange={e => setBank('ifsc', e.target.value.toUpperCase())} placeholder="e.g. HDFC0001234" />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="sup-bank-branch">Branch</label>
                    <input id="sup-bank-branch" type="text" className="form-input" value={form.bankDetails?.branchName || ''} onChange={e => setBank('branchName', e.target.value)} placeholder="Branch name" />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="sup-bank-upi">UPI ID</label>
                    <input id="sup-bank-upi" type="text" className="form-input" value={form.bankDetails?.upiId || ''} onChange={e => setBank('upiId', e.target.value)} placeholder="vendor@upi" />
                  </div>
                </div>
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <button className="btn btn-secondary" onClick={closeForm} title="Close without saving">Cancel</button>
              <button className="btn btn-primary" onClick={save} title={form.id ? 'Save the changes to this supplier' : 'Save this supplier'}><Save size={16} /> {form.id ? 'Update' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}

      {pay && (
        <div className="modal-overlay" onClick={() => setPay(null)}>
          <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
              <h3 className="section-title" style={{ margin: 0 }}>Pay opening balance <HelpButton title="Supplier opening balance" doc="purchases#supplier-opening-balance" size={16} /></h3>
              <button type="button" className="icon-btn" onClick={() => setPay(null)} title="Close" aria-label="Close"><X size={18} /></button>
            </div>
            <p className="text-muted" style={{ fontSize: '0.85rem' }}>
              {pay.supplier.name}: {formatCurrency(supplierOpeningOf(pay.supplier))} as on {showDate(pay.supplier.openingBalanceDate)}, still to pay <strong>{formatCurrency(supplierOpeningDue(pay.supplier))}</strong>.
            </p>
            {(pay.supplier.openingPayments || []).length > 0 && (
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 0.75rem', fontSize: '0.85rem' }}>
                {pay.supplier.openingPayments.map(x => (
                  <li key={x.id} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>{showDate(x.date)} · {formatCurrency(x.amount)} · {purchasePaymentModeName(x.mode)}{x.reference ? ` ${x.reference}` : ''}</span>
                    <button className="icon-btn icon-btn-red" onClick={() => removePay(pay.supplier, x)} title="Delete this payment" aria-label="Delete this payment"><Trash2 size={14} /></button>
                  </li>
                ))}
              </ul>
            )}
            {supplierOpeningDue(pay.supplier) > 0.005 && (<>
              <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <div className="form-group">
                  <label className="form-label" htmlFor="sup-pay-amount">Amount</label>
                  <input id="sup-pay-amount" type="number" min="0" step="any" className="form-input" value={pay.amount} onChange={e => setPay(p => ({ ...p, amount: e.target.value }))} title="How much you paid" />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="sup-pay-date">Date</label>
                  <input id="sup-pay-date" type="date" className="form-input" value={pay.date} onChange={e => setPay(p => ({ ...p, date: e.target.value }))} title="The day you paid" />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="sup-pay-mode">Paid by</label>
                  <select id="sup-pay-mode" className="form-input" value={pay.mode} onChange={e => setPay(p => ({ ...p, mode: e.target.value }))} title="A cash payment also shows in the Cash book">
                    {PURCHASE_PAYMENT_MODES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </div>
                <AccountPicker mode={pay.mode} value={pay.accountId} onChange={(v) => setPay(p => ({ ...p, accountId: v }))} id="sup-pay-account" label="From account" />
                <div className="form-group">
                  <label className="form-label" htmlFor="sup-pay-ref">Reference / cheque no.</label>
                  <input id="sup-pay-ref" type="text" className="form-input" maxLength={60} value={pay.reference} onChange={e => setPay(p => ({ ...p, reference: e.target.value }))} title="Optional: UTR, cheque number or a note" />
                </div>
              </div>
              <div className="flex gap-2 justify-end mt-4">
                <button className="btn btn-secondary" onClick={() => setPay(null)} title="Close without saving">Cancel</button>
                <button className="btn btn-primary" onClick={savePay} title="Save this payment against the opening balance"><Save size={16} /> Save payment</button>
              </div>
            </>)}
          </div>
        </div>
      )}
    </div>
  );
}
