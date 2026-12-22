import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { createSqliteAsyncAdapter } from '../server/db/sqlite-async-adapter.js';
import { accessibleScopeClause, accessibleScopeParameters } from '../server/services/access-scope.js';
import { agingBucket, buildReceivablesReport, listVoidedInvoices, listRecurringForecast, listReceivableInvoices, listReportPayments } from '../server/services/reporting.js';

test('receivables reporting preserves currencies and handles partial payments', () => {
  const report = buildReceivablesReport({
    asOfDate: '2026-11-30', fromDate: '2026-11-01', toDate: '2026-11-30',
    invoices: [
      { id: 'cad', amount: 100, collected_to_date: 25, currency: 'CAD', due_date: '2026-10-15', issue_date: '2026-11-01', client_name: 'A' },
      { id: 'usd', amount: 60, collected_to_date: 0, currency: 'USD', due_date: '2026-12-15', issue_date: '2026-11-02', client_name: 'B' },
    ],
    payments: [{ id: 1, amount: 25, currency: 'CAD', date: '2026-11-05' }],
  });
  assert.equal(report.currencies.length, 2);
  assert.equal(report.currencies.find(summary => summary.currency === 'CAD').outstanding, 75);
  assert.equal(report.currencies.find(summary => summary.currency === 'CAD').collected, 25);
  assert.equal(report.currencies.find(summary => summary.currency === 'USD').outstanding, 60);
  assert.equal(agingBucket('2026-10-15', '2026-11-30'), 'days31To60');
});

test('report balances and totals use currency precision without phantom outstanding amounts', () => {
  const report = buildReceivablesReport({
    asOfDate: '2026-12-31', fromDate: '2026-12-01', toDate: '2026-12-31',
    invoices: [
      { id: 'paid', status: 'Paid', amount: 10.30, collected_to_date: 10.2 + 0.1, currency: 'CAD', issue_date: '2026-12-01', due_date: '2026-12-01' },
      { id: 'partial-a', status: 'Sent', amount: 0.30, collected_to_date: 0.10, currency: 'CAD', issue_date: '2026-12-01', due_date: '2026-12-01', client_id: 'client' },
      { id: 'partial-b', status: 'Sent', amount: 0.20, collected_to_date: 0.10, currency: 'CAD', issue_date: '2026-12-01', due_date: '2026-12-01', client_id: 'client' },
    ],
    payments: [{ amount: 0.1, currency: 'CAD', date: '2026-12-01' }, { amount: 0.2, currency: 'CAD', date: '2026-12-01' }],
  });
  const summary = report.currencies[0];
  assert.equal(report.invoices.find(invoice => invoice.id === 'paid').outstanding, 0);
  assert.equal(summary.openInvoiceCount, 2);
  assert.equal(summary.outstanding, 0.3);
  assert.equal(summary.clients[0].aging.days1To30, 0.3);
  assert.equal(summary.collected, 0.3);
  assert.equal(summary.monthly[0].collected, 0.3);
});

test('voided invoices never contribute to receivables, including historical invoices', () => {
  const report = buildReceivablesReport({
    asOfDate: '2026-12-31', fromDate: '2026-12-01', toDate: '2026-12-31',
    invoices: [
      { id: 'voided', status: 'Voided', is_past: 1, amount: 100, currency: 'CAD', issue_date: '2026-12-01' },
      { id: 'open', status: 'Sent', amount: 50, currency: 'CAD', issue_date: '2026-12-01' },
    ],
  });
  assert.deepEqual(report.invoices.map(invoice => invoice.id), ['open']);
  assert.equal(report.currencies[0].invoiced, 50);
  assert.equal(report.currencies[0].outstanding, 50);
  assert.equal(report.currencies[0].invoiceCount, 1);
});

