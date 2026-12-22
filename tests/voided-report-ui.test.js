import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import Module from 'node:module'
import path from 'node:path'

const bundle = await build({
  stdin: { contents: "import React from 'react'; import { renderToStaticMarkup } from 'react-dom/server'; import { reports } from './src/pages/reports.tsx'; export { loadReceivablesReport } from './src/pages/reports.tsx'; export { state } from 'report-test-dependencies'; export const renderReport = () => renderToStaticMarkup(React.createElement(reports));", resolveDir: process.cwd(), loader: 'tsx' },
  bundle: true, write: false, format: 'cjs', platform: 'node', external: ['react', 'react-dom/server'],
  plugins: [{ name: 'report-ui-test-dependencies', setup(builder) {
    builder.onResolve({ filter: /^report-test-dependencies$/ }, () => ({ path: 'dependencies', namespace: 'report-test' }))
    builder.onResolve({ filter: /^\.\.\// }, args => args.importer.endsWith('/src/pages/reports.tsx') && !args.path.endsWith('/reportCsv.ts') ? { path: 'dependencies', namespace: 'report-test' } : undefined)
    builder.onLoad({ filter: /.*/, namespace: 'report-test' }, () => ({ contents: `
      import React from 'react';
      export const state = { reportFilters: { fromDate: '2026-12-01', toDate: '2026-12-31', asOfDate: '2026-12-31', businessProfileId: '', clientId: '', scope: 'account' }, reportsLoading: false, invoices: [], clientIds: [], businessProfiles: [], authUserRole: 'user' };
      export const formatDate = value => value;
      export const formatMoney = (value, currency) => currency + ' ' + value;
      export const hdr = (title, subtitle, action) => React.createElement('header', null, title, subtitle, action);
      export const render = () => {}; export const toast = () => {}; export const openInvoice = () => {}; export const viewClient = () => {};
      export const SearchPicker = () => null;
    `, loader: 'js', resolveDir: process.cwd() }))
  } }],
})
const filename = path.join(process.cwd(), 'tests', 'voided-report-ui-bundle.cjs')
const compiled = new Module(filename)
compiled.filename = filename
compiled.paths = Module._nodeModulePaths(path.dirname(filename))
compiled._compile(bundle.outputFiles[0].text, filename)
const { state, renderReport, loadReceivablesReport } = compiled.exports

test('reports render voided invoices in the audit section', () => {
  state.receivablesReport = {
    currencies: [], invoices: [], payments: [], recurring: [], filterOptions: { profiles: [], clients: [] },
    voidedInvoices: [{ id: 'voided-1', number: 'INV-VOID-1', voided_at: '2026-12-04T03:00:00Z', voided_local_date: '2026-12-03', client_name: 'Test Client', business_name: 'Test Business', void_reason: 'Corrected invoice', currency: 'CAD', amount: 100 }],
  }
  const html = renderReport()
  assert.match(html, /Voided invoices/)
  assert.match(html, /INV-VOID-1/)
  assert.match(html, /Corrected invoice/)
  assert.match(html, /2026-12-03/)
  assert.doesNotMatch(html, /2026-12-04T03:00:00Z/)
  assert.doesNotMatch(html, /No invoices were voided in this reporting period/)
})

test('voided invoices without a recorded void date are labeled clearly', () => {
  state.receivablesReport = { currencies: [], invoices: [], payments: [], recurring: [], filterOptions: { profiles: [], clients: [] }, voidedInvoices: [{ id: 'undated', number: 'INV-UNDATED', voided_at: null, amount: 20, currency: 'CAD' }] }
  const html = renderReport()
  assert.match(html, /INV-UNDATED/)
  assert.match(html, /Date unavailable/)
})

test('report labels undated balances, overpayments and recurring schedule status', () => {
  state.receivablesReport = { currencies: [{ currency: 'CAD', invoiced: 0, collected: 0, outstanding: 50, overdue: 0, clients: [{ id: 'client', name: 'Test Client', outstanding: 50, aging: { current: 0, undated: 50, days1To30: 0, days31To60: 0, days61To90: 0, daysOver90: 0 } }], monthly: [] }], invoices: [], payments: [], recurring: [{ id: 1, status: 'paused', description: 'Test service', next_run_at: '2026-12-31', currency_code: 'CAD', amount: 10 }], filterOptions: { profiles: [], clients: [] }, voidedInvoices: [], overpayments: [{ id: 'overpaid', number: 'INV-OVER', client_name: 'Test Client', currency: 'CAD', amount: 100, collectedToDate: 125, overpaid: 25 }] }
  const html = renderReport()
  assert.match(html, /Due date unavailable/)
  assert.match(html, /INV-OVER/)
  assert.match(html, /Overpaid/)
  assert.match(html, /Paused/)
})

test('invoice register labels missing and invalid due dates', () => {
  state.receivablesReport = { currencies: [], invoices: [{ id: 'missing', number: 'INV-MISSING', due_date: null, currency: 'CAD', outstanding: 10 }, { id: 'invalid', number: 'INV-INVALID', due_date: '2026-02-30', currency: 'CAD', outstanding: 20 }, { id: 'valid', number: 'INV-VALID', due_date: '2026-12-31', currency: 'CAD', outstanding: 30 }], payments: [], recurring: [], filterOptions: { profiles: [], clients: [] }, voidedInvoices: [] }
  const html = renderReport()
  assert.equal((html.match(/Date unavailable/g) || []).length, 2)
  assert.match(html, /2026-12-31/)
  assert.doesNotMatch(html, /Invalid Date|2026-02-30/)
})

test('report requests include the viewer time zone and replace a cached report', async () => {
  const previousFetch = globalThis.fetch
  let requested
  globalThis.fetch = async url => { requested = new URL(url, 'http://example.test'); return Response.json({ voidedInvoices: [{ id: 'newly-voided' }] }) }
  try {
    state.reportsLoading = false
    state.receivablesReport = { voidedInvoices: [] }
    await loadReceivablesReport()
    assert.equal(requested.searchParams.get('timeZone'), Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
    assert.deepEqual(state.receivablesReport.voidedInvoices, [{ id: 'newly-voided' }])
  } finally { globalThis.fetch = previousFetch }
})
