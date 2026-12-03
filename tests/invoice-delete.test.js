import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

// Exercise the real deletion action with an isolated store and fake API.
const bundle = await build({
  stdin: { contents: "export { del } from './src/actions/invoices.ts'; export { state, messages } from 'test-dependencies'", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  plugins: [{
    name: 'isolated-invoice-dependencies',
    setup(build) {
      build.onResolve({ filter: /^test-dependencies$/ }, () => ({ path: 'dependencies', namespace: 'test' }))
      build.onResolve({ filter: /^\.\.?\// }, args => args.importer.endsWith('/src/actions/invoices.ts')
        ? { path: 'dependencies', namespace: 'test' } : undefined)
      build.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: `
        export const state = { invoices: [], recurringServices: [] };
        export const messages = [];
        export const toast = message => messages.push(message);
        export const render = () => {};
        export const today = () => '';
        export const currencySigns = {};
        export const querySelector = () => null;
        export const isMail = () => false;
        export const saveBlob = () => {};
        export const sample = () => {};
        export const calc = () => {};
        export const wiz = () => {};
      `, loader: 'js' }))
    },
  }],
})
const { del, state, messages } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`)

test('successful draft deletion reports success and updates invoice and schedule state', async () => {
  const originalFetch = globalThis.fetch
  state.invoices = [{ id: 'draft', number: 'INV-1' }]
  state.recurringServices = [{ id: 'removed' }, { id: 'detached', sourceInvoiceId: 'draft', src: 'INV-1' }]
  messages.length = 0
  globalThis.fetch = async () => new Response(JSON.stringify({ deletedScheduleIds: ['removed'], detachedScheduleIds: ['detached'] }), { status: 200 })
  try {
    assert.equal(await del('draft'), true)
    assert.deepEqual(state.invoices, [])
    assert.deepEqual(state.recurringServices, [{ id: 'detached', sourceInvoiceId: null, src: '' }])
    assert.match(messages[0], /deleted/)
  } finally { globalThis.fetch = originalFetch }
})

test('failed deletion reports failure and retains the invoice', async () => {
  const originalFetch = globalThis.fetch
  state.invoices = [{ id: 'draft', number: 'INV-1' }]
  messages.length = 0
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Deletion rejected' }), { status: 400 })
  try {
    assert.equal(await del('draft'), false)
    assert.equal(state.invoices.length, 1)
    assert.equal(messages[0], 'Deletion rejected')
  } finally { globalThis.fetch = originalFetch }
})
