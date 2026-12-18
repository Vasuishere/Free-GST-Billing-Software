const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const dayNumber = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[3])) return null;
  return Math.floor(date.getTime() / 86400000);
};

export function isoDateAfterDays(value, days) {
  const day = dayNumber(value);
  const count = Number(days);
  if (day === null || !Number.isFinite(count) || count < 0) return '';
  return new Date((day + Math.floor(count)) * 86400000).toISOString().slice(0, 10);
}

export function supplierPaymentDate({ purchaseDate = '', dueDate = '', paymentDates = [], termsDays } = {}) {
  const actualDate = (paymentDates || []).filter((date) => dayNumber(date) !== null).sort()[0];
  if (actualDate) return actualDate;
  if (dayNumber(dueDate) !== null) return dueDate;
  if (termsDays === undefined || termsDays === null || termsDays === '') return '';
  return isoDateAfterDays(purchaseDate, termsDays);
}

export function capitalCostForOrder({
  purchaseCost = 0,
  vendorPaymentDate = '',
  clientFinalReceiptDate = '',
  annualRate = 12,
  today = new Date(),
} = {}) {
  const start = dayNumber(vendorPaymentDate);
  if (start === null) return { capitalCost: '', capitalHoldDays: '' };
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const end = dayNumber(clientFinalReceiptDate) ?? dayNumber(todayIso);
  const capitalHoldDays = Math.max(0, end - start);
  const capitalCost = r2(Math.max(0, Number(purchaseCost) || 0) * capitalHoldDays * Math.max(0, annualRate) / 100 / 365);
  return { capitalCost, capitalHoldDays };
}
