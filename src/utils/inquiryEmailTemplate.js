import { effectiveUnitOf } from './inquiries.js';

export const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const formatAddressText = (addr) =>
  [addr?.address, addr?.city, addr?.state, addr?.pin]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(', ');

export const formatInquiryProductName = (item) => {
  const rawName = String(item?.itemName || '').trim();
  if (!rawName) return '';
  const prefix =
    item?.itemType === 'Branded' && String(item?.brandName || '').trim()
      ? String(item.brandName).trim().toUpperCase()
      : 'GENERIC';
  const upperName = rawName.toUpperCase();
  if (upperName.startsWith(`${prefix} -`) || upperName.startsWith(`${prefix}-`)) {
    return upperName;
  }
  return `${prefix} - ${upperName}`;
};

export const formatInquiryProductSpecs = (item) => {
  const customSpecs = String(item?.specifications || '').trim();
  if (customSpecs) return customSpecs;
  const name = String(item?.itemName || '').trim();
  const hsn = String(item?.hsn || '').trim();
  const unit = String(effectiveUnitOf(item) || 'NOS').trim().toUpperCase();
  const parts = [name];
  if (hsn) parts.push(`HSN/SAC: ${hsn}`);
  return `${parts.filter(Boolean).join(' | ')}${unit ? ` - ${unit}` : ''}`;
};

export const formatInquiryQuantity = (item) => {
  const qty = String(item?.quantity ?? '').trim();
  return qty || '—';
};

export const QUOTATION_INCLUDE_ITEMS = [
  'Basic Price, HSN & GST',
  'Delivery Lead Time : ',
  'Payment Terms : 30 Days',
  'Warranty : ',
  'Price Validity: 30 Days',
  'Authorized Dealer Confirmation : ',
];

export const QUOTATION_IMPORTANT_NOTES = [
  'Please quote GST separately.',
  'In case of order confirmation, a valid GST tax invoice must be provided.',
  'Kindly mention alternative makes separately, if any.',
  'Non-authorized suppliers are requested not to quote.',
];

