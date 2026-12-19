import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronDown, Edit3, Eye, FileText, LockKeyhole, Plus, Search, Send, Settings, SlidersHorizontal } from 'lucide-react';
import { getAllBills } from '../store';
import { amountDue, belongsToProfile, formatCurrency, isCancelledBill, parseLocalDate } from '../utils';
import { inPeriod, periodRange } from '../utils/period';
import { invoiceShareMessage, openWhatsAppShare } from '../utils/share';
import ActionsMenu from './ActionsMenu';
import PageHeader from './PageHeader';
import TableExport from './TableExport';
import { toast } from './Toast';

const isDraftBill = (bill) => bill.status === 'draft' || bill.isDraft === true || bill.data?.isDraft === true;

const salesStatus = (bill) => {
  if (isCancelledBill(bill)) return 'cancelled';
  if (isDraftBill(bill)) return 'draft';
  return bill.status === 'paid' ? 'paid' : 'pending';
};

const salesMode = (bill) => {
  const mode = bill.payments?.slice(-1)[0]?.mode || bill.paymentMode || bill.data?.invoiceOptions?.paymentMode;
  const labels = {
    'bank-transfer': 'Bank Transfer',
    upi: 'UPI',
    cash: 'Cash',
    cheque: 'Cheque',
    card: 'Card',
    other: 'Other',
  };
  return labels[mode] || mode || '—';
};

