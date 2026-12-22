import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, Mail, MessageCircle, Send, X } from 'lucide-react';
import { getAllSuppliers, getAllVendors, getProfile } from '../store';
import { getDefaultDispatchId, getDispatchAddresses, resolveDispatchAddress } from '../utils/dispatchAddresses';
import { buildInquiryRequestMessage, normalizeWhatsAppNumber } from '../utils/inquiries';
import {
  QUOTATION_IMPORTANT_NOTES,
  QUOTATION_INCLUDE_ITEMS,
  buildVendorInquiryEmail,
  formatAddressText,
  formatInquiryProductName,
  formatInquiryProductSpecs,
  formatInquiryQuantity,
} from '../utils/inquiryEmailTemplate';
import { toast } from './Toast';

const errorStyle = {
  color: '#dc2626',
  fontSize: '0.76rem',
  marginTop: '0.3rem',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validateEmailList = (raw) => {
  const parts = String(raw || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.length <= 10 && parts.every((p) => EMAIL_RE.test(p));
};

const mergeVendorList = (vendors, suppliers) => {
  const seen = new Set();
  const list = [];
  const pushParty = (party, source) => {
    const name = String(party?.name || party?.companyName || party?.businessName || '').trim();
    const email = String(party?.email || '').trim();
    const phone = String(party?.phone || '').trim();
    if (!name && !email) return;
    const key = `${name.toLowerCase()}|${email.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    list.push({
      id: party?.id || key,
      name: name || email,
      email,
      phone,
      source,
    });
  };
  for (const v of Array.isArray(vendors) ? vendors : []) pushParty(v, 'Vendor');
  for (const s of Array.isArray(suppliers) ? suppliers : []) pushParty(s, 'Supplier');
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
};

export default function SendInquiryModal({ inquiry, onClose }) {
  const items = useMemo(() => (Array.isArray(inquiry?.items) ? inquiry.items : []), [inquiry]);
  const [selectedIndexes, setSelectedIndexes] = useState(() => new Set());
  const [customSpecs, setCustomSpecs] = useState({});
  const [step, setStep] = useState('items'); // 'items' | 'vendor' | 'preview' | 'whatsapp'

  const [vendors, setVendors] = useState([]);
  const [addressOptions, setAddressOptions] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('office');
  const [gmailStatus, setGmailStatus] = useState({ checked: false, configured: true, senderEmail: '' });

  const [selectedVendorKey, setSelectedVendorKey] = useState('');
  const [vendorSearch, setVendorSearch] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [email, setEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [gstEmail, setGstEmail] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [shipmentAddress, setShipmentAddress] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [subject, setSubject] = useState('');

  const [sending, setSending] = useState(false);
  const [sentResult, setSentResult] = useState(null);
  const [whatsAppNumber, setWhatsAppNumber] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      getAllVendors().catch(() => []),
      getAllSuppliers().catch(() => []),
      getProfile().catch(() => null),
      fetch('/api/inquiries/send-email', { credentials: 'include', cache: 'no-store' })
        .then((r) => r.json().catch(() => null))
        .catch(() => null),
    ]).then(([vendorRows, supplierRows, prof, emailCfg]) => {
      if (!active) return;
      setVendors(mergeVendorList(vendorRows, supplierRows));

      const bizName = String(prof?.businessName || '').trim();
      setCompanyName((prev) => prev || bizName);
      setGstin((prev) => prev || String(prof?.gstin || '').trim());
      setGstEmail((prev) => prev || String(prof?.email || '').trim());
      setSenderName((prev) => prev || bizName || String(prof?.contactName || '').trim());
      setSenderPhone((prev) => prev || String(prof?.phone || '').trim());

      const cfgEmail = String(emailCfg?.senderEmail || '').trim();
      if (emailCfg && typeof emailCfg.configured === 'boolean') {
        setGmailStatus({ checked: true, configured: emailCfg.configured, senderEmail: cfgEmail });
      }
      setSenderEmail((prev) => prev || cfgEmail || String(prof?.email || '').trim());

      if (prof) {
        const primary = resolveDispatchAddress(prof, 'office');
        const primaryText = formatAddressText(primary);
        if (primaryText) setBillingAddress((prev) => prev || primaryText);
        const extra = getDispatchAddresses(prof).map((addr) => resolveDispatchAddress(prof, addr.id));
        const opts = [primary, ...extra]
          .map((entry) => ({
            id: entry.id,
            label: entry.label,
            text: formatAddressText(entry),
          }))
          .filter((entry) => entry.text);
        setAddressOptions(opts);
        const defId = getDefaultDispatchId(prof);
        const defOpt = opts.find((o) => o.id === defId) || opts[0];
        if (defOpt) {
          setSelectedAddressId(defOpt.id);
          setShipmentAddress((prev) => prev || defOpt.text);
        }
      }
    });
    return () => { active = false; };
  }, []);

  const selectedItems = useMemo(
    () =>
      items
        .map((item, idx) => ({ item, idx }))
        .filter(({ idx }) => selectedIndexes.has(idx))
        .map(({ item, idx }) => {
          const specOverride = customSpecs[item.id || idx];
          return {
            ...item,
            productName: formatInquiryProductName(item),
            productSpecs:
              specOverride !== undefined
                ? String(specOverride).trim()
                : formatInquiryProductSpecs(item),
            quantityText: formatInquiryQuantity(item),
          };
        }),
    [items, selectedIndexes, customSpecs],
  );

  const emailPreview = useMemo(
    () =>
      buildVendorInquiryEmail({
        requisitionNumber: inquiry?.requisitionNumber,
        companyName,
        gstin,
        gstEmail,
        billingAddress,
        items: selectedItems,
        shipmentAddress,
        senderName,
        senderPhone,
        senderEmail: senderEmail || gmailStatus.senderEmail,
        subject,
      }),
    [
      inquiry?.requisitionNumber,
      companyName,
      gstin,
      gstEmail,
      billingAddress,
      selectedItems,
      shipmentAddress,
      senderName,
      senderPhone,
      senderEmail,
      gmailStatus.senderEmail,
      subject,
    ],
  );

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.email.toLowerCase().includes(q) ||
        v.phone.toLowerCase().includes(q),
    );
  }, [vendors, vendorSearch]);

  const message = buildInquiryRequestMessage(inquiry, selectedItems);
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
    setSelectedIndexes((previous) =>
      previous.size === items.length ? new Set() : new Set(items.map((_, index) => index)),
    );
  };

  const handleSelectVendor = (key) => {
    setSelectedVendorKey(key);
    const chosen = vendors.find((v) => String(v.id) === String(key));
    if (!chosen) return;
    setVendorName(chosen.name);
    setEmail(chosen.email || '');
    setSentResult(null);
  };

  const handleSelectAddress = (id) => {
    setSelectedAddressId(id);
    const chosen = addressOptions.find((a) => a.id === id);
    if (chosen) setShipmentAddress(chosen.text);
  };

  const handleSendEmail = async () => {
    if (sending) return;
    if (!validateEmailList(email)) {
      toast('Enter a valid vendor email address.', 'warning');
      return;
    }
    if (ccEmail.trim() && !validateEmailList(ccEmail)) {
      toast('Enter a valid CC email address.', 'warning');
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/inquiries/send-email', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: email.trim(),
          cc: ccEmail.trim(),
          subject: emailPreview.subject,
          requisitionNumber: inquiry?.requisitionNumber || '',
          companyName,
          gstin,
          gstEmail,
          billingAddress,
          items: selectedItems.map((it) => ({
            productName: it.productName,
            productSpecs: it.productSpecs,
            quantityText: it.quantityText,
            itemName: it.itemName,
            quantity: it.quantity,
            unit: it.unit,
            itemType: it.itemType,
            brandName: it.brandName,
            hsn: it.hsn,
          })),
          shipmentAddress,
          senderName,
          senderPhone,
          senderEmail: senderEmail || gmailStatus.senderEmail,
        }),
      });
      const data = await res.json().catch(() => null);
      const acceptedList = Array.isArray(data?.accepted) ? data.accepted : [];
      const rejectedList = Array.isArray(data?.rejected) ? data.rejected : [];
      if (!res.ok || !data?.success) {
        if (rejectedList.length > 0) {
          toast(`Rejected recipient(s): ${rejectedList.join(', ')}`, 'error', 7000);
        }
        throw new Error(data?.error || `Failed to send email (HTTP ${res.status})`);
      }
      const isPartial = Boolean(data?.partial && rejectedList.length > 0);
      if (isPartial) {
        const rejectedSet = new Set(rejectedList.map((addr) => String(addr).trim().toLowerCase()));
        const parseRaw = (raw) => String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
        const rejectedTo = parseRaw(email).filter((addr) => rejectedSet.has(addr.toLowerCase()));
        const rejectedCc = parseRaw(ccEmail).filter((addr) => rejectedSet.has(addr.toLowerCase()));
        if (rejectedTo.length > 0) {
          setEmail(rejectedTo.join(', '));
          setCcEmail(rejectedCc.join(', '));
        } else if (rejectedCc.length > 0) {
          setEmail(rejectedCc.join(', '));
          setCcEmail('');
        }
        setSentResult({
          partial: true,
          accepted: acceptedList,
          rejected: rejectedList,
          to: email.trim(),
          vendorName: vendorName.trim() || email.trim(),
          senderEmail: data.senderEmail || gmailStatus.senderEmail,
        });
        toast(
          `Partially sent: accepted (${acceptedList.join(', ')}), rejected (${rejectedList.join(', ')})`,
          'warning',
          8000,
        );
      } else {
        setSentResult({
          partial: false,
          accepted: acceptedList.length ? acceptedList : [email.trim()],
          rejected: [],
          to: email.trim(),
          vendorName: vendorName.trim() || email.trim(),
          senderEmail: data.senderEmail || gmailStatus.senderEmail,
        });
        toast(`Inquiry email sent to ${vendorName.trim() || email.trim()}`, 'success');
      }
    } catch (err) {
      toast(err?.message || 'Could not send inquiry email', 'error', 7000);
    } finally {
      setSending(false);
    }
  };

  const emailReady = validateEmailList(email) && (!ccEmail.trim() || validateEmailList(ccEmail));
  const stepIndex = step === 'items' ? 1 : step === 'vendor' ? 2 : step === 'preview' ? 3 : 0;

  return (
    <div className="modal-overlay" onClick={(event) => { if (!sending && event.target === event.currentTarget) onClose(); }}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="send-inquiry-title"
        onClick={(event) => event.stopPropagation()}
        style={{ maxWidth: step === 'preview' ? 860 : 740, maxHeight: '92vh', overflowY: 'auto' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '0.85rem' }}>
          <div>
            <h2 id="send-inquiry-title" style={{ margin: 0, fontSize: '1.1rem' }}>Send Inquiry</h2>
            <p style={{ margin: '0.25rem 0 0', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
              Request quotation for {inquiry.requisitionNumber}.
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={sending} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {step !== 'whatsapp' && (
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem', paddingBottom: '0.75rem', borderBottom: '1px solid var(--border)' }}>
            {[
              [1, 'Select Items'],
              [2, 'Select Vendor'],
              [3, 'Preview & Send'],
            ].map(([num, label]) => {
              const active = stepIndex === num;
              const done = stepIndex > num || Boolean(sentResult && num === 3);
              return (
                <span
                  key={num}
                  className="badge"
                  style={{
                    padding: '0.32rem 0.65rem',
                    fontSize: '0.76rem',
                    fontWeight: active ? 700 : 500,
                    background: active ? 'var(--primary)' : done ? 'rgba(16,185,129,0.14)' : 'var(--bg-secondary)',
                    color: active ? '#fff' : done ? '#059669' : 'var(--text-muted)',
                  }}
                >
                  {num}. {label}
                </span>
              );
            })}
          </div>
        )}

        {step === 'items' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.65rem' }}>
              <strong style={{ fontSize: '0.86rem' }}>1. Choose line items ({selectedItems.length} selected)</strong>
              <button type="button" className="btn btn-secondary" onClick={toggleAll} style={{ fontSize: '0.78rem', padding: '0.3rem 0.6rem' }}>
                {selectedIndexes.size === items.length ? 'Clear selection' : 'Select all'}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', maxHeight: 380, overflowY: 'auto' }}>
              {items.map((item, index) => {
                const checked = selectedIndexes.has(index);
                const specKey = item.id || index;
                return (
                  <div
                    key={specKey}
                    style={{
                      border: `1px solid ${checked ? 'var(--primary)' : 'var(--border)'}`,
                      borderRadius: 8,
                      padding: '0.7rem',
                      background: checked ? 'rgba(59,130,246,0.08)' : 'var(--surface)',
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(index)}
                        aria-label={`Select ${item.itemName}`}
                        style={{ marginTop: '0.2rem' }}
                      />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <strong>{item.itemName}</strong>
                        <span style={{ color: 'var(--text-muted)' }}> — {item.quantity} {item.unit}</span>
                        <span style={{ display: 'block', marginTop: '0.15rem', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          {item.itemType === 'Branded' ? `Branded${item.brandName ? `: ${item.brandName}` : ''}` : 'Generic'}
                          {item.hsn ? ` · HSN/SAC: ${item.hsn}` : ''}
                        </span>
                      </span>
                    </label>
                    {checked && (
                      <div style={{ marginTop: '0.55rem', paddingLeft: '1.55rem' }}>
                        <label className="form-label" htmlFor={`spec-${specKey}`} style={{ fontSize: '0.74rem', marginBottom: '0.2rem' }}>
                          Product Specifications (shown in email table)
                        </label>
                        <input
                          id={`spec-${specKey}`}
                          type="text"
                          className="form-input"
                          style={{ fontSize: '0.82rem', padding: '0.4rem 0.6rem' }}
                          value={customSpecs[specKey] ?? formatInquiryProductSpecs(item)}
                          onChange={(e) => setCustomSpecs((prev) => ({ ...prev, [specKey]: e.target.value }))}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              {selectedItems.length > 0 && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-secondary" onClick={() => setStep('whatsapp')}>
                    <MessageCircle size={15} /> via WhatsApp
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => { setSentResult(null); setStep('vendor'); }}>
                    <Mail size={15} /> Next: Select Vendor <ArrowRight size={15} />
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {step === 'vendor' && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setStep('items')} style={{ marginBottom: '0.9rem', fontSize: '0.8rem', padding: '0.35rem 0.65rem' }}>
              <ArrowLeft size={14} /> Back to item selection
            </button>

            {gmailStatus.checked && !gmailStatus.configured && (
              <div className="notice notice-warning" style={{ marginBottom: '0.9rem', fontSize: '0.82rem' }}>
                Gmail sending credentials (<code>I_Email</code> and <code>I_Password</code>) are not configured on the server yet. Add them to <code>.env</code> or Vercel Environment Variables before sending.
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '0.85rem' }}>
              <div>
                <label className="form-label" htmlFor="send-inquiry-vendor-select">2. Select saved vendor (optional)</label>
                {vendors.length > 5 && (
                  <input
                    type="text"
                    className="form-input"
                    style={{ marginBottom: '0.4rem', fontSize: '0.82rem' }}
                    value={vendorSearch}
                    onChange={(e) => setVendorSearch(e.target.value)}
                    placeholder="Filter vendors by name or email..."
                  />
                )}
                <select
                  id="send-inquiry-vendor-select"
                  className="form-input"
                  value={selectedVendorKey}
                  onChange={(e) => handleSelectVendor(e.target.value)}
                >
                  <option value="">— Choose a saved vendor or enter manually —</option>
                  {filteredVendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}{v.email ? ` (${v.email})` : ' (no email saved)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="form-label" htmlFor="send-inquiry-email">Vendor email address *</label>
                <input
                  id="send-inquiry-email"
                  type="email"
                  className="form-input"
                  value={email}
                  onChange={(event) => { setEmail(event.target.value); setSentResult(null); }}
                  placeholder="vendor@example.com"
                  aria-invalid={Boolean(email) && !validateEmailList(email)}
                  style={Boolean(email) && !validateEmailList(email) ? { borderColor: '#dc2626' } : undefined}
                />
                {Boolean(email) && !validateEmailList(email) && (
                  <div style={errorStyle} role="alert">Enter a valid email address (or comma-separated list).</div>
                )}
              </div>

              <div>
                <label className="form-label" htmlFor="send-inquiry-cc">CC (optional)</label>
                <input
                  id="send-inquiry-cc"
                  type="text"
                  className="form-input"
                  value={ccEmail}
                  onChange={(e) => setCcEmail(e.target.value)}
                  placeholder="procurement@company.com"
                />
                {Boolean(ccEmail.trim()) && !validateEmailList(ccEmail) && (
                  <div style={errorStyle} role="alert">Enter a valid CC email address.</div>
                )}
              </div>

              <div>
                <label className="form-label" htmlFor="send-inquiry-subject">Email subject</label>
                <input
                  id="send-inquiry-subject"
                  type="text"
                  className="form-input"
                  value={subject || emailPreview.subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>
            </div>

            <div style={{ marginTop: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
                <label className="form-label" htmlFor="send-inquiry-ship-addr" style={{ margin: 0 }}>Shipment Address</label>
                {addressOptions.length > 1 && (
                  <select
                    aria-label="Choose saved dispatch address"
                    className="form-input"
                    style={{ width: 'auto', fontSize: '0.78rem', padding: '0.25rem 0.5rem' }}
                    value={selectedAddressId}
                    onChange={(e) => handleSelectAddress(e.target.value)}
                  >
                    {addressOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>{opt.label}</option>
                    ))}
                  </select>
                )}
              </div>
              <textarea
                id="send-inquiry-ship-addr"
                className="form-input"
                rows={2}
                value={shipmentAddress}
                onChange={(e) => setShipmentAddress(e.target.value)}
                placeholder="Enter delivery / shipment address"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem', marginTop: '0.9rem' }}>
              <div>
                <label className="form-label" htmlFor="send-inquiry-company">Company Name</label>
                <input id="send-inquiry-company" type="text" className="form-input" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="send-inquiry-gstin">Our GSTIN</label>
                <input id="send-inquiry-gstin" type="text" className="form-input" value={gstin} onChange={(e) => setGstin(e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="send-inquiry-gst-email">GST Details Email</label>
                <input id="send-inquiry-gst-email" type="email" className="form-input" value={gstEmail} onChange={(e) => setGstEmail(e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="send-inquiry-sender-name">Thanks &amp; Regards Name</label>
                <input id="send-inquiry-sender-name" type="text" className="form-input" value={senderName} onChange={(e) => setSenderName(e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="send-inquiry-sender-phone">Sender Phone</label>
                <input id="send-inquiry-sender-phone" type="text" className="form-input" value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} />
              </div>
              <div>
                <label className="form-label" htmlFor="send-inquiry-sender-email">Signature Email</label>
                <input id="send-inquiry-sender-email" type="email" className="form-input" value={senderEmail} onChange={(e) => setSenderEmail(e.target.value)} />
              </div>
            </div>
            <div style={{ marginTop: '0.75rem' }}>
              <label className="form-label" htmlFor="send-inquiry-bill-addr">Billing Address (Our GST Details)</label>
              <input id="send-inquiry-bill-addr" type="text" className="form-input" value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!emailReady}
                onClick={() => setStep('preview')}
              >
                <Eye size={15} /> Next: Preview Email <ArrowRight size={15} />
              </button>
            </div>
          </>
        )}

        {step === 'preview' && (
          <>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={sending}
              onClick={() => setStep('vendor')}
              style={{ marginBottom: '0.9rem', fontSize: '0.8rem', padding: '0.35rem 0.65rem' }}
            >
              <ArrowLeft size={14} /> Back to Vendor Details
            </button>

            {sentResult && (
              <div
                className={`notice ${sentResult.partial ? 'notice-warning' : 'notice-success'}`}
                style={{ marginBottom: '0.9rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <CheckCircle2 size={17} />
                  {sentResult.partial ? (
                    <span>
                      Partially sent from <strong>{sentResult.senderEmail}</strong>. Accepted: <strong>{sentResult.accepted.join(', ')}</strong>. Rejected: <strong>{sentResult.rejected.join(', ')}</strong>. Recipient fields were updated to retry only the rejected address(es).
                    </span>
                  ) : (
                    <span>
                      Email sent to <strong>{sentResult.vendorName}</strong> ({sentResult.to}) from <strong>{sentResult.senderEmail}</strong>.
                    </span>
                  )}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" disabled={sending} onClick={() => { setSentResult(null); setStep('vendor'); }}>
                  Send to another vendor
                </button>
              </div>
            )}

            <div style={{
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: '0.65rem 0.85rem',
              marginBottom: '0.85rem',
              background: 'var(--bg-secondary)',
              fontSize: '0.82rem',
              display: 'grid',
              gap: '0.25rem',
            }}>
              <div><strong>From:</strong> {gmailStatus.senderEmail || 'Configured I_Email (Gmail)'}</div>
              <div><strong>To:</strong> {vendorName ? `${vendorName} <${email.trim()}>` : email.trim()}</div>
              {ccEmail.trim() && <div><strong>CC:</strong> {ccEmail.trim()}</div>}
              <div><strong>Subject:</strong> {emailPreview.subject}</div>
            </div>

            <div style={{
              background: '#ffffff',
              color: '#111827',
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              padding: '1.15rem 1.25rem',
              fontFamily: 'Arial, Helvetica, sans-serif',
              fontSize: '13px',
              lineHeight: 1.55,
              maxHeight: 400,
              overflowY: 'auto',
            }}>
              <p style={{ margin: '0 0 12px 0' }}>Dear Sir/Madam,</p>
              <p style={{ margin: '0 0 12px 0' }}>Greetings from {String(companyName || '').trim() || 'Our Company'}!</p>
              <p style={{ margin: '0 0 14px 0' }}>Kindly share your best quotation for the below requirement within 1 business day.</p>

              <div style={{ overflowX: 'auto', marginBottom: '16px' }}>
                <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: '12.5px', color: '#111827', border: '1px solid #111827' }}>
                  <thead>
                    <tr>
                      <th style={{ border: '1px solid #111827', padding: '7px 8px', textAlign: 'center', fontWeight: 700 }}>S.No</th>
                      <th style={{ border: '1px solid #111827', padding: '7px 10px', textAlign: 'center', fontWeight: 700 }}>Product Name</th>
                      <th style={{ border: '1px solid #111827', padding: '7px 10px', textAlign: 'center', fontWeight: 700 }}>Product Specifications</th>
                      <th style={{ border: '1px solid #111827', padding: '7px 10px', textAlign: 'center', fontWeight: 700 }}>Quantity</th>
                      <th style={{ border: '1px solid #111827', padding: '7px 10px', textAlign: 'center', fontWeight: 700 }}>Shipment Address</th>
                    </tr>
                  </thead>
                  <tbody>
                    {emailPreview.rows.map((row) => (
                      <tr key={row.sno}>
                        <td style={{ border: '1px solid #111827', padding: '7px 8px', textAlign: 'center', verticalAlign: 'top' }}>{row.sno}</td>
                        <td style={{ border: '1px solid #111827', padding: '7px 10px', verticalAlign: 'top' }}>{row.productName}</td>
                        <td style={{ border: '1px solid #111827', padding: '7px 10px', verticalAlign: 'top' }}>{row.productSpecs}</td>
                        <td style={{ border: '1px solid #111827', padding: '7px 10px', verticalAlign: 'top', whiteSpace: 'nowrap' }}>{row.quantity}</td>
                        <td style={{ border: '1px solid #111827', padding: '7px 10px', verticalAlign: 'top' }}>{row.shipmentAddress}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p style={{ margin: '0 0 8px 0' }}>Please include the following in your quotation:</p>
              <ul style={{ margin: '0 0 14px 0', paddingLeft: '20px' }}>
                {QUOTATION_INCLUDE_ITEMS.map((line) => (
                  <li key={line} style={{ margin: '0 0 4px 0' }}>{line.trimEnd()}</li>
                ))}
              </ul>

              <p style={{ margin: '0 0 8px 0' }}>Important:</p>
              <ol style={{ margin: '0 0 14px 0', paddingLeft: '20px' }}>
                {QUOTATION_IMPORTANT_NOTES.map((line) => (
                  <li key={line} style={{ margin: '0 0 4px 0' }}>{line}</li>
                ))}
              </ol>

              <p style={{ margin: '0 0 8px 0' }}>Our GST Details:</p>
              <p style={{ margin: '0 0 14px 0' }}>
                {emailPreview.gstDetailsLines.map((line, i) => (
                  <span key={line}>
                    {i > 0 && <br />}
                    {line}
                  </span>
                ))}
              </p>

              <p style={{ margin: '0 0 14px 0' }}>Looking forward to your best commercial offer.</p>

              <p style={{ margin: 0 }}>
                Thanks &amp; Regards,
                {(senderName || companyName) && (
                  <>
                    <br />
                    {String(senderName || '').trim() || String(companyName || '').trim()}
                  </>
                )}
                {senderPhone && (
                  <>
                    <br />
                    {senderPhone}
                  </>
                )}
                {(senderEmail || gmailStatus.senderEmail) && (
                  <>
                    <br />
                    <a href={`mailto:${senderEmail || gmailStatus.senderEmail}`} style={{ color: '#1d4ed8' }}>
                      {senderEmail || gmailStatus.senderEmail}
                    </a>
                  </>
                )}
              </p>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={sending}>
                {sentResult ? 'Done' : 'Cancel'}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={sending || !emailReady || (gmailStatus.checked && !gmailStatus.configured)}
                onClick={handleSendEmail}
              >
                <Send size={15} /> {sending ? 'Sending…' : (sentResult ? 'Send Again' : 'Send Email')}
              </button>
            </div>
          </>
        )}

        {step === 'whatsapp' && (
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setStep('items')} style={{ marginBottom: '1rem', fontSize: '0.8rem', padding: '0.35rem 0.65rem' }}>
              <ArrowLeft size={14} /> Back to item selection
            </button>

            <div style={{ marginBottom: '0.8rem' }}>
              <strong>{selectedItems.length} item{selectedItems.length === 1 ? '' : 's'} selected</strong>
            </div>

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

            <details style={{ marginTop: '1rem' }}>
              <summary style={{ cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>Preview message</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 240, overflowY: 'auto', padding: '0.75rem', borderRadius: 8, background: 'var(--bg)', fontFamily: 'inherit', fontSize: '0.8rem' }}>
                {message}
              </pre>
            </details>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '1.15rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              {whatsAppHref ? (
                <a className="btn btn-primary" href={whatsAppHref} target="_blank" rel="noopener noreferrer">
                  <MessageCircle size={15} /> Open WhatsApp
                </a>
              ) : (
                <button type="button" className="btn btn-primary" disabled>Open WhatsApp</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
