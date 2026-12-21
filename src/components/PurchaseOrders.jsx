// v1.10.83 (#112) - the Purchase orders tab of Purchases: the list, View, and
// the PO as a PDF to print or send. The form is the purchase bill form in PO
// mode (PurchaseBills.jsx), which owns saving, Convert and Cancel.
import { useState } from 'react';
import { ClipboardList, Search, X, Eye, Edit3, Copy, Ban, FileText, Download, Printer, MessageCircle, Mail } from 'lucide-react';
import ActionsMenu from './ActionsMenu';
import { splitPurchaseTax, parseLocalDate, getPaperSize, formatCurrency } from '../utils';
import { purchaseTotals, poStatus, poLineProgress, PO_STATUS_LABELS, purchaseLineTax } from '../utils/purchaseOrders';
import { poPaymentSummary } from '../utils/purchasePayments';
import { getPrintSettings } from '../utils/printSettings';
import { addCanvasAsA4Pages, safeBreaks } from '../utils/billPdf';
import { singleTableLines } from '../utils/invoiceFit';
import { sendPdfOnWhatsApp } from '../utils/share';
import { toast } from './Toast';
import HelpButton from './HelpButton';

const STATUS_COLORS = {
  open: { bg: 'rgba(37, 99, 235, 0.14)', color: '#3b82f6' },
  'partly-received': { bg: 'rgba(245, 158, 11, 0.14)', color: '#f59e0b' },
  received: { bg: 'rgba(5, 150, 105, 0.14)', color: '#059669' },
  cancelled: { bg: 'rgba(100, 116, 139, 0.16)', color: '#94a3b8' },
};

const PO_PAYMENT_COLORS = {
  Paid: { bg: 'rgba(5, 150, 105, 0.14)', color: '#059669' },
  Partial: { bg: 'rgba(245, 158, 11, 0.14)', color: '#d97706' },
  Unpaid: { bg: 'rgba(220, 38, 38, 0.12)', color: '#dc2626' },
  Cancelled: { bg: 'rgba(100, 116, 139, 0.16)', color: '#94a3b8' },
};

