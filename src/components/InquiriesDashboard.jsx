import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ClipboardList,
  Plus,
  Search,
  Copy,
  Check,
  Trash2,
  ChevronDown,
  ChevronRight,
  Package,
  Tag,
  Layers,
  X,
  Pencil,
  Mail,
  FileText,
  Download,
  Upload,
} from 'lucide-react';
import { getAllInquiries, deleteInquiry, saveInquiry, incrementInquiryCounter } from '../store';
import { toast } from './Toast';
import { confirmAction } from './ConfirmModal';
import PageHeader from './PageHeader';
import AddInquiryItemModal from './AddInquiryItemModal';
import AddVendorPricesModal from './AddVendorPricesModal';
import SendInquiryModal from './SendInquiryModal';
import {
  appendInquiryItem,
  upsertVendorQuote,
  calculateVendorQuoteTotals,
  lowestVendorRateForItem,
  formatRequisitionNumber,
} from '../utils/inquiries';
import { formatCurrency } from '../utils';
import { buildInquiryTemplateXlsx, parseInquiryXlsx } from '../utils/inquiryExcel';

export default function InquiriesDashboard({ onNewInquiry, onCreateQuotation }) {
  const [inquiries, setInquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'Branded' | 'Generic'
  const [dateFilter, setDateFilter] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [addingTo, setAddingTo] = useState(null);
  const [sendingInquiryFor, setSendingInquiryFor] = useState(null);
  const [pricingFor, setPricingFor] = useState(null);
  const [editingVendorQuote, setEditingVendorQuote] = useState(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const fileInputRef = useRef(null);

  const handleDownloadTemplate = () => {
    try {
      const bytes = buildInquiryTemplateXlsx();
      const blob = new Blob([bytes], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'bulk-inquiry-template.xlsx';
      a.click();
      URL.revokeObjectURL(url);
      toast('Excel template downloaded (bulk-inquiry-template.xlsx)', 'success');
    } catch (err) {
      toast(err?.message || 'Could not generate Excel template', 'error');
    }
  };

  const handleImportExcel = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImportingExcel(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      // Validate rows before consuming a requisition number from the counter.
      const precheck = parseInquiryXlsx(bytes);
      if (!precheck.inquiries.length) {
        toast(precheck.errors[0] || 'No valid inquiry rows found in Excel file.', 'error', 7000);
        return;
      }
      const counter = await incrementInquiryCounter();
      const requisitionNumber = formatRequisitionNumber(counter?.value);
      const { inquiries: parsed, itemCount, errors } = parseInquiryXlsx(bytes, {
        fallbackRequisitionNumber: requisitionNumber,
      });
      const savedList = [];
      for (const inq of parsed) {
        const saved = await saveInquiry(inq);
        savedList.push(saved || inq);
      }
      setInquiries((prev) =>
        [...savedList, ...prev].sort((a, b) =>
          String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || ''))
        )
      );
      if (savedList[0]?.id) setExpandedId(savedList[0].id);
      const summary = `Imported ${requisitionNumber} (${itemCount} item${itemCount === 1 ? '' : 's'}).`;
      toast(errors.length ? `${summary} ${errors.length} row(s) skipped.` : summary, errors.length ? 'warning' : 'success', 7000);
    } catch (err) {
      toast(err?.message || 'Failed to import Excel file', 'error', 7000);
    } finally {
      setImportingExcel(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await getAllInquiries();
        if (cancelled) return;
        const sorted = (Array.isArray(list) ? list : []).sort(
          (a, b) => String(b.createdAt || b.date || '').localeCompare(String(a.createdAt || a.date || ''))
        );
        setInquiries(sorted);
      } catch (err) {
        if (!cancelled) toast(err?.message || 'Failed to load inquiries', 'error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const stats = useMemo(() => {
    let totalItems = 0;
    let branded = 0;
    let generic = 0;
    for (const inq of inquiries) {
      for (const it of inq.items || []) {
        totalItems += 1;
        if (it.itemType === 'Branded') branded += 1;
        else generic += 1;
      }
    }
    return { totalInquiries: inquiries.length, totalItems, branded, generic };
  }, [inquiries]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inquiries.filter((inq) => {
      const items = inq.items || [];
      if (typeFilter !== 'all' && !items.some((it) => it.itemType === typeFilter)) {
        return false;
      }
      if (dateFilter && inq.date !== dateFilter && !items.some((it) => it.date === dateFilter)) {
        return false;
      }
      if (!q) return true;
      if (String(inq.requisitionNumber || '').toLowerCase().includes(q)) return true;
      if (String(inq.requestedBy || '').toLowerCase().includes(q)) return true;
      if (String(inq.notes || '').toLowerCase().includes(q)) return true;
      return items.some(
        (it) =>
          String(it.itemName || '').toLowerCase().includes(q) ||
          String(it.brandName || '').toLowerCase().includes(q) ||
          String(it.unit || '').toLowerCase().includes(q)
      );
    });
  }, [inquiries, search, typeFilter, dateFilter]);

  const handleCopy = async (inq) => {
    try {
      await navigator.clipboard.writeText(inq.requisitionNumber);
      setCopiedId(inq.id);
      toast(`Copied ${inq.requisitionNumber}`, 'success');
      setTimeout(() => setCopiedId((cur) => (cur === inq.id ? null : cur)), 2000);
    } catch {
      toast('Could not copy requisition number', 'error');
    }
  };

  const handleDelete = async (inq) => {
    const ok = await confirmAction({
      title: 'Delete Inquiry?',
      message: `Remove ${inq.requisitionNumber} and its ${(inq.items || []).length} line item(s)?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteInquiry(inq.id);
      setInquiries((prev) => prev.filter((x) => x.id !== inq.id));
      toast(`Deleted ${inq.requisitionNumber}`, 'success');
    } catch (err) {
      toast(err?.message || 'Failed to delete inquiry', 'error');
    }
  };

  const handleAddItem = async (item) => {
    if (!addingTo) return false;
    try {
      const current = (await getAllInquiries()).find((inq) => inq.id === addingTo.id);
      if (!current) throw new Error('This inquiry no longer exists.');
      const updated = appendInquiryItem(current, item, new Date().toISOString());
      await saveInquiry(updated);
      setInquiries((prev) => prev.map((inq) => inq.id === updated.id ? updated : inq));
      toast(`Added item to ${updated.requisitionNumber}`, 'success');
      return true;
    } catch (err) {
      toast(err?.message || 'Failed to add item to inquiry', 'error');
      return false;
    }
  };

  const handleSaveVendorPrices = async (quote) => {
    if (!pricingFor) return false;
    try {
      const current = (await getAllInquiries()).find((inq) => inq.id === pricingFor.id);
      if (!current) throw new Error('This inquiry no longer exists.');
      const updated = upsertVendorQuote(
        current,
        quote.vendorName,
        quote.items,
        new Date().toISOString()
      );
      await saveInquiry(updated);
      setInquiries((prev) => prev.map((inq) => inq.id === updated.id ? updated : inq));
      toast(`Saved prices from ${quote.vendorName}`, 'success');
      return true;
    } catch (err) {
      toast(err?.message || 'Failed to save vendor prices', 'error');
      return false;
    }
  };

  return (
    <div style={{ width: '100%', paddingBottom: '2.5rem' }}>
      <PageHeader
        title="Material Inquiries"
        subtitle="Record every material inquiry and track Item Requisition Numbers across devices."
        meta={`${stats.totalInquiries} inquir${stats.totalInquiries === 1 ? 'y' : 'ies'}`}
        primary={
          <button type="button" className="btn btn-primary" onClick={onNewInquiry}>
            <Plus size={16} /> Add New Enquiry
          </button>
        }
      />

      {/* Summary KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.85rem', marginBottom: '1rem' }}>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <ClipboardList size={14} /> Total Inquiries
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: '0.25rem' }}>{stats.totalInquiries}</div>
        </div>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Layers size={14} /> Total Line Items
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: '0.25rem' }}>{stats.totalItems}</div>
        </div>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Tag size={14} /> Branded Items
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: '0.25rem', color: 'var(--primary)' }}>{stats.branded}</div>
        </div>
        <div className="card" style={{ padding: '0.9rem 1rem' }}>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <Package size={14} /> Generic Items
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 700, marginTop: '0.25rem' }}>{stats.generic}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: '0.85rem 1rem', marginBottom: '1rem', display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            type="text"
            className="form-input"
            style={{ paddingLeft: '2rem' }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Requisition No. (IRN-...), item, brand, or requester…"
          />
        </div>
        <select
          className="form-input"
          style={{ width: 'auto', minWidth: 150 }}
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by item type"
        >
          <option value="all">All Item Types</option>
          <option value="Branded">Has Branded Items</option>
          <option value="Generic">Has Generic Items</option>
        </select>
        <input
          type="date"
          className="form-input"
          style={{ width: 'auto' }}
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          aria-label="Filter by date"
        />
        {(search || typeFilter !== 'all' || dateFilter) && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => { setSearch(''); setTypeFilter('all'); setDateFilter(''); }}
          >
            <X size={14} /> Clear
          </button>
        )}
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            onChange={handleImportExcel}
            style={{ display: 'none' }}
            aria-label="Import bulk inquiry Excel file"
          />
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleDownloadTemplate}
            title="Download the Excel (.xlsx) template for bulk inquiries"
          >
            <Download size={15} /> Template (.xlsx)
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={importingExcel}
            title="Import bulk inquiry items from an Excel (.xlsx) file"
          >
            <Upload size={15} /> {importingExcel ? 'Importing…' : 'Import (.xlsx)'}
          </button>
        </div>
      </div>

      {/* Inquiries Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-muted)' }}>Loading inquiries…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '3rem 1.5rem', textAlign: 'center' }}>
            <ClipboardList size={40} color="var(--text-muted)" style={{ marginBottom: '0.6rem', opacity: 0.6 }} />
            <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.05rem' }}>
              {inquiries.length === 0 ? 'No material inquiries recorded yet' : 'No inquiries match your filters'}
            </h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {inquiries.length === 0
                ? 'Create your first inquiry to generate an Item Requisition Number.'
                : 'Try adjusting your search query or filters.'}
            </p>
            {inquiries.length === 0 && (
              <button type="button" className="btn btn-primary" onClick={onNewInquiry}>
                <Plus size={16} /> Record First Inquiry
              </button>
            )}
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={{ width: 34 }} />
                  <th>Requisition No.</th>
                  <th>Date</th>
                  <th>Items Summary</th>
                  <th>Types</th>
                  <th>Requested By</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((inq) => {
                  const items = inq.items || [];
                  const isOpen = expandedId === inq.id;
                  const brandedCount = items.filter((i) => i.itemType === 'Branded').length;
                  const genericCount = items.length - brandedCount;
                  const vendorQuotes = Array.isArray(inq.vendorQuotes) ? inq.vendorQuotes : [];
                  const vendorTotals = vendorQuotes.map((quote) => calculateVendorQuoteTotals(items, quote));

                  return (
                    <>
                      <tr
                        key={inq.id}
                        style={{ cursor: 'pointer' }}
                        onClick={() => setExpandedId(isOpen ? null : inq.id)}
                      >
                        <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                          {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                            <code style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '0.86rem' }}>
                              {inq.requisitionNumber}
                            </code>
                            <button
                              type="button"
                              className="icon-btn"
                              title="Copy Requisition Number"
                              onClick={(e) => { e.stopPropagation(); handleCopy(inq); }}
                            >
                              {copiedId === inq.id ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                            </button>
                          </div>
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>{inq.date || items[0]?.date || '—'}</td>
                        <td>
                          <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                            {items.length} item{items.length === 1 ? '' : 's'}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {items.map((i) => `${i.itemName} (${i.quantity} ${i.unit})`).join(', ')}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {brandedCount > 0 && (
                              <span className="badge" style={{ background: 'rgba(59,130,246,0.12)', color: 'var(--primary)' }}>
                                {brandedCount} Branded
                              </span>
                            )}
                            {genericCount > 0 && (
                              <span className="badge" style={{ background: 'var(--bg)', color: 'var(--text-muted)' }}>
                                {genericCount} Generic
                              </span>
                            )}
                          </div>
                        </td>
                        <td>{inq.requestedBy || <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="icon-btn"
                            title="Delete Inquiry"
                            style={{ color: '#dc2626' }}
                            onClick={() => handleDelete(inq)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${inq.id}-detail`}>
                          <td colSpan={7} style={{ background: 'var(--bg)', padding: '0.85rem 1.25rem', textAlign: 'left' }}>
                            {inq.notes && (
                              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.6rem' }}>
                                <strong>Notes:</strong> {inq.notes}
                              </div>
                            )}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.55rem', flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: '0.84rem' }}>Line items ({items.length})</strong>
                              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ fontSize: '0.78rem', padding: '0.35rem 0.65rem' }}
                                  onClick={() => onCreateQuotation?.(inq.requisitionNumber)}
                                >
                                  <FileText size={14} /> Create Quotation
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ fontSize: '0.78rem', padding: '0.35rem 0.65rem' }}
                                  onClick={() => setSendingInquiryFor(inq)}
                                >
                                  <Mail size={14} /> Send Inquiry
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ fontSize: '0.78rem', padding: '0.35rem 0.65rem' }}
                                  onClick={() => setAddingTo(inq)}
                                >
                                  <Plus size={14} /> Add line item
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ fontSize: '0.78rem', padding: '0.35rem 0.65rem' }}
                                  onClick={() => {
                                    setEditingVendorQuote(null);
                                    setPricingFor(inq);
                                  }}
                                >
                                  <Plus size={14} /> Add Vendor Prices
                                </button>
                              </div>
                            </div>
                            <table className="data-table" style={{ width: '100%', minWidth: 800 + vendorQuotes.length * 190, tableLayout: 'fixed', background: 'var(--surface)', borderRadius: 8 }}>
                              <colgroup>
                                <col style={{ width: 40 }} />
                                <col style={{ width: 110 }} />
                                <col style={{ width: 220 }} />
                                <col style={{ width: 100 }} />
                                <col style={{ width: 70 }} />
                                <col style={{ width: 120 }} />
                                <col style={{ width: 140 }} />
                                {vendorQuotes.map((quote) => <col key={quote.id} style={{ width: 190 }} />)}
                              </colgroup>
                              <thead>
                                <tr>
                                  <th style={{ textAlign: 'center' }}>#</th>
                                  <th>Date</th>
                                  <th>Item Name</th>
                                  <th style={{ textAlign: 'right' }}>Quantity</th>
                                  <th style={{ textAlign: 'center' }}>Unit</th>
                                  <th style={{ textAlign: 'center' }}>Item Type</th>
                                  <th>Brand Name</th>
                                  {vendorQuotes.map((quote) => (
                                    <th key={quote.id} style={{ textAlign: 'right', whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                                      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.35rem' }}>
                                        <span>{quote.vendorName}</span>
                                        <button
                                          type="button"
                                          className="btn btn-secondary"
                                          style={{ fontSize: '0.66rem', padding: '0.2rem 0.35rem', whiteSpace: 'nowrap' }}
                                          aria-label={`Edit prices from ${quote.vendorName}`}
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            setPricingFor(inq);
                                            setEditingVendorQuote(quote);
                                          }}
                                        >
                                          <Pencil size={11} /> Edit
                                        </button>
                                      </div>
                                      <div style={{ fontSize: '0.72rem', fontWeight: 400, color: 'var(--text-muted)' }}>Rate / GST</div>
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {items.map((it, idx) => {
                                  const lowestRate = lowestVendorRateForItem(vendorQuotes, it.id);
                                  return (
                                    <tr key={it.id || idx}>
                                      <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                                      <td>{it.date}</td>
                                      <td style={{ fontWeight: 600 }}>{it.itemName}</td>
                                      <td style={{ textAlign: 'right' }}>{it.quantity}</td>
                                      <td style={{ textAlign: 'center' }}>{it.unit}</td>
                                      <td style={{ textAlign: 'center' }}>
                                        <span
                                          className="badge"
                                          style={
                                            it.itemType === 'Branded'
                                              ? { background: 'rgba(59,130,246,0.12)', color: 'var(--primary)' }
                                              : { background: 'var(--bg)', color: 'var(--text-muted)' }
                                          }
                                        >
                                          {it.itemType}
                                        </span>
                                      </td>
                                      <td>{it.itemType === 'Branded' ? it.brandName : <span style={{ color: 'var(--text-muted)' }}>—</span>}</td>
                                      {vendorQuotes.map((quote) => {
                                        const price = (Array.isArray(quote.items) ? quote.items : [])
                                          .find((entry) => entry.itemId === it.id);
                                        const isLowest = price && lowestRate !== null && Number(price.rate) === lowestRate;
                                        return (
                                          <td
                                            key={quote.id}
                                            title={isLowest ? 'Lowest quoted rate for this item' : undefined}
                                            style={{
                                              textAlign: 'right',
                                              whiteSpace: 'nowrap',
                                              backgroundColor: isLowest ? 'rgba(34, 197, 94, 0.18)' : undefined,
                                            }}
                                          >
                                            {price ? (
                                              <>
                                                <div style={{ fontWeight: isLowest ? 700 : 600 }}>{formatCurrency(price.rate)} / {it.unit}</div>
                                                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>GST {price.gstPercent}%</div>
                                              </>
                                            ) : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  );
                                })}
                              </tbody>
                              {vendorQuotes.length > 0 && (
                                <tfoot>
                                  {[
                                    ['Total (excluding tax)', 'subtotal'],
                                    ['Tax amount', 'tax'],
                                    ['Total amount', 'total'],
                                  ].map(([label, totalKey]) => (
                                    <tr key={totalKey} style={{ background: 'var(--bg)', fontWeight: 600 }}>
                                      <td colSpan={7} style={{ textAlign: 'right' }}>{label}</td>
                                      {vendorQuotes.map((quote, index) => (
                                        <td key={quote.id} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                          {formatCurrency(vendorTotals[index][totalKey])}
                                        </td>
                                      ))}
                                    </tr>
                                  ))}
                                </tfoot>
                              )}
                            </table>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {addingTo && (
        <AddInquiryItemModal
          inquiry={addingTo}
          onAdd={handleAddItem}
          onClose={() => setAddingTo(null)}
        />
      )}
      {sendingInquiryFor && (
        <SendInquiryModal
          inquiry={sendingInquiryFor}
          onClose={() => setSendingInquiryFor(null)}
        />
      )}
      {pricingFor && (
        <AddVendorPricesModal
          inquiry={pricingFor}
          initialQuote={editingVendorQuote}
          onSave={handleSaveVendorPrices}
          onClose={() => {
            setPricingFor(null);
            setEditingVendorQuote(null);
          }}
        />
      )}
    </div>
  );
}