export function buildVendorInquiryEmail({
  requisitionNumber = '',
  companyName = '',
  gstin = '',
  gstEmail = '',
  billingAddress = '',
  items = [],
  shipmentAddress = '',
  senderName = '',
  senderPhone = '',
  senderEmail = '',
  subject = '',
} = {}) {
  const org = String(companyName || '').trim() || 'Our Company';
  const orgGstin = String(gstin || '').trim();
  const orgGstEmail = String(gstEmail || '').trim();
  const orgBillingAddress = String(billingAddress || '').trim();
  const shipAddr = String(shipmentAddress || '').trim() || orgBillingAddress || '—';
  const contactName = String(senderName || '').trim() || org;
  const phone = String(senderPhone || '').trim();
  const email = String(senderEmail || '').trim();
  const reqNo = String(requisitionNumber || '').trim();

  const resolvedSubject =
    String(subject || '').trim() ||
    `Request for Quotation${reqNo ? ` - ${reqNo}` : ''} (${org})`;

  const normalizedRows = (Array.isArray(items) ? items : []).map((item, idx) => ({
    sno: idx + 1,
    productName: String(item?.productName || '').trim() || formatInquiryProductName(item),
    productSpecs:
      item?.productSpecs !== undefined && item?.productSpecs !== null
        ? String(item.productSpecs).trim()
        : formatInquiryProductSpecs(item),
    quantity: String(item?.quantityText || '').trim() || formatInquiryQuantity(item),
    shipmentAddress: String(item?.shipmentAddress || '').trim() || shipAddr,
  }));

  const rowsHtml = normalizedRows
    .map(
      (row) => `
      <tr>
        <td style="border:1px solid #111827;padding:7px 8px;text-align:center;vertical-align:top;">${row.sno}</td>
        <td style="border:1px solid #111827;padding:7px 10px;vertical-align:top;">${escapeHtml(row.productName)}</td>
        <td style="border:1px solid #111827;padding:7px 10px;vertical-align:top;">${escapeHtml(row.productSpecs)}</td>
        <td style="border:1px solid #111827;padding:7px 10px;vertical-align:top;white-space:nowrap;">${escapeHtml(row.quantity)}</td>
        <td style="border:1px solid #111827;padding:7px 10px;vertical-align:top;">${escapeHtml(row.shipmentAddress)}</td>
      </tr>`
    )
    .join('');

  const includeHtml = QUOTATION_INCLUDE_ITEMS
    .map((line) => `<li style="margin:0 0 4px 0;">${escapeHtml(line.trimEnd())}</li>`)
    .join('');

  const importantHtml = QUOTATION_IMPORTANT_NOTES
    .map((line) => `<li style="margin:0 0 4px 0;">${escapeHtml(line)}</li>`)
    .join('');

  const gstDetailsLines = [
    `Company Name: ${org}`,
    ...(orgGstin ? [`GSTIN: ${orgGstin}`] : []),
    ...(orgGstEmail ? [`Email : ${orgGstEmail}`] : []),
    ...(orgBillingAddress ? [`Billing Address: ${orgBillingAddress}`] : []),
  ];

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#111827;">
  <p style="margin:0 0 12px 0;">Dear Sir/Madam,</p>
  <p style="margin:0 0 12px 0;">Greetings from ${escapeHtml(org)}!</p>
  <p style="margin:0 0 14px 0;">Kindly share your best quotation for the below requirement within 1 business day.</p>
  <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-family:Arial,Helvetica,sans-serif;font-size:12.5px;color:#111827;border:1px solid #111827;margin:0 0 16px 0;">
    <thead>
      <tr>
        <th style="border:1px solid #111827;padding:7px 8px;text-align:center;font-weight:700;">S.No</th>
        <th style="border:1px solid #111827;padding:7px 10px;text-align:center;font-weight:700;">Product Name</th>
        <th style="border:1px solid #111827;padding:7px 10px;text-align:center;font-weight:700;">Product Specifications</th>
        <th style="border:1px solid #111827;padding:7px 10px;text-align:center;font-weight:700;">Quantity</th>
        <th style="border:1px solid #111827;padding:7px 10px;text-align:center;font-weight:700;">Shipment Address</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}
    </tbody>
  </table>
  <p style="margin:0 0 8px 0;">Please include the following in your quotation:</p>
  <ul style="margin:0 0 14px 0;padding-left:20px;">${includeHtml}</ul>
  <p style="margin:0 0 8px 0;">Important:</p>
  <ol style="margin:0 0 14px 0;padding-left:20px;">${importantHtml}</ol>
  <p style="margin:0 0 8px 0;">Our GST Details:</p>
  <p style="margin:0 0 14px 0;">${gstDetailsLines.map((line) => escapeHtml(line)).join('<br/>')}</p>
  <p style="margin:0 0 14px 0;">Looking forward to your best commercial offer.</p>
  <p style="margin:0;">Thanks &amp; Regards,<br/>${[
    ...(contactName ? [escapeHtml(contactName)] : []),
    ...(phone ? [escapeHtml(phone)] : []),
    ...(email ? [`<a href="mailto:${escapeHtml(email)}" style="color:#1d4ed8;">${escapeHtml(email)}</a>`] : []),
  ].join('<br/>')}</p>
</div>`;

  const textLines = [
    'Dear Sir/Madam,',
    '',
    `Greetings from ${org}!`,
    '',
    'Kindly share your best quotation for the below requirement within 1 business day.',
    '',
    ...normalizedRows.map(
      (r) =>
        `${r.sno}. ${r.productName} | Specs: ${r.productSpecs} | Quantity: ${r.quantity} | Shipment Address: ${r.shipmentAddress}`
    ),
    '',
    'Please include the following in your quotation:',
    '',
    ...QUOTATION_INCLUDE_ITEMS.map((line) => `* ${line}`),
    '',
    'Important:',
    '',
    ...QUOTATION_IMPORTANT_NOTES.map((line, i) => `${i + 1}. ${line}`),
    '',
    'Our GST Details:',
    '',
    ...gstDetailsLines,
    '',
    'Looking forward to your best commercial offer.',
    '',
    'Thanks & Regards,',
    ...(contactName ? [contactName] : []),
    ...(phone ? [phone] : []),
    ...(email ? [email] : []),
  ];

  return {
    subject: resolvedSubject,
    html,
    text: textLines.join('\n'),
    rows: normalizedRows,
    gstDetailsLines,
  };
}