test('historical reports use sent and void dates and the selected as-of payment balance', () => {
  const report = buildReceivablesReport({
    asOfDate: '2026-11-30', fromDate: '2026-11-01', toDate: '2026-11-30', timeZone: 'America/Vancouver',
    invoices: [
      { id: 'later-void', status: 'Voided', amount: 100, collected_to_date: 25, currency: 'CAD', issue_date: '2026-11-01', due_date: '2026-11-10', sent_at: '2026-11-01T18:00:00Z', voided_at: '2026-12-10T18:00:00Z' },
      { id: 'later-send', status: 'Sent', amount: 50, currency: 'CAD', issue_date: '2026-11-01', sent_at: '2026-12-01T18:00:00Z' },
      { id: 'void-by-cutoff', status: 'Voided', amount: 40, currency: 'CAD', issue_date: '2026-11-01', sent_at: '2026-11-01T18:00:00Z', voided_at: '2026-11-30T18:00:00Z' },
      { id: 'draft', status: 'Draft', amount: 20, currency: 'CAD', issue_date: '2026-11-01' },
      { id: 'after-cutoff', status: 'Sent', amount: 60, currency: 'CAD', issue_date: '2026-12-01', sent_at: '2026-12-01T18:00:00Z' },
    ],
  });
  assert.deepEqual(report.invoices.map(invoice => invoice.id), ['later-void']);
  assert.equal(report.invoices[0].status, 'Sent');
  assert.equal(report.invoices[0].currentStatus, 'Voided');
  assert.equal(report.currencies[0].outstanding, 75);
  assert.equal(report.currencies[0].aging.days1To30, 75);
  assert.ok(report.warnings.some(warning => warning.includes('earlier sends')));
});

test('historical report flags missing void dates and handles PostgreSQL timestamp dates locally', () => {
  const report = buildReceivablesReport({
    asOfDate: '2026-11-30', fromDate: '2026-11-01', toDate: '2026-11-30', timeZone: 'America/Vancouver',
    invoices: [
      { id: 'local-creation', status: 'Sent', amount: 12, currency: 'CAD', created_at: new Date('2026-12-01T03:00:00Z'), sent_at: new Date('2026-12-01T03:15:00Z') },
      { id: 'unknown-void', status: 'Voided', amount: 10, currency: 'CAD', issue_date: '2026-11-01', voided_at: null },
    ],
  });
  assert.deepEqual(report.invoices.map(invoice => invoice.id), ['local-creation']);
  assert.equal(report.invoices[0].reportIssueDate, '2026-11-30');
  assert.equal(report.currencies[0].invoiced, 12);
  assert.ok(report.warnings.some(warning => warning.includes('no recorded void date')));
});

