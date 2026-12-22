import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundle = await build({ entryPoints: ['src/modules/reportCsv.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const { buildReportCsv, reportCsvCell } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`)

test('CSV cells neutralize spreadsheet formulas while retaining numeric values and quotes', () => {
  assert.equal(reportCsvCell('=1+1'), '"\'=1+1"')
  assert.equal(reportCsvCell('  +formula'), '"\'  +formula"')
  assert.equal(reportCsvCell('\t@formula'), '"\'\t@formula"')
  assert.equal(reportCsvCell('-formula'), '"\'-formula"')
  assert.equal(reportCsvCell(-12.5), '"-12.5"')
  assert.equal(reportCsvCell('Client "A"'), '"Client ""A"""')
})

test('invoice export retains the original columns and uses as-of status and report date', () => {
  const csv = buildReportCsv({ invoices: [{ number: 'INV-1', reportIssueDate: '2026-01-03', due_date: '2026-02-01', business_name: 'Business', client_name: '=danger', currency: 'CAD', amount: 10.3, collectedToDate: 10.3, outstanding: 0, status: 'Paid' }] }, 'invoices')
  assert.match(csv, /^"Invoice","Issue date","Due date","Business","Client","Currency","Invoiced","Collected as of date","Outstanding","Status"\n/)
  assert.match(csv, /"2026-01-03"/)
  assert.match(csv, /"'=danger"/)
  assert.match(csv, /"10\.3","10\.3","0","Paid"/)
})

test('voided and payment exports work independently of invoice-register rows', () => {
  const report = { invoices: [], voidedInvoices: [{ number: 'INV-V', voided_local_date: '2026-01-04', client_name: 'Client', business_name: 'Business', void_reason: '@reason', currency: 'CAD', amount: '15.00' }], payments: [{ date: '2026-01-05', invoice_number: 'INV-P', client_name: 'Client', currency: 'CAD', amount: 5, method: 'Manual' }] }
  assert.equal(buildReportCsv(report, 'invoices'), null)
  assert.match(buildReportCsv(report, 'voided'), /"INV-V","2026-01-04","Client","Business","'@reason","CAD","15"/)
  assert.match(buildReportCsv(report, 'payments'), /"2026-01-05","INV-P","Client","CAD","5","Manual"/)
})
