import { useState, useEffect, useMemo } from 'react';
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
} from 'lucide-react';
import { getAllInquiries, deleteInquiry } from '../store';
import { toast } from './Toast';
import { confirmAction } from './ConfirmModal';
import PageHeader from './PageHeader';

export default function InquiriesDashboard({ onNewInquiry }) {
  const [inquiries, setInquiries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'Branded' | 'Generic'
  const [dateFilter, setDateFilter] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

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

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', paddingBottom: '2.5rem' }}>
      <PageHeader
        icon={ClipboardList}
        title="Material Inquiries"
        subtitle="Record every material inquiry and track Item Requisition Numbers across devices."
        actions={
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
                          <td colSpan={7} style={{ background: 'var(--bg)', padding: '0.85rem 1.25rem' }}>
                            {inq.notes && (
                              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.6rem' }}>
                                <strong>Notes:</strong> {inq.notes}
                              </div>
                            )}
                            <table className="data-table" style={{ width: '100%', background: 'var(--surface)', borderRadius: 8 }}>
                              <thead>
                                <tr>
                                  <th>#</th>
                                  <th>Date</th>
                                  <th>Item Name</th>
                                  <th>Quantity</th>
                                  <th>Unit</th>
                                  <th>Item Type</th>
                                  <th>Brand Name</th>
                                </tr>
                              </thead>
                              <tbody>
                                {items.map((it, idx) => (
                                  <tr key={it.id || idx}>
                                    <td>{idx + 1}</td>
                                    <td>{it.date}</td>
                                    <td style={{ fontWeight: 600 }}>{it.itemName}</td>
                                    <td>{it.quantity}</td>
                                    <td>{it.unit}</td>
                                    <td>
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
                                  </tr>
                                ))}
                              </tbody>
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
    </div>
  );
}
