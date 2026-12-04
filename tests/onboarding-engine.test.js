import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const bundle = await build({
  stdin: { contents: "export { startTour, moveTour, finishTour } from './src/modules/onboarding.ts'; export { onboardingTours } from './src/modules/onboardingTours.ts'; export { state } from 'test-state'", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{ name: 'test-onboarding-dependencies', setup(builder) {
    builder.onResolve({ filter: /^test-state$/ }, () => ({ path: 'state', namespace: 'onboarding-test' }))
    builder.onResolve({ filter: /store\.ts$/ }, args => args.importer.endsWith('/src/modules/onboarding.ts') ? { path: 'state', namespace: 'onboarding-test' } : undefined)
    builder.onResolve({ filter: /render\.tsx$/ }, args => args.importer.endsWith('/src/modules/onboarding.ts') ? { path: 'render', namespace: 'onboarding-test' } : undefined)
    builder.onLoad({ filter: /.*/, namespace: 'onboarding-test' }, args => ({ contents: args.path === 'state' ? 'export const state = {}' : 'export const render = () => {}', loader: 'js' }))
  } }],
})
const { state, onboardingTours, startTour, moveTour, finishTour } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`)

test('tour activation, exclusivity, navigation, dismissal and manual replay', async () => {
  const originalFetch = globalThis.fetch
  const saved = []
  const info = { eligible: true, proactiveEnabled: true, tours: [], platformTours: { enabled: true, tours: Object.fromEntries(Object.keys(onboardingTours).map(id => [id, true])) } }
  Object.assign(state, { onboarding: info, authenticated: true, activeTour: null, onboardingStarting: false })
  globalThis.fetch = async (url, options) => {
    if (options?.method === 'PUT') { saved.push(JSON.parse(options.body)); return new Response('{}') }
    return Response.json(info)
  }
  try {
    assert.equal(Object.values(onboardingTours).reduce((total, tour) => total + tour.steps.length, 0), 18)
    assert.equal(await startTour('first-login'), true)
    assert.equal(await startTour('first-invoice'), false)
    await moveTour(2)
    assert.equal(state.activeTour.step, 2)
    await moveTour(99)
    assert.equal(state.activeTour.step, 2)
    assert.equal(await finishTour('dismissed'), true)
    assert.equal(state.activeTour, null)
    assert.equal(saved.at(-1).status, 'dismissed')
    state.onboarding.tours = [{ tour_id: 'first-login', status: 'dismissed', current_step: 2 }]
    assert.equal(await startTour('first-login'), false)
    assert.equal(await startTour('first-login', true), true)
    assert.equal(state.activeTour.step, 0)
    assert.equal(await finishTour('completed'), true)
    state.onboarding.proactiveEnabled = false
    assert.equal(await startTour('first-invoice'), false)
    assert.equal(await startTour('recurring', true), true)
    await finishTour('dismissed')
    state.onboarding.eligible = false
    state.onboarding.proactiveEnabled = true
    assert.equal(await startTour('first-payment'), false)
    assert.equal(await startTour('multi-currency', true), true)
    await finishTour('dismissed')
    state.onboarding.platformTours.tours.recurring = false
    assert.equal(await startTour('recurring', true), false)
    state.onboarding.platformTours.enabled = false
    assert.equal(await startTour('multi-currency', true), false)
  } finally { globalThis.fetch = originalFetch }
})
