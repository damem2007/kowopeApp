import React, { useEffect } from 'react';
import { state } from '../modules/store.ts';
import { formatDate } from '../modules/date.ts';
import { formatMoney } from '../modules/format.tsx';
import { hdr } from '../ui/layout.tsx';
import { render, toast } from '../ui/render.tsx';
import { openInvoice } from '../actions/invoices.ts';
import { viewClient } from '../actions/clients.ts';
import { SearchPicker } from '../components/SearchPicker.tsx';
import { buildReportCsv, type ReportCsvKind } from '../modules/reportCsv.ts';

const localDate = () => {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

const defaultFilters = () => {
  const today = localDate();
  return { fromDate: `${today.slice(0, 7)}-01`, toDate: today, asOfDate: today, businessProfileId: '', clientId: '', scope: 'account' };
};

const reportFilters = () => state.reportFilters || (state.reportFilters = defaultFilters());

export const loadReceivablesReport = async () => {
  if (state.reportsLoading) return;
  const filters = reportFilters();
  state.reportsLoading = true;
  render();
  try {
    const query = new URLSearchParams({ from: filters.fromDate, to: filters.toDate, asOf: filters.asOfDate, scope: filters.scope, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
    if (filters.businessProfileId) query.set('businessProfileId', filters.businessProfileId);
    if (filters.clientId) query.set('clientId', filters.clientId);
    const response = await fetch(`/api/reports/receivables?${query}`);
    const body = await response.json();
    if (!response.ok) {
      if (response.status === 404) throw new Error('The Reports API is unavailable. Restart or redeploy the Kowope API so it loads the current server routes.');
      throw new Error(body.error || 'Unable to load reports.');
    }
    state.receivablesReport = body;
  } catch (error: any) {
    toast(error.message || 'Unable to load reports.', undefined, { error: true, persistent: true });
  } finally {
    state.reportsLoading = false;
    render();
  }
};

const exportReportCsv = (kind: ReportCsvKind) => {
  const report = state.receivablesReport;
  const csv = buildReportCsv(report, kind);
  if (!csv) return toast(`No ${kind === 'voided' ? 'voided invoices' : kind} to export for this report.`);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  const label = kind === 'invoices' ? 'receivables' : kind === 'voided' ? 'voided-invoices' : 'payments';
  link.download = `kowope-${label}-${report.filters.asOfDate}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
};
export const exportReceivablesCsv = () => exportReportCsv('invoices');

const currencyAmount = (amount: number, currency: string) => formatMoney(amount, currency);
const formatDueDate = (value: unknown) => {
  const day = value instanceof Date ? (Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : '') : String(value || '').slice(0, 10);
  const parsed = new Date(`${day}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
    ? formatDate(day) : 'Date unavailable';
};
const agingColumns = ['current', 'undated', 'days1To30', 'days31To60', 'days61To90', 'daysOver90'] as const;
const agingLabels: Record<(typeof agingColumns)[number], string> = { current: 'Current', undated: 'Due date unavailable', days1To30: '1–30', days31To60: '31–60', days61To90: '61–90', daysOver90: '90+' };
const voidedInvoicesByCurrency = (invoices: any[] = []) => invoices.reduce((groups: Record<string, any[]>, invoice: any) => {
  const currency = invoice.currency || 'USD';
  (groups[currency] ||= []).push(invoice);
  return groups;
}, {});

export function reports() {
  const filters = reportFilters();
  const report = state.receivablesReport;
  useEffect(() => { void loadReceivablesReport(); }, []);
  const options = report?.filterOptions || { profiles: state.businessProfiles || [], clients: [] };
  return <>{hdr('Reports', 'Receivables, collections and recurring forecast. Amounts always remain in their transaction currency.', <div className="row report-header-actions"><button className="btn s" type="button" onClick={exportReceivablesCsv}>Export invoice CSV</button><button className="btn" type="button" onClick={() => void loadReceivablesReport()} disabled={state.reportsLoading}>{state.reportsLoading ? 'Loading…' : 'Run report'}</button></div>)}
    <section className="card report-filters">
      <div>
        <label htmlFor="report-from">From</label>
        <input id="report-from" type="date" defaultValue={filters.fromDate} onChange={event => { 
          filters.fromDate = event.currentTarget.value; 
          }} />
      </div>
      <div>
        <label htmlFor="report-to">To</label>
        <input id="report-to" type="date" defaultValue={filters.toDate} onChange={event => { 
          filters.toDate = event.currentTarget.value; 
          }} />
        </div>
      <div>
        <label htmlFor="report-as-of">As of</label>
        <input id="report-as-of" type="date" defaultValue={filters.asOfDate} onChange={event => { 
          filters.asOfDate = event.currentTarget.value; 
          }} />
        </div>
      <SearchPicker id="reportBusinessPicker" label="Business" value={filters.businessProfileId} options={
        options.profiles.map((profile: any) => ({ 
        id: profile.id, label: profile.name || profile.n || 'Unnamed business' 
        }))} allLabel="All businesses" onChange={businessProfileId => { 
          filters.businessProfileId = businessProfileId; }} />
      <SearchPicker id="reportClientPicker" label="Client" value={filters.clientId} options={
        options.clients.map((client: any) => ({ 
          id: client.id, label: client.name }))} allLabel="All clients" onChange={clientId => { 
            filters.clientId = clientId; }} />
      <div>
        <label htmlFor="report-scope">Scope</label>
        <select id="report-scope" defaultValue={filters.scope} onChange={event => { 
          filters.scope = event.currentTarget.value; }}>
            <option value="account">My account & organization</option>{state.authUserRole === 'owner' && <option value="platform">Platform overview</option>}
        </select>
      </div>
    </section>
    {report?.platform && 
      <div className="grid k4 report-platform">
        <div className="card kpi"><small>Platform users</small><b>{report.platform.users}</b></div>
        <div className="card kpi"><small>Organizations</small><b>{report.platform.organizations}</b></div>
      <div className="card kpi"><small>Business profiles</small><b>{report.platform.businesses}</b></div>
      <div className="card kpi"><small>Generated</small><b className="report-generated">{new Date(report.generatedAt).toLocaleDateString()}</b></div>
      </div>
    }
    {!report && !state.reportsLoading && 
    <div className="card mut">No report data is available yet.</div>}
    {report?.warnings?.length > 0 && <div className="card report-section" role="status"><h2>Report history notes</h2><ul>{report.warnings.map((warning: string) => <li key={warning}>{warning}</li>)}</ul></div>}
    {report?.currencies?.map((summary: any) => 
    <section className="report-section" key={summary.currency}>
      <h2>{summary.currency} receivables</h2>
      <div className="grid k4"><div className="card kpi"><small>Invoiced in period</small><b>{currencyAmount(summary.invoiced, summary.currency)}</b></div><div className="card kpi"><small>Collected in period</small><b>{currencyAmount(summary.collected, summary.currency)}</b></div><div className="card kpi"><small>Outstanding</small><b>{currencyAmount(summary.outstanding, summary.currency)}</b></div><div className="card kpi"><small>Overdue</small><b>{currencyAmount(summary.overdue, summary.currency)}</b></div></div>
      <div className="grid two report-detail-grid"><div className="card tbw"><h3>Accounts receivable aging</h3><p className="mut">Balances as of the selected date include older invoices, regardless of the reporting period.</p><table><thead><tr><th>Client</th>{agingColumns.map(column => <th className="r" key={column}>{agingLabels[column]}</th>)}<th className="r">Total</th></tr></thead><tbody>{summary.clients.length ? summary.clients.map((client: any) => <tr key={client.id}><td>{state.clientIds.includes(client.id) ? <button className="btn s sm" onClick={() => viewClient(client.id)}>{client.name}</button> : client.name}</td>{agingColumns.map(column => <td className="r" key={column}>{currencyAmount(client.aging[column], summary.currency)}</td>)}<td className="r"><b>{currencyAmount(client.outstanding, summary.currency)}</b></td></tr>) : <tr><td colSpan={8} className="mut">No open receivables.</td></tr>}</tbody></table></div>
      <div className="card tbw"><h3>Sales & collections</h3><table><thead><tr><th>Month</th><th className="r">Invoiced</th><th className="r">Collected</th></tr></thead><tbody>{summary.monthly.length ? summary.monthly.map((month: any) => <tr key={month.month}><td>{month.month}</td><td className="r">{currencyAmount(month.invoiced, summary.currency)}</td><td className="r">{currencyAmount(month.collected, summary.currency)}</td></tr>) : <tr><td colSpan={3} className="mut">No activity in this period.</td></tr>}</tbody></table></div></div>
    </section>)}
    {report?.overpayments?.length > 0 && <section className="card tbw report-section"><h2>Invoice overpayments</h2><p className="mut">Payments recorded above the invoice amount as of the selected date. Refunds or credits are not tracked here.</p><table><thead><tr><th>Invoice</th><th>Client</th><th>Currency</th><th className="r">Invoiced</th><th className="r">Collected</th><th className="r">Overpaid</th></tr></thead><tbody>{report.overpayments.map((invoice: any) => <tr key={invoice.id}><td>{state.invoices.some((candidate: any) => candidate.id === invoice.id) ? <button className="btn s sm" onClick={() => openInvoice(String(invoice.id))}>{invoice.number}</button> : invoice.number}</td><td>{invoice.client_name || '—'}</td><td>{invoice.currency}</td><td className="r">{currencyAmount(invoice.amount, invoice.currency)}</td><td className="r">{currencyAmount(invoice.collectedToDate, invoice.currency)}</td><td className="r">{currencyAmount(invoice.overpaid, invoice.currency)}</td></tr>)}</tbody></table></section>}
    {report && <section className="card tbw report-section">
      <h2>Voided invoices</h2>
      <button className="btn s sm" type="button" onClick={() => exportReportCsv('voided')}>Export voided invoices CSV</button>
      <p className="mut">Invoices voided within the selected date range are listed here for audit purposes. Invoices without a recorded void date are also listed. Voided invoices are excluded from receivables on and after their void date.</p>
      {Object.entries(voidedInvoicesByCurrency(report.voidedInvoices)).length ? Object.entries(voidedInvoicesByCurrency(report.voidedInvoices)).map(([currency, voidedInvoices]: [string, any[]]) => <div key={currency} className="report-voided-currency">
        <h3>{currency}</h3>
        <table><thead><tr><th>Invoice</th><th>Voided on</th><th>Client</th><th>Business</th><th>Reason</th><th className="r">Amount</th></tr></thead>
          <tbody>{voidedInvoices.map(invoice => <tr key={invoice.id}>
            <td>{state.invoices.some((candidate: any) => candidate.id === invoice.id) ? <button className="btn s sm" onClick={() => openInvoice(String(invoice.id))}>{invoice.number}</button> : <b>{invoice.number}</b>}</td>
            <td>{invoice.voided_at ? formatDate(invoice.voided_local_date || invoice.voided_at) : 'Date unavailable'}</td>
            <td>{state.clientIds.includes(invoice.client_id) ? <button className="btn s sm" onClick={() => viewClient(invoice.client_id)}>{invoice.client_name || '—'}</button> : invoice.client_name || '—'}</td>
            <td>{invoice.business_name || '—'}</td><td>{invoice.void_reason || '—'}</td>
            <td className="r">{currencyAmount(invoice.amount, currency)}</td>
          </tr>)}</tbody>
        </table>
      </div>) : <p className="mut">No invoices were voided in this reporting period.</p>}
    </section>}
    {report && 
    <div className="grid two report-detail-grid">
      <div className="card tbw">
        <h2>Invoice register</h2>
        <table><thead><tr><th>Invoice</th><th>Client</th><th>Due</th><th className="r">Outstanding</th><th className="r">Currency</th></tr></thead>
          <tbody>{report.invoices.length ? report.invoices.map((invoice: any) => 
            <tr key={invoice.id}>
              <td>{state.invoices.some((candidate: any) => candidate.id === invoice.id) ? <button className="btn s sm" onClick={() => openInvoice(String(invoice.id))}>{invoice.number}</button> : <b>{invoice.number}</b>}<br />
                {/* <span className="mut">{invoice.currency}</span> */}
              </td>
              <td>{state.clientIds.includes(invoice.client_id) ? <button className="btn s sm" onClick={() => viewClient(invoice.client_id)}>{invoice.client_name || '—'}</button> : invoice.client_name || '—'}</td>
              <td>{formatDueDate(invoice.due_date)}</td>
              <td className="r">{currencyAmount(invoice.outstanding, invoice.currency)}</td>
              <td className="r">{invoice.currency}</td>
            </tr>) : <tr>
              <td colSpan={5} className="mut">No invoices in this period.</td>
            </tr>}
          </tbody>
        </table>
      </div>
      <div className="card tbw" style={{overflowX: 'auto'}}>
        <h2>Payment register</h2>
        <button className="btn s sm" type="button" onClick={() => exportReportCsv('payments')}>Export payments CSV</button>
        <table style={{width: '100%', whiteSpace: 'nowrap', borderCollapse: 'collapse' }}><thead><tr><th>Date</th><th>Invoice</th><th className="r">Amount</th><th className="r">Method</th></tr></thead>
          <tbody>{report.payments.length ? report.payments.map((payment: any) => 
            <tr key={payment.id}>
              <td>{formatDate(payment.date)}</td>
              <td>{state.invoices.some((candidate: any) => candidate.id === payment.invoice_id) ? <button className="btn s sm" onClick={() => openInvoice(String(payment.invoice_id))}>{payment.invoice_number || '—'}</button> : payment.invoice_number || '—'}<br />
              {/* <span className="mut">{payment.method}</span> */}</td>
              <td className="r">{currencyAmount(payment.amount, payment.currency)}</td>
              <td className="r">{payment.method}</td>
            </tr>) : <tr><td colSpan={4} className="mut">No payments in this period.</td>
            </tr>}
          </tbody>
        </table>
      </div>
    </div>}
    {report && 
    <div className="card tbw report-section">
      <h2>Recurring forecast</h2>
      <p className="mut">Only active schedules generate future invoices.</p>
      <table><thead><tr><th>Client</th><th>Service</th><th>Status</th><th>Next run</th><th>Duration</th><th className="r">Amount</th></tr></thead>
        <tbody>{report.recurring.length ? report.recurring.map((schedule: any) => 
          <tr key={schedule.id}>
            <td>{schedule.client_name || '—'}</td>
            <td>{schedule.description}</td>
            <td>{schedule.status ? `${String(schedule.status).charAt(0).toUpperCase()}${String(schedule.status).slice(1)}` : 'Unknown'}</td>
            <td>{formatDate(schedule.next_run_at)}</td>
            <td>{schedule.end_at ? `Ends ${formatDate(schedule.end_at)}` : 'Perpetual'}</td>
            <td className="r">{currencyAmount(schedule.amount, schedule.currency_code)}</td>
          </tr>) : <tr><td colSpan={6} className="mut">No recurring services match these filters.</td></tr>}
        </tbody>
      </table>
    </div>}
    <section className="card report-ledger-note">
      <h2>Financial statements</h2><p>{report?.accountingFramework?.message || 'No P&L, Balance Sheet, or Cash Flow until Kowope has ledger-grade accounting data.'}</p>
      <span className="mut">Reserved for the future ledger, account mapping, period close, and disclosed exchange-rate framework.</span>
    </section>
  </>;
}
