export type ReportCsvKind = 'invoices' | 'voided' | 'payments';

// Quoting alone does not prevent spreadsheet applications from interpreting
// text as formulas. Prefix dangerous text; leave numeric values numeric.
export const reportCsvCell = (value: unknown) => {
  let text = String(value ?? '');
  if (typeof value === 'string' && (/^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text))) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
};

export function buildReportCsv(report: any, kind: ReportCsvKind): string | null {
  let headers: string[];
  let rows: unknown[][];
  if (kind === 'invoices') {
    headers = ['Invoice', 'Issue date', 'Due date', 'Business', 'Client', 'Currency', 'Invoiced', 'Collected as of date', 'Outstanding', 'Status'];
    rows = (report?.invoices || []).map((invoice: any) => [invoice.number, invoice.reportIssueDate || invoice.issue_date || invoice.created_at, invoice.due_date, invoice.business_name, invoice.client_name, invoice.currency, invoice.amount, invoice.collectedToDate, invoice.outstanding, invoice.status]);
  } else if (kind === 'voided') {
    headers = ['Invoice', 'Voided on', 'Client', 'Business', 'Reason', 'Currency', 'Amount'];
    rows = (report?.voidedInvoices || []).map((invoice: any) => [invoice.number, invoice.voided_local_date || invoice.voided_at || '', invoice.client_name, invoice.business_name, invoice.void_reason, invoice.currency, Number(invoice.amount)]);
  } else {
    headers = ['Date', 'Invoice', 'Client', 'Currency', 'Amount', 'Method'];
    rows = (report?.payments || []).map((payment: any) => [payment.date, payment.invoice_number, payment.client_name, payment.currency, payment.amount, payment.method || payment.source]);
  }
  return rows.length ? [headers, ...rows].map(row => row.map(reportCsvCell).join(',')).join('\n') : null;
}
