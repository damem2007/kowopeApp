const number = value => Number(value || 0);

// KowoPe displays and records currency amounts to two decimal places. Use
// integer minor units for reporting so binary floating-point residue cannot
// create phantom balances or accumulate across clients and months.
const minorUnits = value => {
  const amount = number(value);
  if (!Number.isFinite(amount)) throw new RangeError('Invalid report amount.');
  const units = Math.sign(amount) * Math.round((Math.abs(amount) + Number.EPSILON * Math.abs(amount)) * 100);
  if (!Number.isSafeInteger(units)) throw new RangeError('Report amount exceeds the supported range.');
  return units;
};
const money = units => units / 100;
const agingMoney = aging => Object.fromEntries(Object.entries(aging).map(([bucket, value]) => [bucket, money(value)]));

const dateOnly = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);

const daysBetween = (from, to) => {
  const fromTime = Date.parse(`${dateOnly(from)}T00:00:00Z`);
  const toTime = Date.parse(`${dateOnly(to)}T00:00:00Z`);
  return Number.isFinite(fromTime) && Number.isFinite(toTime)
    ? Math.max(0, Math.floor((toTime - fromTime) / 86_400_000))
    : 0;
};

export const emptyAging = () => ({ current: 0, undated: 0, days1To30: 0, days31To60: 0, days61To90: 0, daysOver90: 0 });

export const agingBucket = (dueDate, asOfDate) => {
  const day = dateOnly(dueDate);
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) return 'undated';
  if (day >= dateOnly(asOfDate)) return 'current';
  const daysOverdue = daysBetween(dueDate, asOfDate);
  if (daysOverdue <= 30) return 'days1To30';
  if (daysOverdue <= 60) return 'days31To60';
  if (daysOverdue <= 90) return 'days61To90';
  return 'daysOver90';
};

const inPeriod = (date, from, to) => {
  const day = dateOnly(date);
  return (!from || day >= from) && (!to || day <= to);
};

const currencySummary = currency => ({
  currency,
  invoiced: 0,
  collected: 0,
  outstanding: 0,
  overdue: 0,
  overpaid: 0,
  invoiceCount: 0,
  openInvoiceCount: 0,
  aging: emptyAging(),
  clients: new Map(),
  monthly: new Map(),
});

/**
 * Keeps monetary amounts in their original currency. This deliberately does
 * not convert or combine currencies: exchange rates are not ledger data.
 */
