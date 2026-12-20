import test from 'node:test'
import assert from 'node:assert/strict'
import { platformEmailSender } from '../server/services/platform-email-sender.js'

test('account templates use the configured sender name rather than the business fromName', () => {
  const config = { senderName: '  Kowope App  ', fromName: '{{business_name}}' }
  for (const templateKey of ['email_verification', 'password_reset']) {
    assert.deepEqual(platformEmailSender(templateKey, config, 'sender@example.test'), { name: 'Kowope App', address: 'sender@example.test' })
  }
})

test('missing or unresolved platform sender names use the address, not a hard-coded name', () => {
  for (const senderName of ['', '  ', '{{business_name}}', null]) {
    assert.deepEqual(platformEmailSender('email_verification', { senderName }, 'sender@example.test'), { name: 'sender@example.test', address: 'sender@example.test' })
  }
  assert.throws(() => platformEmailSender('invoice', { senderName: 'Kowope App' }, 'sender@example.test'), /Not a platform/)
})