test('database report queries preserve scope and reconstruct as-of payments before later voids', async () => {
  const connection = new Database(':memory:');
  connection.exec(`CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE business_profile (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE invoices (id TEXT PRIMARY KEY, number TEXT, client_id TEXT, amount REAL, currency TEXT, status TEXT, due_date TEXT, issue_date TEXT, created_at TEXT, sent_at TEXT, voided_at TEXT, is_past INTEGER, business_profile_id INTEGER, organization_id INTEGER, user_id TEXT);
    CREATE TABLE payments (id INTEGER PRIMARY KEY, invoice_id TEXT, client_id TEXT, date TEXT, method TEXT, source TEXT, amount REAL, organization_id INTEGER, user_id TEXT);
    INSERT INTO clients VALUES ('a', 'Client A'), ('b', 'Client B');
    INSERT INTO business_profile VALUES (1, 'Business A'), (2, 'Business B');
    INSERT INTO invoices VALUES
      ('later-void', 'INV-1', 'a', 100, 'CAD', 'Voided', '2026-11-10', '2026-11-01', '2026-11-01', '2026-11-01', '2026-12-10', 0, 1, NULL, 'user-a'),
      ('later-send', 'INV-2', 'b', 50, 'CAD', 'Sent', '2026-12-15', '2026-11-01', '2026-11-01', '2026-12-01', NULL, 0, 2, 7, 'user-b'),
      ('other-user', 'INV-3', 'a', 300, 'CAD', 'Sent', '2026-11-10', '2026-11-01', '2026-11-01', '2026-11-01', NULL, 0, 1, NULL, 'user-b');
    INSERT INTO payments VALUES
      (1, 'later-void', 'a', '2026-11-15', 'Manual', 'Manual', 25, NULL, 'user-a'),
      (2, 'later-void', 'a', '2026-12-05', 'Manual', 'Manual', 75, NULL, 'user-a'),
      (3, 'other-user', 'a', '2026-11-15', 'Manual', 'Manual', 300, NULL, 'user-b');`);
  const db = createSqliteAsyncAdapter(connection);
  const user = { id: 'user-a', organization_id: 7 };
  const invoiceParams = { invoiceScope: accessibleScopeClause('i'), invoiceScopeParameters: accessibleScopeParameters(user), asOfDate: '2026-11-30' };
  const paymentParams = { paymentScope: accessibleScopeClause('p'), paymentScopeParameters: accessibleScopeParameters(user), asOfDate: '2026-11-30' };
  try {
    const invoices = await listReceivableInvoices(db, invoiceParams);
    const payments = await listReportPayments(db, paymentParams);
    assert.deepEqual(invoices.map(invoice => invoice.id).sort(), ['later-send', 'later-void']);
    assert.deepEqual(payments.map(payment => payment.id), [1]);
    assert.equal(invoices.find(invoice => invoice.id === 'later-void').collected_to_date, 25);
    const report = buildReceivablesReport({ invoices, payments, asOfDate: '2026-11-30', fromDate: '2026-11-01', toDate: '2026-11-30' });
    assert.deepEqual(report.invoices.map(invoice => invoice.id), ['later-void']);
    assert.equal(report.currencies[0].outstanding, 75);
    assert.equal(report.currencies[0].collected, 25);
    assert.deepEqual((await listReceivableInvoices(db, { ...invoiceParams, businessProfileId: 1, clientId: 'a' })).map(invoice => invoice.id), ['later-void']);
    assert.deepEqual((await listReportPayments(db, { ...paymentParams, businessProfileId: 1, clientId: 'a' })).map(payment => payment.id), [1]);
  } finally { await db.close(); }
});

test('undated receivables and overpayments remain visible without inflating overdue balances', () => {
  const report = buildReceivablesReport({
    asOfDate: '2026-12-31', fromDate: '2026-12-01', toDate: '2026-12-31',
    invoices: [
      { id: 'no-due', status: 'Sent', amount: 50, currency: 'CAD', issue_date: '2026-11-01', due_date: null, client_id: 'a' },
      { id: 'bad-due', status: 'Sent', amount: 20, currency: 'CAD', issue_date: '2026-12-01', due_date: '2026-02-30', client_id: 'a' },
      { id: 'overpaid', status: 'Paid', amount: 100, collected_to_date: 125, currency: 'CAD', issue_date: '2026-11-01', due_date: '2026-11-30', client_id: 'a' },
    ],
  });
  const summary = report.currencies[0];
  assert.equal(summary.outstanding, 70);
  assert.equal(summary.aging.undated, 70);
  assert.equal(summary.aging.current, 0);
  assert.equal(summary.overdue, 0);
  assert.equal(summary.overpaid, 25);
  assert.deepEqual(report.overpayments.map(invoice => [invoice.id, invoice.overpaid]), [['overpaid', 25]]);
  assert.equal(agingBucket(null, '2026-12-31'), 'undated');
  assert.equal(agingBucket('2026-02-30', '2026-12-31'), 'undated');
});

