import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Save } from 'lucide-react';
import { amountDue, belongsToProfile, formatCurrency, isCancelledBill, lineFactor, salesSign, baseQty } from '../utils.js';
import { purchaseTotals, purchaseUnitCost } from '../utils/purchaseOrders.js';
import { capitalCostForOrder, supplierPaymentDate } from '../utils/actualProfit.js';
import { billsInInr } from '../utils/fx.js';
import { getActualProfitMappings, getAllSuppliers, saveActualProfitMappings } from '../store';
import TableExport from './TableExport';
import { toast } from './Toast';

const EMPTY_MAPPINGS = { invoices: {}, lines: {} };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cleanName = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
const dateText = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
};
const stableLineId = (bill, item, index) => `${bill.id}:${item?.id ? `item:${item.id}` : index}`;
const migrateLineMappings = (mappings, bills) => {
  const lines = { ...(mappings.lines || {}) };
  let changed = false;
  for (const bill of bills || []) {
    itemsOf(bill).forEach((item, index) => {
      if (!item?.id) return;
      const oldId = `${bill.id}:${index}`;
      const newId = stableLineId(bill, item, index);
      if (oldId === newId || !lines[oldId]) return;
      if (!lines[newId]) lines[newId] = lines[oldId];
      delete lines[oldId];
      changed = true;
    });
  }
  return changed ? { ...mappings, lines } : mappings;
};
const cashPayments = (bill) => (Array.isArray(bill?.payments) ? bill.payments : Array.isArray(bill?.data?.payments) ? bill.data.payments : [])
  .filter((payment) => !(String(payment?.mode || '').startsWith('credit-')) && Number(payment?.amount) > 0);
const paymentTotal = (payments) => r2((payments || []).reduce((sum, payment) => sum + (Number(payment?.amount) || 0), 0));
const settlementTotal = (bill) => r2(((Array.isArray(bill?.payments) ? bill.payments : bill?.data?.payments) || [])
  .filter((payment) => ['credit-applied', 'credit-transferred-out'].includes(payment?.mode))
  .reduce((sum, payment) => sum + (Number(payment?.amount) || 0), 0));
const expenseNet = (expense) => Math.max(0, r2((Number(expense?.amount) || 0) - (Number(expense?.gstAmount) || 0)));
const itemsOf = (bill) => bill?.data?.items || bill?.items || [];
const lineAmounts = (bill, item, index) => {
  const saved = bill?.data?.totals?.lines?.[index];
  const quantity = Number(item?.quantity) || 0;
  const rate = Number(item?.rate) || 0;
  const taxable = r2(Number.isFinite(Number(saved?.taxable)) ? saved.taxable : quantity * rate);
  const tax = r2((Number(saved?.tax) || 0) + (Number(saved?.cess) || 0));
  return { taxable, total: r2(Number.isFinite(Number(saved?.total)) ? saved.total : taxable + tax) };
};
const matchesPurchaseLine = (saleLine, purchaseLine) => (
  saleLine?.productId && purchaseLine?.productId
    ? saleLine.productId === purchaseLine.productId
    : cleanName(saleLine?.name) === cleanName(purchaseLine?.name)
);
const supplierForPurchase = (purchase, suppliers) => {
  const name = cleanName(purchase?.supplierName);
  const gstin = String(purchase?.supplierGstin || '').trim().toUpperCase();
  if (gstin) {
    return suppliers.find((supplier) => String(supplier.gstin || '').trim().toUpperCase() === gstin)
      || suppliers.find((supplier) => !supplier.gstin && cleanName(supplier.name) === name)
      || null;
  }
  return suppliers.find((supplier) => cleanName(supplier.name) === name) || null;
};

