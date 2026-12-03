import test from 'node:test'
import assert from 'node:assert/strict'
import { matchesPlatformUserStatus, platformUserStatus } from '../src/modules/platformUserStatus.js'

test('status and filters distinguish verification and suspension', () => {
  const users = [
    { email_verified_at: 'verified', suspended_at: null },
    { email_verified_at: null, suspended_at: null },
    { email_verified_at: 'verified', suspended_at: 'suspended' },
    { email_verified_at: null, suspended_at: 'suspended' },
  ]
  assert.deepEqual(users.map(platformUserStatus), ['Active', 'Unverified', 'Suspended', 'Suspended · Unverified'])
  assert.deepEqual(users.filter(user => matchesPlatformUserStatus(user, 'active')), [users[0]])
  assert.deepEqual(users.filter(user => matchesPlatformUserStatus(user, 'unverified')), [users[1], users[3]])
  assert.deepEqual(users.filter(user => matchesPlatformUserStatus(user, 'suspended')), [users[2], users[3]])
  assert.equal(users.filter(user => matchesPlatformUserStatus(user, '')).length, 4)
})
