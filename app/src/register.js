import { validCode } from './domain.js'
import { newWork, workError } from './work.js'

export const REGISTER_STORE = 'shelfcheck.example.register.v1'

function validEntry(code, time) {
  return typeof code === 'string' && validCode(code) && Number.isFinite(time)
}

// Share the same field whitelist on read and write. Never persist book metadata.
function snapshot({ records, work }) {
  if (!Array.isArray(records) || typeof work?.worker !== 'string' ||
      typeof work.date !== 'string' || typeof work.hour !== 'string' || workError(work)) return null
  const seen = new Set()
  const entries = []
  for (const entry of records) {
    if (!entry || !validEntry(entry.code, entry.time) || seen.has(entry.code)) return null
    seen.add(entry.code)
    entries.push({ code: entry.code, time: entry.time })
  }
  const savedWork = { worker: work.worker, date: work.date, hour: work.hour }
  if (work.manualDate === true) savedWork.manualDate = true
  return { records: entries, work: savedWork }
}

// Only an explicit override should survive a change of local calendar day.
export function registrationForToday(state, now = Date.now()) {
  const { work } = state
  if (work.manualDate) return state
  const date = newWork('', now).date
  return work.date === date ? state : { ...state, work: { ...work, date } }
}

export function initialRegister(storage) {
  const empty = { records: [], work: newWork() }
  try {
    const raw = (storage ?? globalThis.localStorage).getItem(REGISTER_STORE)
    if (raw === null) return empty
    const saved = snapshot(JSON.parse(raw))
    if (saved) return registrationForToday(saved)
  } catch { /* Leave unreadable data intact. */ }
  return { ...empty, unavailable: true }
}

export function saveRegistration(state, storage) {
  if (state.unavailable) return false
  try {
    const saved = snapshot(state)
    if (!saved) return false
    const target = storage ?? globalThis.localStorage
    target.setItem(REGISTER_STORE, JSON.stringify(saved))
    return true
  } catch { return false }
}

export function addRegistration(state, code, time = Date.now()) {
  if (!validEntry(code, time) || state.records.some(record => record.code === code)) return state
  return { ...state, records: [{ code, time }, ...state.records] }
}

export function removeRegistration(state, code) {
  const records = state.records.filter(record => record.code !== code)
  return records.length === state.records.length ? state : { ...state, records }
}

export function nextRegistration(state, now = Date.now()) {
  return { ...state, records: [], work: newWork(state.work.worker, now) }
}