test('voided invoice audit list respects date, user, organization, business and client filters', async () => {
  const connection = new Database(':memory:');
  connection.exec(`CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE business_profile (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE invoices (id TEXT PRIMARY KEY, number TEXT, client_id TEXT, amount REAL, currency TEXT,
      due_date TEXT, voided_at TEXT, void_reason TEXT, replaces_invoice_id TEXT, business_profile_id INTEGER,
      status TEXT, organization_id INTEGER, user_id TEXT, created_at TEXT);`);
  connection.exec("INSERT INTO clients VALUES ('client-a', 'Client A'), ('client-b', 'Client B'); INSERT INTO business_profile VALUES (1, 'Business A'), (2, 'Business B')");
  const insert = connection.prepare('INSERT INTO invoices (id, number, client_id, amount, currency, voided_at, void_reason, business_profile_id, status, organization_id, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  insert.run('personal', 'INV-1', 'client-a', 10, 'CAD', '2026-12-01 00:00:00', 'Reason', 1, 'Voided', null, 'user-a', '2026-11-01');
  insert.run('shared', 'INV-2', 'client-b', 20, 'USD', '2026-12-31 23:59:59', 'Reason', 2, 'Voided', 7, 'user-b', '2026-11-01');
  insert.run('other-user', 'INV-3', 'client-a', 30, 'CAD', '2026-12-15', 'Reason', 1, 'Voided', null, 'user-b', '2026-11-01');
  insert.run('other-org', 'INV-4', 'client-a', 40, 'CAD', '2026-12-15', 'Reason', 1, 'Voided', 8, 'user-a', '2026-11-01');
  insert.run('outside', 'INV-5', 'client-a', 50, 'CAD', '2027-01-01', 'Reason', 1, 'Voided', null, 'user-a', '2026-11-01');
  insert.run('sent', 'INV-6', 'client-a', 60, 'CAD', '2026-12-15', 'Reason', 1, 'Sent', null, 'user-a', '2026-11-01');
  insert.run('undated', 'INV-7', 'client-a', 70, 'CAD', null, 'Reason', 1, 'Voided', null, 'user-a', '2026-11-01');
  const db = createSqliteAsyncAdapter(connection);
  const params = { invoiceScope: accessibleScopeClause('i'), invoiceScopeParameters: accessibleScopeParameters({ id: 'user-a', organization_id: 7 }), fromDate: '2026-12-01', toDate: '2026-12-31' };
  try {
    assert.deepEqual((await listVoidedInvoices(db, params)).map(invoice => invoice.id), ['shared', 'personal', 'undated']);
    assert.deepEqual((await listVoidedInvoices(db, { ...params, businessProfileId: 1 })).map(invoice => invoice.id), ['personal', 'undated']);
    assert.deepEqual((await listVoidedInvoices(db, { ...params, clientId: 'client-b' })).map(invoice => invoice.id), ['shared']);
    assert.deepEqual((await listVoidedInvoices(db, { ...params, invoiceScope: '1 = 1', invoiceScopeParameters: [] })).map(invoice => invoice.id).sort(), ['other-org', 'other-user', 'personal', 'shared', 'undated']);
  } finally { await db.close(); }
});

test('voided invoices use the viewer’s calendar date across UTC midnight and daylight saving', async () => {
  const connection = new Database(':memory:');
  connection.exec(`CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE business_profile (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE invoices (id TEXT PRIMARY KEY, number TEXT, client_id TEXT, amount REAL, currency TEXT,
      due_date TEXT, voided_at TEXT, void_reason TEXT, replaces_invoice_id TEXT, business_profile_id INTEGER,
      status TEXT, organization_id INTEGER, user_id TEXT, created_at TEXT);`);
  const insert = connection.prepare("INSERT INTO invoices (id, number, amount, currency, voided_at, status, user_id, created_at) VALUES (?, ?, 10, 'CAD', ?, 'Voided', 'user-a', '2026-01-01')");
  insert.run('evening', 'INV-1', '2026-12-22 03:30:00'); // December 21 in Vancouver.
  insert.run('before-day', 'INV-2', '2026-12-21 07:59:59'); // December 20 in Vancouver.
  insert.run('dst-before', 'INV-3', '2026-03-08 07:59:59'); // March 7 in Vancouver.
  insert.run('dst-start', 'INV-4', '2026-03-08 08:00:00'); // Start of March 8 in Vancouver.
  insert.run('dst-end', 'INV-5', '2026-03-09 06:59:59'); // End of March 8 in Vancouver.
  insert.run('dst-after', 'INV-6', '2026-03-09 07:00:00'); // March 9 in Vancouver.
  const db = createSqliteAsyncAdapter(connection);
  const scope = { invoiceScope: accessibleScopeClause('i'), invoiceScopeParameters: accessibleScopeParameters({ id: 'user-a', organization_id: null }) };
  try {
    const december = { ...scope, fromDate: '2026-12-21', toDate: '2026-12-21' };
    const localVoids = await listVoidedInvoices(db, { ...december, timeZone: 'America/Vancouver' });
    assert.deepEqual(localVoids.map(invoice => invoice.id), ['evening']);
    assert.equal(localVoids[0].voided_local_date, '2026-12-21');
    assert.deepEqual((await listVoidedInvoices(db, { ...december, timeZone: 'UTC' })).map(invoice => invoice.id), ['before-day']);
    const dst = { ...scope, fromDate: '2026-03-08', toDate: '2026-03-08', timeZone: 'America/Vancouver' };
    assert.deepEqual((await listVoidedInvoices(db, dst)).map(invoice => invoice.id).sort(), ['dst-end', 'dst-start']);
    await assert.rejects(() => listVoidedInvoices(db, { ...dst, timeZone: 'Invalid/Zone' }), RangeError);
    const postgresLikeDb = { prepare: () => ({ all: async () => [{ id: 'postgres-date', voided_at: new Date('2026-12-22T03:30:00Z') }] }) };
    assert.deepEqual((await listVoidedInvoices(postgresLikeDb, { ...december, timeZone: 'America/Vancouver' })).map(invoice => invoice.id), ['postgres-date']);
  } finally { await db.close(); }
});

test('recurring forecast respects report scope and business/client filters while preserving status', async () => {
  const connection = new Database(':memory:');
  connection.exec(`CREATE TABLE clients (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE recurring_schedules (id INTEGER PRIMARY KEY, client_id TEXT, business_profile_id INTEGER,
      frequency TEXT, currency_code TEXT, next_run_at TEXT, end_at TEXT, status TEXT, description TEXT,
      organization_id INTEGER, user_id TEXT);
    CREATE TABLE schedule_price_history (id INTEGER PRIMARY KEY, schedule_id INTEGER, amount REAL, effective_from TEXT);
    INSERT INTO clients VALUES ('a', 'Client A'), ('b', 'Client B');
    INSERT INTO recurring_schedules VALUES
      (1, 'a', 1, 'monthly', 'CAD', '2027-01-01', NULL, 'active', 'A', NULL, 'user-a'),
      (2, 'b', 2, 'weekly', 'USD', '2027-02-01', NULL, 'paused', 'B', 7, 'user-b'),
      (3, 'a', 1, 'monthly', 'CAD', '2027-03-01', NULL, 'cancelled', 'C', NULL, 'user-b');
    INSERT INTO schedule_price_history VALUES (1, 1, 10, '2026-01-01'), (2, 1, 12, '2026-02-01'), (3, 2, 20, '2026-01-01');`);
  const db = createSqliteAsyncAdapter(connection);
  const params = { recurringScope: accessibleScopeClause('s'), recurringScopeParameters: accessibleScopeParameters({ id: 'user-a', organization_id: 7 }) };
  try {
    const schedules = await listRecurringForecast(db, params);
    assert.deepEqual(schedules.map(schedule => [schedule.id, schedule.status, schedule.amount]), [[1, 'active', 12], [2, 'paused', 20]]);
    assert.deepEqual((await listRecurringForecast(db, { ...params, businessProfileId: 2 })).map(schedule => schedule.id), [2]);
    assert.deepEqual((await listRecurringForecast(db, { ...params, clientId: 'a' })).map(schedule => schedule.id), [1]);
    assert.deepEqual((await listRecurringForecast(db, { ...params, recurringScope: '1 = 1', recurringScopeParameters: [] })).map(schedule => schedule.id), [1, 2, 3]);
  } finally { await db.close(); }
});
