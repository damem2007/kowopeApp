import { accessibleScopeClause, accessibleScopeParameters } from './access-scope.js'

export const tourLengths = Object.freeze({ 'first-login': 3, 'first-invoice': 5, 'first-payment': 3, recurring: 4, 'multi-currency': 3 })
export const onboardingContext = user => user.organization_id == null ? 'personal' : `organization:${user.organization_id}`
const tourColumns = Object.freeze({ 'first-login': 'first_login', 'first-invoice': 'first_invoice', 'first-payment': 'first_payment', recurring: 'recurring', 'multi-currency': 'multi_currency' })

export async function readPlatformTours(db) {
  const row = await db.prepare('SELECT * FROM onboarding_platform_settings WHERE id = 1').get()
  if (!row) throw new Error('Platform tour settings are unavailable.')
  const tours = Object.fromEntries(Object.entries(tourColumns).map(([id, column]) => [id, Boolean(row.enabled && row[column])]))
  return { enabled: Object.values(tours).some(Boolean), tours }
}

export async function updatePlatformTours(db, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['enabled', 'tours'].includes(key)) ||
      (input.enabled !== undefined && typeof input.enabled !== 'boolean') ||
      (input.tours !== undefined && (!input.tours || typeof input.tours !== 'object' || Array.isArray(input.tours) || Object.entries(input.tours).some(([id, enabled]) => !Object.hasOwn(tourColumns, id) || typeof enabled !== 'boolean')))) throw new TypeError('Invalid platform tour settings.')
  await db.transaction(async () => {
    // Serialize updates and convert any older master-off state to the actual
    // all-off selection before applying individual overrides.
    await db.prepare('UPDATE onboarding_platform_settings SET enabled = enabled WHERE id = 1').run()
    if (input.enabled !== undefined) {
      const value = Number(input.enabled)
      await db.prepare('UPDATE onboarding_platform_settings SET enabled = ?, first_login = ?, first_invoice = ?, first_payment = ?, recurring = ?, multi_currency = ? WHERE id = 1').run(value, value, value, value, value, value)
    } else {
      await db.prepare('UPDATE onboarding_platform_settings SET first_login = 0, first_invoice = 0, first_payment = 0, recurring = 0, multi_currency = 0 WHERE id = 1 AND enabled = 0').run()
    }
    for (const [id, enabled] of Object.entries(input.tours || {})) await db.prepare(`UPDATE onboarding_platform_settings SET ${tourColumns[id]} = ? WHERE id = 1`).run(Number(enabled))
    await db.prepare('UPDATE onboarding_platform_settings SET enabled = CASE WHEN first_login = 1 OR first_invoice = 1 OR first_payment = 1 OR recurring = 1 OR multi_currency = 1 THEN 1 ELSE 0 END WHERE id = 1').run()
  })()
  return readPlatformTours(db)
}

export async function readOnboarding(db, user, getBusinesses) {
  const context = onboardingContext(user)
  const preferences = await db.prepare('SELECT eligible, proactive_enabled FROM onboarding_preferences WHERE user_id = ?').get(user.id)
  const checklist = await db.prepare('SELECT checklist_dismissed, checklist_collapsed FROM onboarding_context WHERE user_id = ? AND context_key = ?').get(user.id, context)
  const tours = await db.prepare('SELECT tour_id, version, status, current_step, finished_at FROM onboarding_progress WHERE user_id = ? AND context_key = ?').all(user.id, context)
  const scope = accessibleScopeParameters(user)
  const [businesses, client, invoice, sent, payment, platformTours] = await Promise.all([
    getBusinesses(user),
    db.prepare(`SELECT id FROM clients WHERE ${accessibleScopeClause('', 'created_by_user_id')} LIMIT 1`).get(...scope),
    db.prepare(`SELECT id FROM invoices WHERE ${accessibleScopeClause()} LIMIT 1`).get(...scope),
    db.prepare(`SELECT id FROM invoices WHERE ${accessibleScopeClause()} AND sent_at IS NOT NULL LIMIT 1`).get(...scope),
    db.prepare(`SELECT id FROM payments WHERE ${accessibleScopeClause()} LIMIT 1`).get(...scope),
    readPlatformTours(db),
  ])
  return { eligible: Boolean(preferences?.eligible), proactiveEnabled: preferences ? Boolean(preferences.proactive_enabled) : true,
    checklistDismissed: Boolean(checklist?.checklist_dismissed), checklistCollapsed: Boolean(checklist?.checklist_collapsed), tours, platformTours,
    milestones: { business: businesses.some(b => Boolean(b.name?.trim() && b.email?.trim() && b.address?.trim())), client: Boolean(client), invoice: Boolean(invoice), sent: Boolean(sent), payment: Boolean(payment) } }
}

export async function updateOnboardingPreferences(db, user, input) {
  const keys = ['proactiveEnabled', 'checklistDismissed', 'checklistCollapsed']
  if (!input || Object.keys(input).some(key => !keys.includes(key)) || keys.some(key => input[key] !== undefined && typeof input[key] !== 'boolean')) throw new TypeError('Invalid onboarding preference.')
  const context = onboardingContext(user)
  await db.transaction(async () => {
    await db.prepare('INSERT INTO onboarding_preferences (user_id, eligible, proactive_enabled) VALUES (?, 0, 1) ON CONFLICT (user_id) DO NOTHING').run(user.id)
    await db.prepare('INSERT INTO onboarding_context (user_id, context_key) VALUES (?, ?) ON CONFLICT (user_id, context_key) DO NOTHING').run(user.id, context)
    if (input.proactiveEnabled !== undefined) await db.prepare('UPDATE onboarding_preferences SET proactive_enabled = ? WHERE user_id = ?').run(Number(input.proactiveEnabled), user.id)
    if (input.checklistDismissed !== undefined) await db.prepare('UPDATE onboarding_context SET checklist_dismissed = ? WHERE user_id = ? AND context_key = ?').run(Number(input.checklistDismissed), user.id, context)
    if (input.checklistCollapsed !== undefined) await db.prepare('UPDATE onboarding_context SET checklist_collapsed = ? WHERE user_id = ? AND context_key = ?').run(Number(input.checklistCollapsed), user.id, context)
  })()
}

export async function saveTourProgress(db, user, tourId, input) {
  if (!Object.hasOwn(tourLengths, tourId) || input?.version !== 1 || !['in_progress', 'completed', 'dismissed'].includes(input?.status) || !Number.isInteger(input?.currentStep) || input.currentStep < 0 || input.currentStep >= tourLengths[tourId]) throw new TypeError('Invalid walkthrough progress.')
  const platform = await readPlatformTours(db)
  if (input.status === 'in_progress' && (!platform.enabled || !platform.tours[tourId])) {
    const error = new Error('This guided tour is disabled by the platform.')
    error.status = 403
    throw error
  }
  await db.prepare(`INSERT INTO onboarding_progress (user_id, context_key, tour_id, version, status, current_step, finished_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (user_id, context_key, tour_id) DO UPDATE SET
    version = excluded.version, status = excluded.status, current_step = excluded.current_step, finished_at = excluded.finished_at`).run(user.id, onboardingContext(user), tourId, input.version, input.status, input.currentStep, input.status === 'in_progress' ? null : new Date().toISOString())
}