export const buildReceivablesReport = ({ invoices = [], payments = [], asOfDate, fromDate, toDate, timeZone = 'UTC' }) => {
  const summaries = new Map();
  const warnings = new Set();
  const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const getSummary = currency => {
    const code = currency || 'USD';
    if (!summaries.has(code)) summaries.set(code, currencySummary(code));
    return summaries.get(code);
  };

  const reportInvoices = invoices.filter(invoice => {
    const isPast = Number(invoice.is_past || 0) === 1;
    const issuedDate = invoice.issue_date ? dateOnly(invoice.issue_date) : invoice.created_at ? voidDateInTimeZone(invoice.created_at, dateFormatter) : '';
    if (issuedDate && issuedDate > asOfDate) return false;
    if (invoice.status === 'Draft' && !isPast) {
      if (invoice.sent_at) warnings.add('Some draft invoices were previously sent, but their status-change history is unavailable. They are excluded.');
      return false;
    }
    if (invoice.status === 'Voided') {
      const voidedDate = invoice.voided_at ? voidDateInTimeZone(invoice.voided_at, dateFormatter) : '';
      if (!voidedDate) {
        warnings.add('Some voided invoices have no recorded void date and are excluded from receivables.');
        return false;
      }
      if (voidedDate <= asOfDate) return false;
    }
    if (!isPast && invoice.sent_at) {
      const sentDate = voidDateInTimeZone(invoice.sent_at, dateFormatter);
      if (!sentDate) {
        warnings.add('Some invoices have an invalid send date; their historical inclusion is estimated.');
      } else if (sentDate > asOfDate) {
        warnings.add('Some invoices have a recorded send date after the as-of date and are excluded; earlier sends are not recorded separately.');
        return false;
      }
    } else if (!isPast && !invoice.sent_at && invoice.status) {
      warnings.add('Some invoices have no recorded send date; their historical inclusion is estimated from the issue or creation date.');
    }
    return true;
  }).map(invoice => {
    const amount = minorUnits(invoice.amount);
    const collectedToDate = minorUnits(invoice.collected_to_date);
    const outstanding = Math.max(0, amount - collectedToDate);
    const overpaid = Math.max(0, collectedToDate - amount);
    const currency = invoice.currency || 'USD';
    const summary = getSummary(currency);
    const reportIssueDate = invoice.issue_date ? dateOnly(invoice.issue_date) : invoice.created_at ? voidDateInTimeZone(invoice.created_at, dateFormatter) : '';
    const reportStatus = invoice.status === 'Voided' || (invoice.status === 'Paid' && outstanding > 0) ? 'Sent' : invoice.status;
    const reportInvoice = { ...invoice, currentStatus: invoice.status, status: reportStatus, reportIssueDate, amount: money(amount), collectedToDate: money(collectedToDate), outstanding: money(outstanding), overpaid: money(overpaid), currency };
    summary.invoiceCount += 1;
    summary.outstanding += outstanding;
    summary.overpaid += overpaid;
    if (outstanding > 0) {
      summary.openInvoiceCount += 1;
      const bucket = agingBucket(invoice.due_date, asOfDate);
      summary.aging[bucket] += outstanding;
      if (bucket !== 'current' && bucket !== 'undated') summary.overdue += outstanding;
      const clientId = invoice.client_id || 'unassigned';
      if (!summary.clients.has(clientId)) {
        summary.clients.set(clientId, { id: clientId, name: invoice.client_name || 'Unassigned client', outstanding: 0, aging: emptyAging() });
      }
      const client = summary.clients.get(clientId);
      client.outstanding += outstanding;
      client.aging[bucket] += outstanding;
    }
    if (inPeriod(reportIssueDate, fromDate, toDate)) {
      summary.invoiced += amount;
      const month = reportIssueDate.slice(0, 7);
      if (month) {
        if (!summary.monthly.has(month)) summary.monthly.set(month, { month, invoiced: 0, collected: 0 });
        summary.monthly.get(month).invoiced += amount;
      }
    }
    return reportInvoice;
  });

  const reportPayments = payments.filter(payment => inPeriod(payment.date, fromDate, toDate)).map(payment => {
    const amount = minorUnits(payment.amount);
    const currency = payment.currency || 'USD';
    const summary = getSummary(currency);
    summary.collected += amount;
    const month = dateOnly(payment.date).slice(0, 7);
    if (month) {
      if (!summary.monthly.has(month)) summary.monthly.set(month, { month, invoiced: 0, collected: 0 });
      summary.monthly.get(month).collected += amount;
    }
    return { ...payment, amount: money(amount), currency };
  });

  return {
    currencies: [...summaries.values()].map(summary => ({
      ...summary,
      invoiced: money(summary.invoiced), collected: money(summary.collected), outstanding: money(summary.outstanding), overdue: money(summary.overdue), overpaid: money(summary.overpaid),
      aging: agingMoney(summary.aging),
      clients: [...summary.clients.values()].sort((left, right) => right.outstanding - left.outstanding).map(client => ({ ...client, outstanding: money(client.outstanding), aging: agingMoney(client.aging) })),
      monthly: [...summary.monthly.values()].sort((left, right) => left.month.localeCompare(right.month)).map(month => ({ ...month, invoiced: money(month.invoiced), collected: money(month.collected) })),
    })).sort((left, right) => left.currency.localeCompare(right.currency)),
    invoices: reportInvoices.filter(invoice => inPeriod(invoice.reportIssueDate, fromDate, toDate)),
    overpayments: reportInvoices.filter(invoice => invoice.overpaid > 0),
    payments: reportPayments.sort((left, right) => dateOnly(right.date).localeCompare(dateOnly(left.date))),
    warnings: [...warnings],
  };
};

const shiftCalendarDate = (date, days) => {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
};

