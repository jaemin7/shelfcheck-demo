import { createCipheriv, randomBytes } from 'node:crypto'
import { registrationTargetUrl } from '../src/registerSheet.js'

export function registrationDestination(env) {
  const id = (env.SHELFCHECK_DEMO_REGISTER_SHEET_ID || '').trim()
  const gid = (env.SHELFCHECK_DEMO_REGISTER_GID || '').trim()
  if (!id && !gid) return null
  if (!registrationTargetUrl(id, gid)) {
    throw Error('Invalid SHELFCHECK_DEMO_REGISTER_SHEET_ID or SHELFCHECK_DEMO_REGISTER_GID')
  }
  return { id, gid }
}

// Use the invitation key with an independent nonce, as for the catalog.
export function sealRegistrationSheet(destination, secret) {
  if (!destination) return ''
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-128-gcm', Buffer.from(secret, 'base64url'), nonce)
  return Buffer.concat([
    nonce, cipher.update(JSON.stringify(destination)), cipher.final(), cipher.getAuthTag(),
  ]).toString('base64')
}
