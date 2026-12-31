import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { registrationDestination, sealRegistrationSheet } from '../scripts/registration-sheet.mjs'
import { registrationSheetUrl, registrationTargetUrl } from '../src/registerSheet.js'

// Entirely synthetic. No catalog, invitation file, network or build needed.
const id = 'FAKE_sheet-id_for_local_tests'
const gid = '1234'
const base = 'https://docs.google.com/spreadsheets/d/' + id + '/edit'
const secret = randomBytes(16).toString('base64url')

test('registration destination matches Android tab URLs and supports an omitted tab', () => {
  const registration = registrationDestination({
    SHELFCHECK_DEMO_REGISTER_SHEET_ID: ' ' + id + ' ', SHELFCHECK_DEMO_REGISTER_GID: ' ' + gid + ' ',
  })
  assert.deepEqual(registration, { id, gid })
  assert.equal(registrationTargetUrl(id, gid), base + '?gid=1234#gid=1234')
  assert.equal(registrationTargetUrl(id, '0'), base + '?gid=0#gid=0')
  assert.equal(registrationTargetUrl(id, '2147483647'), base + '?gid=2147483647#gid=2147483647')
  assert.equal(registrationTargetUrl(id, ''), base)
  assert.deepEqual(registrationDestination({ SHELFCHECK_DEMO_REGISTER_SHEET_ID: id }), { id, gid: '' })
  assert.equal(registrationDestination({}), null)
  assert.equal(sealRegistrationSheet(null, secret), '')
})

test('private build rejects invalid destinations without disclosing their values', () => {
  const invalid = [
    ['', gid], ['../fake', gid], ['https://example.invalid', gid], ['a'.repeat(129), gid],
    [id, '-1'], [id, '2147483648'], [id, '0'.repeat(11)], [id, '12#gid=3'], [id, '1e3'],
  ]
  for (const [sheet, tab] of invalid) {
    assert.equal(registrationTargetUrl(sheet, tab), '')
    assert.throws(() => registrationDestination({
      SHELFCHECK_DEMO_REGISTER_SHEET_ID: sheet, SHELFCHECK_DEMO_REGISTER_GID: tab,
    }), { message: 'Invalid SHELFCHECK_DEMO_REGISTER_SHEET_ID or SHELFCHECK_DEMO_REGISTER_GID' })
  }
  assert.equal(registrationTargetUrl(id, 1234), '')
  assert.equal(registrationTargetUrl(null, gid), '')
})

test('only a valid encrypted invitation destination enables the iPhone shortcut', async t => {
  const key = '__REGISTER_SHEET__'
  const previous = Object.getOwnPropertyDescriptor(globalThis, key)
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous)
    else delete globalThis[key]
  })
  delete globalThis[key]
  assert.equal(await registrationSheetUrl(secret), '')
  const sealed = sealRegistrationSheet({ id, gid }, secret)
  assert.notEqual(sealed, sealRegistrationSheet({ id, gid }, secret))
  assert(!sealed.includes(id) && !sealed.includes(secret))
  globalThis[key] = sealed
  assert.equal(await registrationSheetUrl(secret), base + '?gid=1234#gid=1234')
  assert.equal(await registrationSheetUrl(''), '')
  assert.equal(await registrationSheetUrl(randomBytes(16).toString('base64url')), '')
  const tampered = Buffer.from(sealed, 'base64')
  tampered[tampered.length - 1] ^= 1
  globalThis[key] = tampered.toString('base64')
  assert.equal(await registrationSheetUrl(secret), '')
  globalThis[key] = 'bad base64!'
  assert.equal(await registrationSheetUrl(secret), '')
  globalThis[key] = sealRegistrationSheet({ id, gid: '1&other=2' }, secret)
  assert.equal(await registrationSheetUrl(secret), '')
  globalThis[key] = sealRegistrationSheet({ id, gid: '' }, secret)
  assert.equal(await registrationSheetUrl(secret), base)
})