const showDate = (d) => (d ? parseLocalDate(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
// v1.10.85 (#171) - after any line discount.
const lineAmount = (it) => purchaseLineTax({ ...it, quantity: Number(it.quantity) || 0, rate: Number(it.rate) || 0 }).amount;

// Render the Purchase Order using the exact same InvoicePreview component,
// print settings, and html2canvas -> jsPDF pipeline as Tax Invoices.
async function buildPoPdf(po, profile) {
  const { jsPDF } = await import('jspdf');
  const html2canvas = (await import('../utils/invoiceCanvas')).default;
  const InvoicePreviewMod = await import('./InvoicePreview');
  const { createRoot } = await import('react-dom/client');
  const { createElement } = await import('react');

  let savedOpts = {};
  try {
    const raw = localStorage.getItem('freegstbill_invoiceOptions');
    if (raw) savedOpts = JSON.parse(raw) || {};
  } catch { /* ignore storage errors */ }

  const ps = getPrintSettings();
  const basePaperSize = ps?.paperSize && !savedOpts.paperSize ? ps.paperSize : savedOpts?.paperSize;
  const paper = getPaperSize(basePaperSize, savedOpts || {});
  const isThermal = paper.kind === 'thermal';
  const poNote = String(po.note || '').trim();
  const hasPoNote = !!poNote;

  const options = {
    ...savedOpts,
    currency: 'INR',
    exchangeRate: undefined,
    reverseCharge: false,
    customTitle: 'PURCHASE ORDER',
    showGST: true,
    showDiscount: (po.items || []).some((it) => Number(it.discount) > 0),
    showReverseChargeLine: false,
    showBankDetails: false,
    showUPI: false,
    showUpiQr: false,
    showPaymentDetails: false,
    showEInvoice: false,
    showTerms: !isThermal && hasPoNote,
    showNotes: isThermal && hasPoNote,
    ...(ps?.paperSize && !savedOpts.paperSize ? { paperSize: ps.paperSize } : {}),
  };

  const t = purchaseTotals(po.items);
  const split = splitPurchaseTax(t.tax, !!po.interstate);
  const subtotal = (po.items || []).reduce((sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.rate) || 0), 0);
  const totalDiscount = (po.items || []).reduce((sum, it) => sum + purchaseLineTax(it).discount, 0);

  const items = (po.items || []).map((it, idx) => ({
    id: it.id || `po-item-${idx}`,
    name: it.name || '',
    hsn: it.hsn || '',
    quantity: Number(it.quantity) || 0,
    unit: it.unit || '',
    rate: Number(it.rate) || 0,
    discount: Number(it.discount) || 0,
    discountType: it.discountType === 'percent' ? 'percent' : 'fixed',
    taxPercent: Number(it.taxPercent) || 0,
    cessPercent: Number(it.cessPercent) || 0,
  }));

  const totals = {
    subtotal,
    totalDiscount,
    taxableAmount: t.taxable,
    cgst: po.interstate ? 0 : split.cgst,
    sgst: po.interstate ? 0 : split.sgst,
    igst: po.interstate ? split.igst : 0,
    utgst: 0,
    cess: t.cess || 0,
    roundOff: t.roundOff || 0,
    total: t.finalTotal,
    isInterstate: !!po.interstate,
  };

  const client = {
    name: po.supplierName || '-',
    address: po.supplierAddress || '',
    gstin: po.supplierGstin || '',
    state: po.interstate ? '' : (profile?.state || ''),
    country: profile?.country || 'India',
  };

  const details = {
    invoiceNumber: po.poNumber || '',
    invoiceDate: po.date || '',
    dueDate: po.expectedDate || '',
    shipToSameAsBilling: true,
  };

  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-99999px;top:0;width:${Math.ceil((paper.widthMm * 96) / 25.4)}px;background:#fff;`;
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    await new Promise((resolve) => {
      root.render(createElement(InvoicePreviewMod.default, {
        profile: profile || {},
        client,
        details,
        items,
        totals,
        invoiceType: 'tax-invoice',
        customTerms: isThermal ? '' : poNote,
        customNotes: isThermal ? poNote : '',
        options,
        cancelled: !!po.cancelled,
        madeAt: po.createdAt || null,
      }));
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)));
    });
    const target = container.firstElementChild || container;
    const capScale = Math.min(4, Math.max(2, Math.round((window.devicePixelRatio || 1) * 1.2)));
    const targetRect = target.getBoundingClientRect();
    const targetCssW = Math.max(1, Math.ceil(targetRect.width));
    const totalCssH = Math.max(1, Math.ceil(targetRect.height));
    const cssBreaks = [...target.querySelectorAll('tr, .inv-footer-block, [data-pdf-page-boundary], .inv-signature')]
      .map((n) => Math.round(n.getBoundingClientRect().bottom - targetRect.top))
      .filter((b) => b > 0 && b < totalCssH)
      .sort((a, b) => a - b);

    const maxBandCanvasH = Math.min(8192, Math.floor(24_000_000 / Math.max(1, targetCssW * capScale)));
    const maxBandCssH = Math.max(300, Math.floor(maxBandCanvasH / capScale));
    const pageW = paper.widthMm;

    if (totalCssH <= maxBandCssH) {
      const canvas = await html2canvas(target, {
        scale: capScale,
        backgroundColor: '#ffffff',
        useCORS: false,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        onclone: (_doc, el) => singleTableLines(el),
      });
      const pageH = isThermal ? Math.ceil((canvas.height * pageW) / canvas.width) + 1 : paper.heightMm;
      const doc = new jsPDF({
        orientation: pageW > pageH ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [pageW, pageH],
        compress: true,
      });
      addCanvasAsA4Pages(doc, canvas, false, safeBreaks(target, canvas), { pageW, pageH });
      return doc;
    }

    const pageH = isThermal ? Math.ceil((totalCssH * pageW) / targetCssW) + 1 : paper.heightMm;
    const doc = new jsPDF({
      orientation: pageW > pageH ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [pageW, pageH],
      compress: true,
    });

    if (isThermal) {
      let yMm = 0;
      for (let yCss = 0; yCss < totalCssH;) {
        let hCss = Math.min(maxBandCssH, totalCssH - yCss);
        if (yCss + hCss < totalCssH) {
          const cut = cssBreaks.filter((b) => b > yCss + hCss * 0.5 && b <= yCss + hCss).pop();
          if (cut) hCss = cut - yCss;
        }
        const bandCanvas = await html2canvas(target, {
          scale: capScale,
          backgroundColor: '#ffffff',
          useCORS: false,
          logging: false,
          scrollX: 0,
          scrollY: 0,
          windowHeight: totalCssH,
          y: yCss,
          height: hCss,
          onclone: (_doc, el) => singleTableLines(el),
        });
        const bandMm = (bandCanvas.height * pageW) / bandCanvas.width;
        doc.addImage(bandCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, yMm, pageW, bandMm, undefined, 'FAST');
        yMm += bandMm;
        yCss += hCss;
      }
      return doc;
    }

    const sliceCss = Math.max(1, Math.floor((targetCssW * pageH) / pageW));
    let startOnNewPage = false;
    for (let yCss = 0; yCss < totalCssH;) {
      const targetSlice = Math.min(maxBandCssH, sliceCss);
      let hCss = Math.min(targetSlice, totalCssH - yCss);
      if (totalCssH - yCss <= targetSlice * 1.01 && totalCssH - yCss <= maxBandCssH) {
        hCss = totalCssH - yCss;
      }
      if (yCss + hCss < totalCssH) {
        const cut = cssBreaks.filter((b) => b > yCss + hCss * 0.5 && b <= yCss + hCss).pop();
        if (cut) hCss = cut - yCss;
      }
      if (startOnNewPage && hCss < 2) break;
      const bandCanvas = await html2canvas(target, {
        scale: capScale,
        backgroundColor: '#ffffff',
        useCORS: false,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        windowHeight: totalCssH,
        y: yCss,
        height: hCss,
        onclone: (_doc, el) => singleTableLines(el),
      });
      const scaleRatio = bandCanvas.height / Math.max(1, hCss);
      const bandBreaks = cssBreaks
        .filter((b) => b > yCss && b < yCss + hCss)
        .map((b) => Math.round((b - yCss) * scaleRatio));
      addCanvasAsA4Pages(doc, bandCanvas, startOnNewPage, bandBreaks, { pageW, pageH });
      startOnNewPage = true;
      yCss += hCss;
    }
    return doc;
  } finally {
    root.unmount();
    document.body.removeChild(container);
  }
}

