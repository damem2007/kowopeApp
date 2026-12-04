import { state } from './store.ts'
import { providers, currencySigns, currencyNames } from './catalog.tsx'
import { render } from '../ui/render.tsx'

const recurringFrequencyLabel = value => ({
  weekly: 'Weekly',
  biweekly: 'Biweekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
}[String(value || '').trim().toLowerCase()] || String(value || 'Monthly'))

const recurringCalendarDay = value => {
  const text = value instanceof Date ? value.toISOString() : String(value || '')
  const match = text.match(/^\d{4}-\d{2}-\d{2}/)
  return match ? match[0] : ''
}

export async function bootKowope() {
  state.onboarding = null
  state.activeTour = null
  state.onboardingSuppressAuto = false
  const authResponse = await fetch('/api/auth/status')
  // console.log(authResponse);
  const authStatus = await authResponse.json()
  state.allowSignup = authStatus.allowSignup
  state.ownerSetupRequired = Boolean(authStatus.ownerSetupRequired)
  state.authUserRole = authStatus.role || null
  state.authEmail = authStatus.email || ''
  if (!authStatus.authenticated) { state.authenticated = false; state.currentRoute = 'login'; render(); return }
  state.authenticated = true
  state.currentRoute = 'overview'
  const defaultIntegrations = Object.fromEntries(Object.keys(providers).map(providerId => [providerId, { on: false, acct: '' }]))
  try {
    // Fetch all accessible business profiles to preserve multi-business selection.
    const endpoints = ['/api/clients', '/api/invoices', '/api/business-profiles', '/api/integrations', '/api/payments', '/api/recurring', '/api/currencies']
    endpoints.push('/api/organization')
    if (state.authUserRole === 'owner') endpoints.push('/api/account/security', '/api/platform/users', '/api/platform/user-management')
    const responses = await Promise.allSettled(endpoints.map(endpoint => fetch(endpoint)))
    const parseJsonResponse = async (response, endpoint) => {
      const responseType = response.headers.get('content-type') || ''
      if (!response.ok || !responseType.includes('application/json')) throw new Error(`${endpoint} returned ${response.status} ${responseType || 'non-JSON response'}`)
      return response.json()
    }
    const readResponse = async (responseResult, endpoint, fallback) => responseResult.status === 'fulfilled' ? parseJsonResponse(responseResult.value, endpoint).catch(error => { console.error(`Kowope API request failed: ${endpoint}`, error); return fallback }) : (console.error(`Kowope API request failed: ${endpoint}`, responseResult.reason), fallback)
    const readBusinessProfiles = async responseResult => {
      if (responseResult.status !== 'fulfilled') return [];
      try {
        const profiles = await parseJsonResponse(responseResult.value, '/api/business-profiles');
        return Array.isArray(profiles) ? profiles : [];
      } catch (error) {
        console.error('Kowope business profile request failed:', error);
        return [];
      }
    };
    const [clients, invoices, businessProfiles, integrationRecords, paymentRecords, recurringRecords, currencies] = await Promise.all([
      readResponse(responses[0], '/api/clients', []),
      readResponse(responses[1], '/api/invoices', []),
      readBusinessProfiles(responses[2]),
      readResponse(responses[3], '/api/integrations', []),
      readResponse(responses[4], '/api/payments', []),
      readResponse(responses[5], '/api/recurring', []),
      readResponse(responses[6], '/api/currencies', []),
    ])
    const organizationResponseIndex = 7
    state.organization = await readResponse(responses[organizationResponseIndex], '/api/organization', null)
    if (state.authUserRole === 'owner') {
      state.securitySettings = await readResponse(responses[8], '/api/account/security', null)
      state.platformUsers = await readResponse(responses[9], '/api/platform/users', [])
      state.platformUserManagement = await readResponse(responses[10], '/api/platform/user-management', null)
    }
    currencies.forEach(currency => { currencySigns[currency.code] = currency.sign; currencyNames[currency.code] = currency.name })
    const firstBusinessProfile = businessProfiles[0] || {}
    state.defaultCurrency = firstBusinessProfile.default_currency || 'USD'
    state.clientNames = clients.map(clientRecord => clientRecord.name)
    state.clientIds = clients.map(clientRecord => clientRecord.id)
    state.clientDetails = clients.map(clientRecord => ({ e: clientRecord.email, p: clientRecord.phone || '', a: clientRecord.address || '' }))
    state.invoices = invoices.map(invoiceRecord => ({ businessProfileId: invoiceRecord.business_profile_id ?? null, replacesInvoiceId: invoiceRecord.replaces_invoice_id ?? null, id: invoiceRecord.id, number: invoiceRecord.number, c: Math.max(0, clients.findIndex(clientRecord => clientRecord.id === invoiceRecord.client_id)), a: Number(invoiceRecord.amount), due: invoiceRecord.due_date || '', s: invoiceRecord.status, rec: Boolean(invoiceRecord.schedule_id), cur: invoiceRecord.currency || 'USD', n: invoiceRecord.payment_instructions || '' }))
    state.payments = paymentRecords.map(paymentRecord => ({ invoiceId: paymentRecord.invoice_id, d: paymentRecord.date, inv: paymentRecord.invoice_number || paymentRecord.invoice_id, c: Math.max(0, clients.findIndex(clientRecord => clientRecord.id === paymentRecord.client_id)), m: paymentRecord.method || paymentRecord.source || 'Manual', a: Number(paymentRecord.amount) }))
    state.recurringServices = recurringRecords.map(scheduleRecord => ({ businessProfileId: scheduleRecord.business_profile_id ?? null, id: scheduleRecord.id, c: Math.max(0, clients.findIndex(clientRecord => clientRecord.id === scheduleRecord.client_id)), a: Number(scheduleRecord.current_amount || 0), d: scheduleRecord.description, f: recurringFrequencyLabel(scheduleRecord.frequency), next: recurringCalendarDay(scheduleRecord.next_run_at), endAt: recurringCalendarDay(scheduleRecord.end_at), st: scheduleRecord.status === 'active' ? 'Active' : scheduleRecord.status === 'cancelled' ? 'Cancelled' : scheduleRecord.status === 'completed' ? 'Completed' : 'Paused', auto: scheduleRecord.auto_send, sourceInvoiceId: scheduleRecord.source_invoice_id || null, src: scheduleRecord.source_invoice_number || '' }))
    state.numberingBusinessProfileId = businessProfiles[0]?.id ?? null
    state.numberingBusinessIndex = 0
    state.businessProfiles = businessProfiles.length ? businessProfiles.map(businessProfile => ({ id: businessProfile.id, n: businessProfile.name || 'Your business', a: businessProfile.address || '', e: businessProfile.email || '', p: businessProfile.phone || '', paymentInstructions: businessProfile.payment_instructions || '', invoicePrefix: businessProfile.invoice_prefix || 'INV-', invoicePadding: businessProfile.invoice_number_padding || 4, invoiceFormat: businessProfile.invoice_number_format || '{PREFIX}{YYYY}-{NUMBER}', preferredEmailProvider: businessProfile.preferred_email_provider || '', logoDataUrl: businessProfile.logo_data_url || '' })) : [{ n: 'Your business', a: '', e: '', p: '', paymentInstructions: '', invoicePrefix: 'INV-', invoicePadding: 4, invoiceFormat: '{PREFIX}{YYYY}-{NUMBER}', preferredEmailProvider: '', logoDataUrl: '' }]
    // Integration status is platform-global. Every authenticated user may see
    // the status, while the API withholds configuration secrets from nonowners.
    // Only known provider rows are mapped; a missing row means Off.
    const connectedIntegrations = Object.fromEntries(integrationRecords.map(integrationRecord => [integrationRecord.provider, {
      on: integrationRecord.connected === true || String(integrationRecord.status || '').toLowerCase() === 'connected',
      acct: integrationRecord.account_label || '',
      config: (() => { try { return JSON.parse(integrationRecord.config_json || '{}') } catch { return {} } })(),
    }]))
    state.integrations = Object.fromEntries(Object.keys(providers).map(providerId => [providerId, connectedIntegrations[providerId] || { on: false, acct: '' }]))
  } catch (error) {
    console.error('Kowope API bootstrap failed', error)
    state.clientNames = state.clientNames || []
    state.clientIds = state.clientIds || []
    state.clientDetails = state.clientDetails || []
    state.invoices = state.invoices || []
    state.payments = state.payments || []
    state.recurringServices = state.recurringServices || []
    state.businessProfiles = state.businessProfiles?.length ? state.businessProfiles : [{ n: 'Your business', a: '', e: '', p: '' }]
    state.integrations = defaultIntegrations
  }
  try {
    const response = await fetch('/api/onboarding')
    if (response.ok) state.onboarding = await response.json()
  } catch { /* Onboarding is optional; a failure must not block the app. */ }
  render()
}