const HEADERS = [
  'Order ID', 'RFQ ID', 'Client PO No.', 'PO Date', 'Invoice No.', 'Invoice Date', 'Client Name', 'Item / Description',
  'Qty', 'Client Sales Value excl. GST (₹)', 'Vendor Name', 'Vendor PO No.', 'Vendor Purchase Cost excl. GST (₹)',
  'Vendor Freight (₹)', 'Client Delivery Freight (₹)', 'Other Direct Expenses (₹)', 'Total Direct Cost (₹)',
  'Gross Profit (₹)', 'Gross Margin %', 'Other Order-Level Expense (₹)', 'Net Profit (₹)', 'Net Profit %',
  'Client Payment Terms', 'Client Due Date', 'Client Payment Received (₹)', 'Outstanding (₹)', 'Order Status',
  'Notes', 'Vendor Payment Date', 'Client Final Receipt Date', 'Capital Hold Days', 'Capital Cost % p.a.',
  'Estimated Capital Cost (₹)', 'Net Profit Actual (₹)',
];
const EXCEL_CURRENCY_COLUMNS = new Set([9, 12, 13, 14, 15, 16, 17, 19, 20, 24, 25, 32, 33]);
const EXCEL_FORMATS = HEADERS.map((_, index) => EXCEL_CURRENCY_COLUMNS.has(index) ? 'currency' : '');

