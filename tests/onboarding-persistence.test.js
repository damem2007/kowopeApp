import test from 'node:test'
import assert from 'node:assert/strict'
import Database from 'better-sqlite3'
import { runMigrations } from '../server/db/migrations.js'
import { createSqliteAsyncAdapter } from '../server/db/sqlite-async-adapter.js'
import { readOnboarding, saveTourProgress, updateOnboardingPreferences, readPlatformTours, updatePlatformTours } from '../server/services/onboarding.js'

test('onboarding migration and state preserve eligibility, preferences and tenant isolation', async () => {
  const connection = new Database(':memory:')
  connection.pragma('foreign_keys = ON')
  // Start from a minimal version-45 database; historical migrations are not
  // replayed here because this test covers the upgrade, not legacy rebuilds.
  connection.exec(`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, role TEXT);
    CREATE TABLE clients (id TEXT PRIMARY KEY, organization_id INTEGER, created_by_user_id TEXT);
    CREATE TABLE invoices (id TEXT PRIMARY KEY, organization_id INTEGER, user_id TEXT, sent_at TEXT);
    CREATE TABLE payments (id INTEGER PRIMARY KEY, organization_id INTEGER, user_id TEXT);`)
  const insertVersion = connection.prepare('INSERT INTO schema_migrations (version) VALUES (?)')
  for (let version = 1; version <= 45; version++) insertVersion.run(version)
  runMigrations(connection)
  connection.prepare("INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)").run('new', 'new@example.test', 'hash', 'user')
  connection.prepare("INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)").run('old', 'old@example.test', 'hash', 'user')
  connection.prepare('INSERT INTO onboarding_preferences (user_id, eligible) VALUES (?, 1)').run('new')
  const db = createSqliteAsyncAdapter(connection)
  const newUser = { id: 'new', organization_id: null }, oldUser = { id: 'old', organization_id: null }
  const businesses = async () => []
  try {
    assert.equal((await readOnboarding(db, newUser, businesses)).eligible, true)
    assert.equal((await readOnboarding(db, oldUser, businesses)).eligible, false)
    assert.equal((await readPlatformTours(db)).enabled, true)
    assert.equal((await readPlatformTours(db)).tours.recurring, true)
    // Older versions could leave individual selections on while the master was off.
    connection.prepare('UPDATE onboarding_platform_settings SET enabled = 0 WHERE id = 1').run()
    assert.deepEqual(Object.values((await readPlatformTours(db)).tours), [false, false, false, false, false])
    await updatePlatformTours(db, { tours: { 'first-payment': true } })
    assert.deepEqual(Object.values((await readPlatformTours(db)).tours), [false, false, true, false, false])
    await updatePlatformTours(db, { enabled: true })
    await updatePlatformTours(db, { tours: { recurring: false } })
    await assert.rejects(() => saveTourProgress(db, newUser, 'recurring', { version: 1, status: 'in_progress', currentStep: 0 }), /disabled/)
    assert.equal((await readOnboarding(db, oldUser, businesses)).platformTours.tours.recurring, false)
    await updatePlatformTours(db, { enabled: false })
    assert.deepEqual(Object.values((await readPlatformTours(db)).tours), [false, false, false, false, false])
    await assert.rejects(() => saveTourProgress(db, newUser, 'first-login', { version: 1, status: 'in_progress', currentStep: 0 }), /disabled/)
    await assert.rejects(() => updatePlatformTours(db, { tours: { unknown: true } }), /Invalid/)
    await updatePlatformTours(db, { tours: { recurring: true } })
    const override = await readPlatformTours(db)
    assert.equal(override.enabled, true)
    assert.deepEqual(override.tours, { 'first-login': false, 'first-invoice': false, 'first-payment': false, recurring: true, 'multi-currency': false })
    await saveTourProgress(db, newUser, 'recurring', { version: 1, status: 'in_progress', currentStep: 0 })
    await assert.rejects(() => saveTourProgress(db, newUser, 'first-login', { version: 1, status: 'in_progress', currentStep: 0 }), /disabled/)
    await updatePlatformTours(db, { tours: { recurring: false } })
    assert.equal((await readPlatformTours(db)).enabled, false)
    await updatePlatformTours(db, { enabled: true })
    assert.deepEqual(Object.values((await readPlatformTours(db)).tours), [true, true, true, true, true])
    await updatePlatformTours(db, { enabled: true, tours: { recurring: true } })
    connection.prepare('INSERT INTO clients (id, created_by_user_id) VALUES (?, ?)').run('client-1', 'new')
    connection.prepare('INSERT INTO invoices (id, user_id, sent_at) VALUES (?, ?, ?)').run('invoice-1', 'new', '2026-01-01')
    connection.prepare('INSERT INTO payments (id, user_id) VALUES (?, ?)').run(1, 'new')
    const completeBusiness = async () => [{ name: 'Test business', email: 'owner@example.test', address: 'Test address' }]
    assert.deepEqual((await readOnboarding(db, newUser, completeBusiness)).milestones,
      { business: true, client: true, invoice: true, sent: true, payment: true })
    assert.deepEqual((await readOnboarding(db, oldUser, businesses)).milestones,
      { business: false, client: false, invoice: false, sent: false, payment: false })
    await saveTourProgress(db, newUser, 'first-login', { version: 1, status: 'dismissed', currentStep: 0 })
    await updateOnboardingPreferences(db, newUser, { proactiveEnabled: false, checklistDismissed: true })
    const resumed = await readOnboarding(db, newUser, businesses)
    assert.equal(resumed.proactiveEnabled, false)
    assert.equal(resumed.checklistDismissed, true)
    assert.equal(resumed.tours.find(tour => tour.tour_id === 'first-login').status, 'dismissed')
    assert.deepEqual((await readOnboarding(db, oldUser, businesses)).tours, [])
    const otherContext = await readOnboarding(db, { ...newUser, organization_id: 123 }, businesses)
    assert.deepEqual(otherContext.tours, [])
    assert.equal(otherContext.checklistDismissed, false)
    assert.equal(otherContext.proactiveEnabled, false)
    await assert.rejects(() => saveTourProgress(db, newUser, 'first-login', { version: 1, status: 'completed', currentStep: 99 }), /Invalid/)
    await assert.rejects(() => updateOnboardingPreferences(db, newUser, { eligible: true }), /Invalid/)
  } finally { await db.close() }
})