const voidDateInTimeZone = (timestamp, formatter) => {
  // SQLite CURRENT_TIMESTAMP is UTC but has no timezone suffix. PostgreSQL's
  // driver returns a Date for TIMESTAMPTZ; both must represent the same instant.
  let value = timestamp;
  if (typeof value === 'string') {
    value = value.trim().replace(' ', 'T');
    if (!/(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(value)) value += 'Z';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};

/** Fetch candidate invoices and payments as of the report date, preserving scope. */
export const listReceivableInvoices = async (db, { invoiceScope, invoiceScopeParameters, asOfDate, businessProfileId, clientId }) => {
  const filters = ['(i.issue_date IS NULL OR DATE(i.issue_date) <= DATE(?))'];
  const parameters = [...invoiceScopeParameters, asOfDate];
  if (businessProfileId) { filters.push('i.business_profile_id = ?'); parameters.push(businessProfileId); }
  if (clientId) { filters.push('i.client_id = ?'); parameters.push(clientId); }
  return db.prepare(`
    SELECT i.id, i.number, i.client_id, i.amount, i.currency, i.status, i.due_date, i.issue_date,
           i.created_at, i.sent_at, i.voided_at, i.is_past, i.business_profile_id, c.name AS client_name, b.name AS business_name,
           COALESCE(SUM(CASE WHEN DATE(p.date) <= DATE(?) THEN p.amount ELSE 0 END), 0) AS collected_to_date
    FROM invoices i
    LEFT JOIN clients c ON c.id = i.client_id
    LEFT JOIN business_profile b ON b.id = i.business_profile_id
    LEFT JOIN payments p ON p.invoice_id = i.id
    WHERE ${invoiceScope} AND ${filters.join(' AND ')}
    GROUP BY i.id, i.number, i.client_id, i.amount, i.currency, i.status, i.due_date, i.issue_date,
             i.created_at, i.sent_at, i.voided_at, i.is_past, i.business_profile_id, c.name, b.name
    ORDER BY COALESCE(DATE(i.issue_date), DATE(i.created_at)) DESC
  `).all(asOfDate, ...parameters);
};

export const listReportPayments = async (db, { paymentScope, paymentScopeParameters, asOfDate, businessProfileId, clientId }) => {
  const filters = ['DATE(p.date) <= DATE(?)'];
  const parameters = [...paymentScopeParameters, asOfDate];
  if (businessProfileId) { filters.push('i.business_profile_id = ?'); parameters.push(businessProfileId); }
  if (clientId) { filters.push('p.client_id = ?'); parameters.push(clientId); }
  return db.prepare(`
    SELECT p.id, p.invoice_id, p.client_id, p.date, p.method, p.source, p.amount,
           i.number AS invoice_number, i.currency, c.name AS client_name
    FROM payments p JOIN invoices i ON i.id = p.invoice_id
    LEFT JOIN clients c ON c.id = p.client_id
    WHERE ${paymentScope} AND ${filters.join(' AND ')}
    ORDER BY p.date DESC, p.id DESC
  `).all(...parameters);
};

/** Return the audit list by the user's local void date, with report scoping. */
export const listVoidedInvoices = async (db, { invoiceScope, invoiceScopeParameters, fromDate, toDate, businessProfileId, clientId, timeZone = 'UTC' }) => {
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const filters = ["i.status = 'Voided'", '(i.voided_at IS NULL OR (DATE(i.voided_at) >= DATE(?) AND DATE(i.voided_at) <= DATE(?)))'];
  // The database session and user may use different time zones. Fetch a small
  // buffer, then filter by the actual local calendar date (including DST).
  const parameters = [...invoiceScopeParameters, shiftCalendarDate(fromDate, -2), shiftCalendarDate(toDate, 2)];
  if (businessProfileId) { filters.push('i.business_profile_id = ?'); parameters.push(businessProfileId); }
  if (clientId) { filters.push('i.client_id = ?'); parameters.push(clientId); }
  const invoices = await db.prepare(`
    SELECT i.id, i.number, i.client_id, i.amount, i.currency, i.due_date, i.voided_at,
           i.void_reason, i.replaces_invoice_id, i.business_profile_id,
           c.name AS client_name, b.name AS business_name
    FROM invoices i
    LEFT JOIN clients c ON c.id = i.client_id
    LEFT JOIN business_profile b ON b.id = i.business_profile_id
    WHERE ${invoiceScope} AND ${filters.join(' AND ')}
    ORDER BY i.voided_at DESC, i.created_at DESC
  `).all(...parameters);
  return invoices.map(invoice => ({ ...invoice, voided_local_date: invoice.voided_at ? voidDateInTimeZone(invoice.voided_at, formatter) : '' }))
    .filter(invoice => !invoice.voided_at || (invoice.voided_local_date && invoice.voided_local_date >= fromDate && invoice.voided_local_date <= toDate));
};

/** Apply report scope and entity filters to recurring schedules. */
export const listRecurringForecast = async (db, { recurringScope, recurringScopeParameters, businessProfileId, clientId }) => {
  const filters = [recurringScope];
  const parameters = [...recurringScopeParameters];
  if (businessProfileId) { filters.push('s.business_profile_id = ?'); parameters.push(businessProfileId); }
  if (clientId) { filters.push('s.client_id = ?'); parameters.push(clientId); }
  return db.prepare(`SELECT s.id, s.frequency, s.currency_code, s.next_run_at, s.end_at, s.status, p.amount, c.name AS client_name, s.description
    FROM recurring_schedules s LEFT JOIN clients c ON c.id = s.client_id
    LEFT JOIN schedule_price_history p ON p.schedule_id = s.id AND p.id = (SELECT id FROM schedule_price_history WHERE schedule_id = s.id ORDER BY effective_from DESC, id DESC LIMIT 1)
    WHERE ${filters.join(' AND ')} ORDER BY s.next_run_at`).all(...parameters);
};