export default function ActualProfitReport({ bills = [], purchases = [], expenses = [], profile, periodRange = {} }) {
  const [mappings, setMappings] = useState(EMPTY_MAPPINGS);
  const [supplierData, setSupplierData] = useState({ profileKey: '', rows: [] });
  const [loaded, setLoaded] = useState(false);
  const [mappingsProfileKey, setMappingsProfileKey] = useState(null);
  const [saving, setSaving] = useState(false);
  const profileKey = `${profile?.gstin || ''}:${profile?.businessName || ''}`;
  const mappingsReady = mappingsProfileKey === profileKey;
  const stableMappings = useMemo(() => migrateLineMappings(mappings, bills), [mappings, bills]);
  const migratedMappings = useRef(null);
  const suppliers = useMemo(() => supplierData.profileKey === profileKey ? supplierData.rows : [], [supplierData, profileKey]);

  useEffect(() => {
    let active = true;
    const mappingsLoad = getActualProfitMappings()
      .then((value) => {
        if (active) {
          setMappings({ ...EMPTY_MAPPINGS, ...(value || {}) });
          setMappingsProfileKey(profileKey);
        }
      })
      .catch(() => { if (active) toast('Could not load Actual Profit & Loss details', 'error'); })
    const suppliersLoad = getAllSuppliers()
      .then((rows) => { if (active) setSupplierData({ profileKey, rows: (rows || []).filter((supplier) => belongsToProfile(supplier, profile)) }); })
      .catch(() => { if (active) toast('Could not load suppliers for credit terms', 'error'); });
    Promise.all([mappingsLoad, suppliersLoad]).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [profile, profileKey]);

  useEffect(() => {
    if (!mappingsReady || stableMappings === mappings || migratedMappings.current === stableMappings) return;
    migratedMappings.current = stableMappings;
    saveActualProfitMappings(stableMappings)
      .catch(() => toast('Could not migrate Actual Profit & Loss item links', 'error'));
  }, [mappings, mappingsReady, stableMappings]);

  const periodSalesBills = useMemo(() => (bills || []).filter((bill) => {
    if (isCancelledBill(bill) || salesSign(bill) <= 0 || !bill.invoiceDate) return false;
    if (periodRange.from && bill.invoiceDate < periodRange.from) return false;
    if (periodRange.to && bill.invoiceDate > periodRange.to) return false;
    return true;
  }), [bills, periodRange.from, periodRange.to]);
  const inrConversion = useMemo(() => billsInInr(periodSalesBills), [periodSalesBills]);
  const excludedCreditNotes = (bills || []).filter((bill) => (
    !isCancelledBill(bill) && salesSign(bill) < 0 && bill.invoiceDate
    && (!periodRange.from || bill.invoiceDate >= periodRange.from)
    && (!periodRange.to || bill.invoiceDate <= periodRange.to)
  )).length;

  const save = async (next) => {
    if (!mappingsReady) return;
    setSaving(true);
    try {
      await saveActualProfitMappings(next);
      toast('Actual Profit & Loss details saved', 'success');
    } catch {
      toast('Could not save Actual Profit & Loss details', 'error');
    } finally {
      setSaving(false);
    }
  };

  const edit = (group, id, key, value, persist = false) => {
    if (!mappingsReady) return;
    const section = stableMappings[group] || {};
    const updatedSettings = { ...(section[id] || {}), [key]: value };
    if (group === 'lines' && key === 'purchaseId') delete updatedSettings.purchaseItemIndex;
    const next = {
      ...stableMappings,
      [group]: { ...section, [id]: updatedSettings },
    };
    setMappings(next);
    if (persist) save(next);
  };

  const reportRows = useMemo(() => {
    const reportPurchases = (purchases || []).filter((purchase) => (
      purchase.kind !== 'po' && purchase.paymentStatus !== 'cancelled' && belongsToProfile(purchase, profile)
    ));
    const reportExpenses = expenses || [];
    const sales = inrConversion.bills;

    return sales.flatMap((bill) => {
      const details = bill.data?.details || {};
      const items = itemsOf(bill);
      const invoiceRows = items.map((item, index) => ({ item, index, ...lineAmounts(bill, item, index) }));
      const invoiceSales = invoiceRows.reduce((sum, row) => sum + row.taxable, 0);
      const invoiceGross = invoiceRows.reduce((sum, row) => sum + row.total, 0);
      const billPayments = cashPayments(bill);
      const received = paymentTotal(billPayments);
      const settlements = settlementTotal(bill);
      const amountOutstanding = Math.max(0, r2(amountDue(bill) - received - settlements));
      const invoiceSettings = stableMappings.invoices?.[bill.id] || {};
      const billFreight = r2(reportExpenses
        .filter((expense) => expense.category === 'Client Delivery Freight' && expense.relatedBillId === bill.id)
        .reduce((sum, expense) => sum + expenseNet(expense), 0));

      return invoiceRows.map((saleRow, rowIndex) => {
        const { item, index, taxable: salesValue, total: lineGross } = saleRow;
        const lineId = stableLineId(bill, item, index);
        const lineSettings = stableMappings.lines?.[lineId] || {};
        const selectedPurchase = reportPurchases.find((purchase) => purchase.id === lineSettings.purchaseId);
        const candidatePurchases = reportPurchases.filter((purchase) => (
          (purchase.items || []).some((purchaseItem) => matchesPurchaseLine(item, purchaseItem))
        ));
        const purchaseItems = selectedPurchase?.items || [];
        const matchedPurchaseIndexes = purchaseItems
          .map((purchaseItem, purchaseIndex) => matchesPurchaseLine(item, purchaseItem) ? purchaseIndex : -1)
          .filter((purchaseIndex) => purchaseIndex >= 0);
        const savedPurchaseItemIndex = Number(lineSettings.purchaseItemIndex);
        const purchaseItemIndex = matchedPurchaseIndexes.includes(savedPurchaseItemIndex)
          ? savedPurchaseItemIndex
          : matchedPurchaseIndexes[0] ?? -1;
        const purchaseItem = purchaseItemIndex >= 0 ? purchaseItems[purchaseItemIndex] : null;
        const purchaseLineCost = purchaseItem
          ? r2((purchaseUnitCost(purchaseItem) / (lineFactor(purchaseItem) || 1)) * baseQty(item))
          : 0;
        const selectedNoPurchase = lineSettings.purchaseId === '__no_purchase__';
        const purchaseCost = purchaseItem ? purchaseLineCost : 0;
        const purchasePayments = selectedPurchase ? cashPayments(selectedPurchase) : [];
        const supplier = selectedPurchase ? supplierForPurchase(selectedPurchase, suppliers) : null;
        const vendorPaymentDate = selectedPurchase
          ? supplierPaymentDate({
            purchaseDate: selectedPurchase.date,
            dueDate: selectedPurchase.dueDate,
            paymentDates: purchasePayments.map((payment) => payment.date),
            termsDays: supplier?.paymentTermsDays,
          })
          : '';
        const purchaseLineTotals = selectedPurchase ? purchaseTotals(purchaseItems) : { taxable: 0 };
        const vendorFreightTotal = selectedPurchase
          ? reportExpenses
            .filter((expense) => expense.category === 'Vendor Freight' && expense.relatedPurchaseId === selectedPurchase.id)
            .reduce((sum, expense) => sum + expenseNet(expense), 0)
          : 0;
        const vendorFreight = purchaseLineTotals.taxable > 0
          ? r2(vendorFreightTotal * (purchaseCost / purchaseLineTotals.taxable))
          : 0;
        const clientFreight = invoiceSales > 0 ? r2(billFreight * (salesValue / invoiceSales)) : 0;
        const otherDirect = Math.max(0, Number(lineSettings.otherDirectExpense) || 0);
        const orderExpense = Math.max(0, Number(invoiceSettings.otherOrderExpense) || 0);
        const orderExpenseShare = invoiceSales > 0 ? r2(orderExpense * salesValue / invoiceSales) : 0;
        const totalDirectCost = r2(purchaseCost + vendorFreight + clientFreight + otherDirect);
        const grossProfit = r2(salesValue - totalDirectCost);
        const netProfit = r2(grossProfit - orderExpenseShare);
        const rowComplete = !!purchaseItem || selectedNoPurchase;
        const clientPaymentShare = invoiceGross > 0 ? lineGross / invoiceGross : 0;
        const settlementPayments = (bill.payments || bill.data?.payments || [])
          .filter((payment) => payment?.mode === 'credit-applied');
        const finalReceiptDate = amountOutstanding <= 0.005 && (billPayments.length || settlementPayments.length)
          ? [...billPayments, ...settlementPayments].map((payment) => payment.date || '').filter(Boolean).sort().slice(-1)[0] || ''
          : '';
        const capital = selectedPurchase && purchaseItem
          ? capitalCostForOrder({
            purchaseCost,
            vendorPaymentDate,
            clientFinalReceiptDate: finalReceiptDate,
          })
          : { capitalCost: 0, capitalHoldDays: '' };
        const rowNotes = !rowComplete ? 'Select the supplier bill or mark this line as having no purchase cost.' : '';

        return {
          key: lineId, bill, item, index, rowIndex, invoiceFirst: rowIndex === 0, lineSettings, invoiceSettings,
          candidatePurchases, selectedPurchase, selectedNoPurchase, rowComplete,
          matchedPurchaseIndexes, purchaseItemIndex,
          orderId: details.salesOrderNo || 'Adhoc',
          rfqId: invoiceSettings.rfqId || '',
          clientPo: details.buyerOrderNo || '',
          poDate: details.buyerOrderDate || '',
          invoiceNo: bill.invoiceNumber || '',
          invoiceDate: bill.invoiceDate || '',
          client: bill.clientName || bill.data?.client?.name || '',
          description: item.name || '',
          quantity: Number(item.quantity) || 0,
          salesValue,
          vendor: selectedPurchase?.supplierName || '',
          vendorBillNo: selectedPurchase?.invoiceNumber || '',
          purchaseCost,
          vendorFreight,
          clientFreight,
          otherDirect,
          totalDirectCost,
          grossProfit,
          grossMargin: salesValue > 0 ? grossProfit / salesValue * 100 : 0,
          orderExpense: orderExpenseShare,
          netProfit,
          netMargin: salesValue > 0 ? netProfit / salesValue * 100 : 0,
          paymentTerms: details.paymentTerms || '',
          dueDate: details.dueDate || '',
          clientReceived: r2(received * clientPaymentShare),
          outstanding: r2(amountOutstanding * clientPaymentShare),
          status: invoiceSettings.orderStatus || details.orderStatus || '',
          notes: bill.data?.internalNote || bill.data?.details?.notes || '',
          vendorPaymentDate,
          clientFinalReceiptDate: dateText(finalReceiptDate),
          capitalHoldDays: capital.capitalHoldDays,
          capitalCost: capital.capitalCost,
          netProfitActual: selectedNoPurchase
            ? netProfit
            : capital.capitalHoldDays === '' ? '' : r2(netProfit - capital.capitalCost),
          rowNotes,
        };
      });
    }).sort((a, b) => a.invoiceDate.localeCompare(b.invoiceDate) || a.invoiceNo.localeCompare(b.invoiceNo) || a.index - b.index);
  }, [inrConversion, purchases, expenses, profile, stableMappings, suppliers]);

  const completeRows = reportRows.filter((row) => row.rowComplete);
  const totals = completeRows.reduce((sum, row) => {
    sum.sales += row.salesValue;
    sum.direct += row.totalDirectCost;
    sum.gross += row.grossProfit;
    sum.net += row.netProfit;
    if (row.selectedNoPurchase || row.capitalHoldDays !== '') {
      sum.capital += row.capitalCost;
      sum.actual += row.netProfitActual;
      sum.capitalRows += 1;
    }
    return sum;
  }, { sales: 0, direct: 0, gross: 0, net: 0, capital: 0, actual: 0, capitalRows: 0 });

  const exportRows = reportRows.map((row) => [
    row.orderId, row.rfqId, row.clientPo, dateText(row.poDate), row.invoiceNo, dateText(row.invoiceDate), row.client, row.description,
    row.quantity, row.salesValue, row.vendor, row.vendorBillNo, row.rowComplete ? row.purchaseCost : '',
    row.vendorFreight, row.clientFreight, row.otherDirect, row.rowComplete ? row.totalDirectCost : '',
    row.rowComplete ? row.grossProfit : '', row.rowComplete ? `${row.grossMargin.toFixed(2)}%` : '',
    row.orderExpense, row.rowComplete ? row.netProfit : '', row.rowComplete ? `${row.netMargin.toFixed(2)}%` : '',
    row.paymentTerms, dateText(row.dueDate), row.clientReceived, row.outstanding, row.status, row.notes,
    dateText(row.vendorPaymentDate), row.clientFinalReceiptDate, row.capitalHoldDays, '12.00%',
    row.rowComplete ? row.capitalCost : '', row.rowComplete ? row.netProfitActual : '',
  ]);

  if (!loaded) return <div className="glass-panel" style={{ padding: '1.5rem' }}>Loading Actual Profit &amp; Loss…</div>;

  return (
    <>
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(190px, 100%), 1fr))', marginBottom: '1rem' }}>
        <div className="stat-card"><div><p className="stat-label">Client Sales (excl. GST)</p><h2 className="stat-value">{formatCurrency(completeRows.length ? totals.sales : 0)}</h2></div></div>
        <div className="stat-card"><div><p className="stat-label">Total Direct Cost</p><h2 className="stat-value">{formatCurrency(totals.direct)}</h2></div></div>
        <div className="stat-card"><div><p className="stat-label">Estimated Capital Cost · 12% p.a.</p><h2 className="stat-value">{totals.capitalRows ? formatCurrency(totals.capital) : '—'}</h2></div></div>
        <div className="stat-card"><div><p className="stat-label">Net Profit Actual</p><h2 className="stat-value" style={{ color: totals.actual >= 0 ? 'var(--success)' : 'var(--danger)' }}>{totals.capitalRows ? formatCurrency(totals.actual) : '—'}</h2></div></div>
      </div>

      <div className="notice notice-info" style={{ display: 'block', marginBottom: '1rem' }}>
        Amounts are shown in ₹. Choose the purchase bill used for each sold item.                         Capital hold days run from the first recorded supplier payment date (or the bill due date / saved supplier credit terms when no payment is recorded) to the client's final receipt date, or today if still unpaid. Negative hold time is zero. Capital cost is based on those days at 12% per year over 365 days. Expenses are linked to an invoice or purchase bill in the Expenses screen.
      </div>
      {inrConversion.missing.length > 0 && (
        <div className="notice notice-warning" role="status" style={{ display: 'block', marginBottom: '1rem' }}>
          {inrConversion.missing.length} foreign-currency invoice(s) are excluded because they have no exchange rate.
        </div>
      )}
      {excludedCreditNotes > 0 && (
        <div className="notice notice-warning" role="status" style={{ display: 'block', marginBottom: '1rem' }}>
          Credit notes are not included in this report ({excludedCreditNotes} in this period).
        </div>
      )}
      {reportRows.some((row) => !row.rowComplete) && (
        <div className="notice notice-warning" role="status" style={{ display: 'block', marginBottom: '1rem' }}>
          <AlertTriangle size={16} /> {reportRows.filter((row) => !row.rowComplete).length} item(s) need a purchase bill link or an explicit no-purchase-cost selection. Profit totals include only completed items.
        </div>
      )}
      {reportRows.some((row) => row.rowComplete && row.purchaseCost > 0 && row.capitalHoldDays === '') && (
        <div className="notice notice-warning" role="status" style={{ display: 'block', marginBottom: '1rem' }}>
          Some linked items have no recorded supplier payment date or saved supplier credit terms. Their capital hold days and Net Profit Actual are left blank.
        </div>
      )}

      <div className="glass-panel" style={{ padding: '1rem' }}>
        <div className="table-header">
          <h3 style={{ margin: 0 }}>Actual Profit &amp; Loss</h3>
          <TableExport title="Actual Profit and Loss" filename="Actual-Profit-and-Loss" headers={HEADERS} rows={exportRows} landscape xlsxFormats={EXCEL_FORMATS} />
        </div>
        {reportRows.length === 0 ? (
          <p className="text-muted">No sales invoices in this period.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ minWidth: 2500 }}>
              <thead><tr>{HEADERS.map((heading) => (
                <th key={heading} title={heading === 'Vendor Payment Date' ? 'First recorded payment date; if none, the purchase bill due date or saved supplier credit terms.' : undefined}>{heading}</th>
              ))}</tr></thead>
              <tbody>
                {reportRows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.orderId}</td>
                    <td style={{ minWidth: 110 }}>
                      {row.invoiceFirst
                      ? <input className="form-input" aria-label={`RFQ ID for ${row.invoiceNo}`} value={stableMappings.invoices?.[row.bill.id]?.rfqId || ''} disabled={saving || !mappingsReady}
                          onChange={(event) => edit('invoices', row.bill.id, 'rfqId', event.target.value)}
                          onBlur={() => save(stableMappings)} />
                        : row.rfqId}
                    </td>
                    <td>{row.clientPo}</td>
                    <td>{dateText(row.poDate)}</td>
                    <td>{row.invoiceNo}</td>
                    <td>{dateText(row.invoiceDate)}</td>
                    <td>{row.client}</td>
                    <td>{row.description}</td>
                    <td>{row.quantity}</td>
                    <td>{formatCurrency(row.salesValue)}</td>
                    <td>{row.vendor}</td>
                    <td style={{ minWidth: 220 }}>
                      <select className="form-input" aria-label={`Purchase bill for ${row.description} on ${row.invoiceNo}`}
                        value={row.lineSettings.purchaseId || ''} disabled={saving || !mappingsReady}
                        onChange={(event) => edit('lines', row.key, 'purchaseId', event.target.value, true)}>
                        <option value="">Select Purchase Bill</option>
                        <option value="__no_purchase__">No purchase cost / service</option>
                        {row.candidatePurchases.map((purchase) => (
                          <option key={purchase.id} value={purchase.id}>{purchase.invoiceNumber || purchase.id} · {purchase.supplierName || 'Supplier'} · {dateText(purchase.date)}</option>
                        ))}
                      </select>
                      {row.selectedPurchase && row.matchedPurchaseIndexes.length > 1 && (
                        <select className="form-input" aria-label={`Purchase line for ${row.description} on ${row.invoiceNo}`}
                          value={row.purchaseItemIndex} disabled={saving || !mappingsReady}
                          onChange={(event) => edit('lines', row.key, 'purchaseItemIndex', Number(event.target.value), true)}>
                          {row.matchedPurchaseIndexes.map((purchaseIndex) => (
                            <option key={purchaseIndex} value={purchaseIndex}>
                              Line {purchaseIndex + 1} · {formatCurrency(purchaseUnitCost(row.selectedPurchase.items[purchaseIndex]))}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>{row.rowComplete ? formatCurrency(row.purchaseCost) : '—'}</td>
                    <td>{formatCurrency(row.vendorFreight)}</td>
                    <td>{formatCurrency(row.clientFreight)}</td>
                    <td style={{ minWidth: 120 }}>
                      <input className="form-input" type="number" min="0" step="0.01" aria-label={`Other direct expenses for ${row.description}`}
                        value={row.lineSettings.otherDirectExpense ?? ''} disabled={saving || !mappingsReady}
                        onChange={(event) => edit('lines', row.key, 'otherDirectExpense', event.target.value)}
                        onBlur={() => save(stableMappings)} />
                    </td>
                    <td>{row.rowComplete ? formatCurrency(row.totalDirectCost) : '—'}</td>
                    <td>{row.rowComplete ? formatCurrency(row.grossProfit) : '—'}</td>
                    <td>{row.rowComplete ? `${row.grossMargin.toFixed(2)}%` : '—'}</td>
                    <td style={{ minWidth: 130 }}>
                      {row.invoiceFirst
                        ? <input className="form-input" type="number" min="0" step="0.01" aria-label={`Other order-level expense for ${row.invoiceNo}`}
                          value={row.invoiceSettings.otherOrderExpense ?? ''} disabled={saving || !mappingsReady}
                          onChange={(event) => edit('invoices', row.bill.id, 'otherOrderExpense', event.target.value)}
                          onBlur={() => save(stableMappings)} />
                        : formatCurrency(row.orderExpense)}
                    </td>
                    <td>{row.rowComplete ? formatCurrency(row.netProfit) : '—'}</td>
                    <td>{row.rowComplete ? `${row.netMargin.toFixed(2)}%` : '—'}</td>
                    <td>{row.paymentTerms}</td>
                    <td>{dateText(row.dueDate)}</td>
                    <td>{formatCurrency(row.clientReceived)}</td>
                    <td>{formatCurrency(row.outstanding)}</td>
                    <td style={{ minWidth: 130 }}>
                      {row.invoiceFirst
                        ? <input className="form-input" aria-label={`Order status for ${row.invoiceNo}`} value={stableMappings.invoices?.[row.bill.id]?.orderStatus || ''} disabled={saving || !mappingsReady}
                          onChange={(event) => edit('invoices', row.bill.id, 'orderStatus', event.target.value)}
                          onBlur={() => save(stableMappings)} placeholder="e.g. Delivered" />
                        : row.status}
                    </td>
                    <td>{row.notes || row.rowNotes}</td>
                    <td>{dateText(row.vendorPaymentDate)}</td>
                    <td>{row.clientFinalReceiptDate}</td>
                    <td>{row.capitalHoldDays}</td>
                    <td>12.00%</td>
                    <td>{row.rowComplete && (row.selectedNoPurchase || row.capitalHoldDays !== '') ? formatCurrency(row.capitalCost) : '—'}</td>
                    <td>{row.rowComplete && (row.selectedNoPurchase || row.capitalHoldDays !== '') ? formatCurrency(row.netProfitActual) : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan="9">Totals (linked items)</th>
                  <th>{formatCurrency(totals.sales)}</th>
                  <th colSpan="6"></th>
                  <th>{formatCurrency(totals.direct)}</th>
                  <th>{formatCurrency(totals.gross)}</th>
                  <th></th>
                  <th>{formatCurrency(totals.gross - totals.net)}</th>
                  <th>{formatCurrency(totals.net)}</th>
                  <th colSpan="11"></th>
                  <th>{totals.capitalRows ? formatCurrency(totals.capital) : '—'}</th>
                  <th>{totals.capitalRows ? formatCurrency(totals.actual) : '—'}</th>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {saving && <p className="text-muted"><Save size={14} /> Saving Actual Profit &amp; Loss details…</p>}
      </div>
    </>
  );
}