const pdfName = (po) => `${String(po.poNumber || 'Purchase-order').replace(/[^A-Za-z0-9._-]/g, '_')}.pdf`;

// Text for WhatsApp and email: what is ordered and the total.
function poMessage(po, profile) {
  const t = purchaseTotals(po.items);
  return [
    `*Purchase order ${po.poNumber}*`,
    profile?.businessName ? `From: ${profile.businessName}` : '',
    `Date: ${showDate(po.date)}${po.expectedDate ? `   Expected by: ${showDate(po.expectedDate)}` : ''}`,
    '',
    ...(po.items || []).map((it, i) => `${i + 1}. ${it.name} - ${it.quantity}${it.unit ? ` ${it.unit}` : ''} @ ${formatCurrency(it.rate)}`),
    '',
    `*Total: ${formatCurrency(t.finalTotal)}* (with GST)`,
    po.note ? `\nNotes: ${po.note}` : '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n').trim();
}

export default function PurchaseOrders({ orders, purchases, ownerProfile, onNew, onEdit, onConvert, onDuplicate, onCancel }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [viewPo, setViewPo] = useState(null);

  const rows = orders.map(po => ({
    po,
    status: poStatus(po, purchases),
    progress: poLineProgress(po, purchases),
    payment: poPaymentSummary(po, purchases),
  }));
  const q = search.trim().toLowerCase();
  const filtered = rows.filter(({ po, status }) =>
    (!statusFilter || status === statusFilter) &&
    (!q || [po.poNumber, po.supplierName, po.supplierGstin].some(v => String(v || '').toLowerCase().includes(q))));

  const downloadPdf = async (po) => {
    try { (await buildPoPdf(po, ownerProfile)).save(pdfName(po)); }
    catch (err) { console.error('PO PDF failed:', err); toast('Could not make the PDF', 'error'); }
  };
  const printPdf = async (po) => {
    try {
      const doc = await buildPoPdf(po, ownerProfile);
      doc.autoPrint();
      // A blocked pop-up still gets the file, as a download.
      if (!window.open(doc.output('bloburl'), '_blank')) doc.save(pdfName(po));
    } catch (err) { console.error('PO print failed:', err); toast('Could not make the PDF', 'error'); }
  };
  // v1.10.86 - the PDF goes along: the Share sheet on a phone, copied for
  // Ctrl+V in the chat on the PC (utils/share.js sendPdfOnWhatsApp).
  const shareWhatsApp = (po) => sendPdfOnWhatsApp({
    phone: '', toast,
    prepare: async () => ({ blob: (await buildPoPdf(po, ownerProfile)).output('blob'), fileName: pdfName(po), message: poMessage(po, ownerProfile) }),
  });
  const shareEmail = (po) => {
    const subject = `Purchase order ${po.poNumber}${ownerProfile?.businessName ? ` from ${ownerProfile.businessName}` : ''}`;
    const body = `Dear ${po.supplierName || 'Sir/Madam'},\n\nPlease supply the following.\n\n${poMessage(po, ownerProfile).replace(/\*/g, '')}\n\nRegards`;
    window.open(`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`, '_blank');
  };

  const view = viewPo ? rows.find(r => r.po.id === viewPo) : null;

  return (
    <>
      <div className="glass-panel p-4 mb-6">
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="search-box" style={{ maxWidth: '300px' }}>
            <Search size={16} className="search-icon" />
            <input type="text" placeholder="Search PO number, supplier..." value={search}
              onChange={e => setSearch(e.target.value)} className="search-input" aria-label="Search purchase orders" />
          </div>
          <select className="filter-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {Object.entries(PO_STATUS_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          {(search || statusFilter) && (
            <button className="icon-btn icon-btn-red" onClick={() => { setSearch(''); setStatusFilter(''); }} title="Clear filters" aria-label="Clear filters"><X size={15} /></button>
          )}
        </div>
      </div>

      <div className="glass-panel">
        <div className="table-header"><h3>Purchase orders <HelpButton title="Purchase orders" doc="purchases#po-list" size={16} style={{ marginLeft: 6 }} /></h3></div>
        {filtered.length === 0 ? (
          <div className="empty-state">
            <ClipboardList size={48} />
            <p>{orders.length === 0 ? 'No purchase orders yet.' : 'No purchase orders match your filters.'}</p>
            {orders.length === 0 && <button className="btn btn-primary" onClick={onNew} title="Make a new purchase order to send to a supplier">New purchase order</button>}
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table" style={{ minWidth: '760px' }}>
              <thead>
                <tr>
                  <th>PO number</th>
                  <th>Date</th>
                  <th>Supplier</th>
                  <th>Expected</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th className="col-center">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ po, status, progress, payment }) => {
                  // Received and cancelled orders are read-only: View and
                  // Duplicate, as for a converted quotation.
                  const readOnly = status === 'received' || status === 'cancelled';
                  const sc = STATUS_COLORS[status];
                  const pc = PO_PAYMENT_COLORS[payment.status] || PO_PAYMENT_COLORS.Unpaid;
                  return (
                    <tr key={po.id}>
                      <td><span className="invoice-badge">{po.poNumber}</span></td>
                      <td className="text-muted">{showDate(po.date)}</td>
                      <td className="font-medium">{po.supplierName}</td>
                      <td className="text-muted">{showDate(po.expectedDate) || '-'}</td>
                      <td style={{ textAlign: 'right' }} className="font-bold">{formatCurrency(purchaseTotals(po.items).finalTotal)}</td>
                      <td>
                        <span className="type-badge" style={{ background: sc.bg, color: sc.color }}>{PO_STATUS_LABELS[status]}</span>
                        {status === 'partly-received' && progress.totalPending > 0 && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 2 }}>
                            {progress.totalReceived}/{progress.totalOrdered} received · {progress.totalPending} pending
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className="type-badge"
                          style={{ background: pc.bg, color: pc.color }}
                          title={payment.pendingCompletion ? 'Payment status cannot be Paid until the purchase order is fully received' : undefined}
                        >
                          {payment.label}
                        </span>
                        {payment.pendingCompletion && payment.paid > 0.005 && (
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 2 }}>
                            Order pending completion
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="table-actions" style={{ justifyContent: 'center' }}>
                          <button className="icon-btn icon-btn-blue" onClick={() => setViewPo(po.id)} title="View" aria-label={`View ${po.poNumber}`}><Eye size={15} /></button>
                          {status === 'open' && (
                            <button className="icon-btn icon-btn-blue" onClick={() => onEdit(po)} title="Edit" aria-label={`Edit ${po.poNumber}`}><Edit3 size={15} /></button>
                          )}
                          {!readOnly && (
                            <button className="icon-btn icon-btn-green" onClick={() => onConvert(po)} title="Convert to purchase bill" aria-label={`Convert ${po.poNumber} to purchase bill`}><FileText size={15} /></button>
                          )}
                          <ActionsMenu label={`More actions for ${po.poNumber}`} items={[
                            { label: 'Duplicate', icon: Copy, onClick: () => onDuplicate(po) },
                            { label: 'Print', icon: Printer, onClick: () => printPdf(po), hidden: readOnly },
                            { label: 'Download PDF', icon: Download, onClick: () => downloadPdf(po), hidden: readOnly },
                            { label: 'WhatsApp', icon: MessageCircle, tone: 'green', onClick: () => shareWhatsApp(po), hidden: readOnly },
                            { label: 'Email', icon: Mail, onClick: () => shareEmail(po), hidden: readOnly },
                            { label: 'Cancel order', icon: Ban, tone: 'danger', onClick: () => onCancel(po), hidden: readOnly },
                          ]} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {view && (() => {
        const { po, status, progress, payment } = view;
        const linkedBills = (purchases || []).filter((b) => po?.id && b?.fromPo === po.id);
        const showProgress = progress.totalReceived > 0;
        const t = purchaseTotals(po.items);
        const split = splitPurchaseTax(t.tax, !!po.interstate);
        const readOnly = status === 'received' || status === 'cancelled';
        const close = () => setViewPo(null);
        const muted = { color: 'var(--text-muted)' };
        return (
          <div className="modal-overlay" onClick={close}>
            <div className="modal-content" onClick={e => e.stopPropagation()} style={{ maxWidth: 720 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                <h3 className="section-title" style={{ margin: 0 }}>Purchase order · {po.poNumber} <HelpButton title="Viewing and sending a purchase order" doc="purchases#po-view" size={16} style={{ marginLeft: 6 }} /></h3>
                <button className="icon-btn" onClick={close} title="Close" aria-label="Close"><X size={18} /></button>
              </div>
              <div style={{ fontSize: '0.85rem', ...muted, marginBottom: '1rem' }}>
                {showDate(po.date)}{po.expectedDate ? ` · Expected by ${showDate(po.expectedDate)}` : ''} · {PO_STATUS_LABELS[status]} · Payment: {payment.label} · {po.interstate ? 'Inter-state (IGST)' : 'Within the state (CGST + SGST)'}
              </div>
              <div style={{ background: 'var(--bg-secondary)', padding: '0.75rem 1rem', borderRadius: 6, marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.72rem', ...muted, textTransform: 'uppercase', marginBottom: 4 }}>Supplier</div>
                <div style={{ fontWeight: 600 }}>{po.supplierName || '-'}</div>
                {po.supplierAddress && <div style={{ fontSize: '0.85rem', ...muted }}>{po.supplierAddress}</div>}
                {po.supplierGstin && <div style={{ fontSize: '0.82rem' }}>GSTIN: <strong>{po.supplierGstin}</strong></div>}
              </div>
              <div style={{ overflowX: 'auto', maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, marginBottom: '1rem' }}>
                <table className="data-table" style={{ fontSize: '0.82rem', width: '100%', minWidth: 520 }}>
                  <thead>
                    <tr>
                      <th>#</th><th>Description</th><th>HSN</th>
                      <th style={{ textAlign: 'right' }}>{showProgress ? 'Ordered' : 'Qty'}</th>
                      {showProgress && <th style={{ textAlign: 'right' }}>Received</th>}
                      {showProgress && <th style={{ textAlign: 'right' }}>Pending</th>}
                      <th>Unit</th><th style={{ textAlign: 'right' }}>Rate</th><th style={{ textAlign: 'right' }}>GST%</th><th style={{ textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progress.lines.map(({ item: it, ordered, received, pending }, idx) => (
                      <tr key={idx}>
                        <td style={muted}>{idx + 1}</td>
                        <td style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{it.name}</td>
                        <td style={muted}>{it.hsn || '-'}</td>
                        <td style={{ textAlign: 'right' }}>{ordered}</td>
                        {showProgress && <td style={{ textAlign: 'right', color: '#059669' }}>{received}</td>}
                        {showProgress && <td style={{ textAlign: 'right', fontWeight: pending > 0 ? 600 : 400, color: pending > 0 ? '#d97706' : 'var(--text-muted)' }}>{pending}</td>}
                        <td style={muted}>{it.unit || ''}</td>
                        <td style={{ textAlign: 'right' }}>{formatCurrency(it.rate || 0)}</td>
                        <td style={{ textAlign: 'right' }}>{Number(it.taxPercent) || 0}%</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{formatCurrency(lineAmount(it))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.35rem 1rem', fontSize: '0.9rem', maxWidth: 320, marginLeft: 'auto' }}>
                <span style={muted}>Taxable value</span><span style={{ textAlign: 'right' }}>{formatCurrency(t.taxable)}</span>
                {po.interstate ? (
                  <><span style={muted}>IGST</span><span style={{ textAlign: 'right' }}>{formatCurrency(split.igst)}</span></>
                ) : (
                  <>
                    <span style={muted}>CGST</span><span style={{ textAlign: 'right' }}>{formatCurrency(split.cgst)}</span>
                    <span style={muted}>SGST</span><span style={{ textAlign: 'right' }}>{formatCurrency(split.sgst)}</span>
                  </>
                )}
                {t.cess > 0.005 && <><span style={muted}>Cess</span><span style={{ textAlign: 'right' }}>{formatCurrency(t.cess)}</span></>}
                <span style={{ borderTop: '2px solid var(--text)', paddingTop: 6, fontWeight: 700 }}>TOTAL</span>
                <span style={{ borderTop: '2px solid var(--text)', paddingTop: 6, textAlign: 'right', fontWeight: 700, fontSize: '1.05rem', color: 'var(--text)' }}>{formatCurrency(t.finalTotal)}</span>
              </div>
              {linkedBills.length > 0 && (
                <p style={{ fontSize: '0.82rem', ...muted, marginTop: '0.75rem' }}>
                  Purchase bills recorded: {linkedBills.map((b) => `${b.invoiceNumber || 'Draft'}${b.date ? ` (${showDate(b.date)})` : ''}`).join(', ')}
                </p>
              )}
              {po.note && <p style={{ fontSize: '0.82rem', ...muted, marginTop: '1rem', whiteSpace: 'pre-wrap' }}>Notes / terms: {po.note}</p>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '0.5rem', marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
                <button className="btn btn-secondary" onClick={close} title="Close this purchase order">Close</button>
                <button className="btn btn-secondary" onClick={() => { close(); onDuplicate(po); }} title="Start a new purchase order copied from this one"><Copy size={14} /> Duplicate</button>
                {!readOnly && <>
                  {status === 'open' && <button className="btn btn-secondary" onClick={() => { close(); onEdit(po); }} title="Change this purchase order"><Edit3 size={14} /> Edit</button>}
                  <button className="btn btn-secondary" onClick={() => shareWhatsApp(po)} title="Send this purchase order to the supplier on WhatsApp"><MessageCircle size={14} /> WhatsApp</button>
                  <button className="btn btn-secondary" onClick={() => shareEmail(po)} title="Send this purchase order to the supplier by email"><Mail size={14} /> Email</button>
                  <button className="btn btn-secondary" onClick={() => printPdf(po)} title="Print this purchase order"><Printer size={14} /> Print</button>
                  <button className="btn btn-secondary" onClick={() => downloadPdf(po)} title="Download this purchase order as a PDF"><Download size={14} /> Download PDF</button>
                  <button className="btn btn-primary" onClick={() => { close(); onConvert(po); }} title="Turn this order into a purchase bill when the goods arrive"><FileText size={14} /> Convert to purchase bill</button>
                </>}
              </div>
            </div>
          </div>
        );
      })()}
    </>
  );
}