function SalesInvoicesDashboard({ activeProfile, documents, loaded, search, setSearch, onNew, onEdit, onSettings }) {
  const [statusTab, setStatusTab] = useState('all');
  const [period, setPeriod] = useState('this-month');
  const [customRange, setCustomRange] = useState({ from: '', to: '' });
  const [showDateFilters, setShowDateFilters] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 10;

  const dateRange = useMemo(() => period === 'custom'
      ? (customRange.from || customRange.to
        ? { from: customRange.from || '0000-01-01', to: customRange.to || '9999-12-31' }
        : null)
      : periodRange(period), [customRange, period]);
  const periodBills = useMemo(() => documents.filter((bill) => {
    const billDate = String(bill.invoiceDate || bill.createdAt || '').slice(0, 10);
    return inPeriod(billDate, dateRange);
  }), [dateRange, documents]);
  const counts = useMemo(() => ({
    all: periodBills.length,
    pending: periodBills.filter((bill) => salesStatus(bill) === 'pending').length,
    paid: periodBills.filter((bill) => salesStatus(bill) === 'paid').length,
    cancelled: periodBills.filter((bill) => salesStatus(bill) === 'cancelled').length,
    drafts: periodBills.filter(isDraftBill).length,
  }), [periodBills]);

  const visibleBills = useMemo(() => periodBills.filter((bill) => {
    const status = salesStatus(bill);
    return statusTab === 'all' || (statusTab === 'drafts' ? status === 'draft' : status === statusTab);
  }), [periodBills, statusTab]);

  const pageCount = Math.max(1, Math.ceil(visibleBills.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pageBills = visibleBills.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const totals = useMemo(() => visibleBills.reduce((sum, bill) => {
    if (salesStatus(bill) === 'cancelled' || isDraftBill(bill)) return sum;
    const currency = bill.currency || bill.data?.invoiceOptions?.currency || 'INR';
    const amount = Number(bill.totalAmount ?? bill.data?.totals?.total) || 0;
    const paymentsTotal = (bill.payments || []).reduce((total, payment) => total + (Number(payment.amount) || 0), 0);
    const paid = bill.status === 'paid' ? amount : Math.max(Number(bill.paidAmount) || 0, paymentsTotal);
    if (!sum[currency]) sum[currency] = { total: 0, paid: 0, pending: 0 };
    sum[currency].total += amount;
    sum[currency].paid += Math.min(amount, paid);
    sum[currency].pending += Math.max(0, amountDue(bill) - paid);
    return sum;
  }, {}), [visibleBills]);
  const formatTotals = (field) => Object.entries(totals).length
    ? Object.entries(totals).map(([currency, values]) => formatCurrency(values[field], currency)).join(' · ')
    : formatCurrency(0);

  const setStatus = (status) => { setStatusTab(status); setPage(0); };
  const setPeriodValue = (value) => { setPeriod(value); setPage(0); };
  const updateRange = (key, value) => {
    setCustomRange((range) => ({ ...range, [key]: value }));
    setPage(0);
  };
  const sendInvoice = (bill) => {
    const phone = bill.data?.client?.phone || bill.clientPhone || bill.phone || '';
    if (!openWhatsAppShare(phone, invoiceShareMessage(bill, activeProfile))) {
      toast('Could not open WhatsApp. Allow pop-ups for this page and try again.', 'error');
    }
  };
  const exportRows = visibleBills.map((bill) => [
    bill.invoiceDate || '',
    bill.invoiceNumber || bill.id || '',
    bill.clientName || '',
    Number(bill.totalAmount ?? bill.data?.totals?.total) || 0,
    salesStatus(bill),
    salesMode(bill),
  ]);
  const exportHeaders = ['Date', 'Invoice No.', 'Customer', 'Amount', 'Status', 'Mode'];

  return (
    <div className="dashboard-container sales-invoices-view">
      <PageHeader
        title="Sales"
        meta={`${counts.all} ${counts.all === 1 ? 'invoice' : 'invoices'}`}
        primary={
          <div className="sales-header-actions">
            <button type="button" className="btn btn-secondary" onClick={onSettings} title="Open document settings">
              <Settings size={16} /> Document Settings
            </button>
            <button type="button" className="btn btn-primary" onClick={onNew} title="Create a new tax invoice">
              <Plus size={18} /> Create Invoice
            </button>
          </div>
        }
      />

      <section className="sales-list-panel">
        <div className="sales-status-tabs" role="tablist" aria-label="Filter sales invoices">
          {[
            ['all', 'All'],
            ['pending', 'Pending'],
            ['paid', 'Paid'],
            ['cancelled', 'Cancelled'],
            ['drafts', 'Drafts'],
          ].map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={statusTab === key}
              className={`sales-status-tab${statusTab === key ? ' is-active' : ''}`} onClick={() => setStatus(key)}>
              {label}<span>{counts[key]}</span>
            </button>
          ))}
        </div>

        <div className="sales-toolbar">
          <div className="sales-toolbar-left">
            <div className="search-box sales-search">
              <Search size={16} className="search-icon" />
              <input type="search" className="search-input" aria-label="Search sales invoices"
                placeholder="Search by transaction, customers, invoice etc..."
                value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
            </div>
            <select className="filter-select sales-period" aria-label="Invoice date range"
              value={period} onChange={(event) => {
                setPeriodValue(event.target.value);
                setShowDateFilters(event.target.value === 'custom');
              }}>
              <option value="this-month">This Month</option>
              <option value="last-month">Last Month</option>
              <option value="all">All Time</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>
          <div className="sales-toolbar-right">
            <div className="sales-actions-wrap">
              <button type="button" className="btn btn-secondary sales-actions-button" aria-expanded={showActions}
                onClick={() => setShowActions((shown) => !shown)}>
                Actions <ChevronDown size={15} />
              </button>
              {showActions && (
                <div className="sales-export-menu" role="group" aria-label="Export sales invoices">
                  <TableExport title="Sales" filename="sales-invoices" headers={exportHeaders} rows={exportRows} />
                </div>
              )}
            </div>
            <button type="button" className={`icon-btn sales-filter-button${showDateFilters ? ' is-active' : ''}`}
              aria-label="More date filters" aria-expanded={showDateFilters}
              onClick={() => {
                const next = !showDateFilters;
                setShowDateFilters(next);
                if (next && period !== 'custom') setPeriodValue('custom');
              }}>
              <SlidersHorizontal size={17} />
            </button>
          </div>
        </div>

        {showDateFilters && (
          <div className="sales-date-filters">
            <label>From <input type="date" className="filter-date" value={customRange.from}
              onChange={(event) => updateRange('from', event.target.value)} /></label>
            <label>To <input type="date" className="filter-date" value={customRange.to}
              onChange={(event) => updateRange('to', event.target.value)} /></label>
            <button type="button" className="btn btn-secondary" onClick={() => {
              setCustomRange({ from: '', to: '' });
              setPeriodValue('all');
              setShowDateFilters(false);
            }}>Clear dates</button>
          </div>
        )}

        {!loaded ? (
          <div className="text-muted" style={{ padding: '2rem 1.25rem' }}>Loading sales invoices…</div>
        ) : pageBills.length === 0 ? (
          <div className="empty-state">
            <FileText size={42} />
            <p>{documents.length === 0 ? 'No sales invoices have been created yet.' : 'No invoices match these filters.'}</p>
            {documents.length === 0 && <button type="button" className="btn btn-primary" onClick={onNew}><Plus size={17} /> Create Invoice</button>}
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table sales-invoice-table">
              <thead><tr>
                <th>Amount</th><th>Status</th><th>Mode</th><th>Bill #</th><th>Customer</th>
                <th><span className="sales-date-heading"><CalendarDays size={13} /> Date</span><small>Created time</small></th>
                <th aria-label="Actions" />
              </tr></thead>
              <tbody>
                {pageBills.map((bill) => {
                  const amount = Number(bill.totalAmount ?? bill.data?.totals?.total) || 0;
                  const status = salesStatus(bill);
                  const rawDate = String(bill.invoiceDate || bill.createdAt || '').slice(0, 10);
                  const date = rawDate ? parseLocalDate(rawDate) : null;
                  const createdAt = bill.createdAt ? new Date(bill.createdAt) : null;
                  const createdTime = createdAt && !Number.isNaN(createdAt.getTime())
                    ? createdAt.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '';
                  const customer = bill.clientName || bill.data?.client?.name || '—';
                  const phone = bill.data?.client?.phone || bill.clientPhone || bill.phone || '';
                  return (
                    <tr key={bill.id || bill.invoiceNumber}>
                      <td className="font-bold">{formatCurrency(amount, bill.currency || bill.data?.invoiceOptions?.currency || 'INR')}</td>
                      <td><span className={`sales-status-pill is-${status}`}>{status}</span></td>
                      <td className="text-muted">{salesMode(bill)}</td>
                      <td><div className="sales-invoice-number">{bill.invoiceNumber || bill.id || '—'}</div>
                        <small className="text-muted">by {bill.data?.profile?.businessName || activeProfile?.businessName || 'Your Business'}</small></td>
                      <td><div className="sales-customer-name" title={customer}>{customer}</div>
                        {phone && <small className="text-muted">{phone}</small>}</td>
                      <td>{date ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                        {createdTime && <small className="text-muted">{createdTime}</small>}</td>
                      <td className="sales-row-actions">
                        <button type="button" className="btn btn-secondary sales-row-view" onClick={() => onEdit(bill)}
                          aria-label={`View ${bill.invoiceNumber || 'invoice'}`} title="View invoice"><Eye size={14} /> View</button>
                        <button type="button" className="btn btn-secondary sales-row-send" onClick={() => sendInvoice(bill)}
                          aria-label={`Send ${bill.invoiceNumber || 'invoice'} by WhatsApp`} title={`Send to ${phone || 'WhatsApp'}`}><Send size={14} /> Send</button>
                        <ActionsMenu label={`More actions for ${bill.invoiceNumber || 'invoice'}`} items={[
                          { label: 'Edit invoice', icon: Edit3, onClick: () => onEdit(bill) },
                        ]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="sales-list-footer">
          <div className="sales-totals" aria-label="Invoice totals">
            <span>Total <strong>{formatTotals('total')}</strong></span>
            <span className="is-paid">Paid <strong>{formatTotals('paid')}</strong></span>
            <span className="is-pending">Pending <strong>{formatTotals('pending')}</strong></span>
          </div>
          <div className="sales-pagination" aria-label="Invoice pages">
            <span>{visibleBills.length ? currentPage + 1 : 0} / {pageCount}</span>
            <button type="button" className="icon-btn" aria-label="Previous page" disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}>‹</button>
            <button type="button" className="icon-btn" aria-label="Next page" disabled={currentPage >= pageCount - 1}
              onClick={() => setPage(currentPage + 1)}>›</button>
          </div>
        </div>
      </section>
    </div>
  );
}

const statusForBill = (bill) => {
  if (isCancelledBill(bill)) return 'Cancelled';
  if (bill.convertedTo) return 'Converted';
  const type = bill.invoiceType || bill.data?.invoiceType;
  if (type === 'quotation' || type === 'proforma') return 'Open';
  const status = String(bill.status || 'unpaid');
  return status.charAt(0).toUpperCase() + status.slice(1);
};

export default function SavedSalesDocumentsView({
  activeProfile,
  onNew,
  onEdit,
  invoiceType = 'quotation',
  title = 'Quotations',
  numberLabel = 'Quotation No.',
  noun = 'quotation',
  nouns = 'quotations',
  newLabel = 'New Quotation',
  emptyLabel = 'No quotations have been created yet.',
  onSettings,
}) {
  const [bills, setBills] = useState([]);
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    getAllBills().then((rows) => {
      if (active) setBills(rows || []);
    }).catch((error) => {
      if (active) toast(`Could not load ${nouns}: ${error?.message || error}`, 'error');
    }).finally(() => {
      if (active) setLoaded(true);
    });
    return () => { active = false; };
  }, [nouns]);

  const documents = useMemo(() => {
    const query = search.trim().toLowerCase();
    return bills
      .filter((bill) => (bill.invoiceType || bill.data?.invoiceType) === invoiceType && belongsToProfile(bill, activeProfile))
      .filter((bill) => !query || [
        bill.invoiceNumber, bill.clientName, bill.clientPhone,
        bill.data?.client?.name, bill.data?.client?.phone,
      ].some((value) => String(value || '').toLowerCase().includes(query)))
      .sort((a, b) => String(b.invoiceDate || '').localeCompare(String(a.invoiceDate || ''))
        || String(b.invoiceNumber || '').localeCompare(String(a.invoiceNumber || '')));
  }, [activeProfile, bills, invoiceType, search]);

  if (invoiceType === 'tax-invoice') {
    return <SalesInvoicesDashboard activeProfile={activeProfile} documents={documents} loaded={loaded} search={search}
      setSearch={setSearch} onNew={onNew} onEdit={onEdit} onSettings={onSettings} />;
  }

  return (
    <div className="dashboard-container">
      <PageHeader
        title={title}
        subtitle={`View and manage ${nouns} created for your clients`}
        meta={`${documents.length} ${documents.length === 1 ? noun : nouns}`}
        primary={<button type="button" className="btn btn-primary" onClick={onNew} title={`Create a new ${noun}`}><Plus size={18} /> {newLabel}</button>}
      />
      <div className="glass-panel" style={{ padding: '1rem' }}>
        <div className="table-header" style={{ gap: '0.75rem', flexWrap: 'wrap' }}>
          <div className="search-box" style={{ maxWidth: 360 }}>
            <Search size={16} className="search-icon" />
            <input className="search-input" aria-label={`Search ${nouns}`} placeholder={`Search ${numberLabel.toLowerCase()} or client…`}
              value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          <TableExport title={title} filename={title.replace(/\s+/g, '-')}
            headers={['Date', numberLabel, 'Client', 'Amount', 'Status']}
            rows={documents.map((bill) => [
              bill.invoiceDate || '',
              bill.invoiceNumber || bill.id || '',
              bill.clientName || '',
              Number(bill.totalAmount ?? bill.data?.totals?.total) || 0,
              statusForBill(bill),
            ])} />
        </div>
        {!loaded ? <div className="text-muted" style={{ padding: '1rem 0' }}>Loading {nouns}…</div> : documents.length === 0 ? (
          <div className="empty-state">
            <FileText size={40} />
            <p>{search.trim() ? `No ${nouns} match your search.` : emptyLabel}</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Date</th><th>{numberLabel}</th><th>Client</th><th style={{ textAlign: 'right' }}>Amount</th><th>Status</th><th className="col-center">Action</th></tr></thead>
              <tbody>
                {documents.map((bill) => {
                  const currency = bill.currency || bill.data?.invoiceOptions?.currency || 'INR';
                  const status = statusForBill(bill);
                  const amount = Number(bill.totalAmount ?? bill.data?.totals?.total) || 0;
                  return (
                    <tr key={bill.id || bill.invoiceNumber}>
                      <td className="text-muted">{bill.invoiceDate ? parseLocalDate(bill.invoiceDate).toLocaleDateString('en-IN') : '—'}</td>
                      <td><span className="invoice-badge">{bill.invoiceNumber || bill.id}</span></td>
                      <td className="font-medium">{bill.clientName || '—'}</td>
                      <td className="font-bold" style={{ textAlign: 'right' }}>{formatCurrency(amount, currency)}</td>
                      <td><span className="type-badge">{status}</span></td>
                      <td className="col-center">
                        <button type="button" className="icon-btn icon-btn-blue" onClick={() => onEdit(bill)}
                          title={`Edit ${noun} ${bill.invoiceNumber || bill.id}`} aria-label={`Edit ${noun} ${bill.invoiceNumber || bill.id}`}>
                          <Edit3 size={15} />
                        </button>
                      </td>
                    </tr>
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
