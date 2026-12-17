/* The calendar feed's token and its plan snapshot.
 *
 * A calendar app (Google, Apple, Outlook) subscribes to a URL and sends no cookie, so the feed
 * cannot use the session the rest of the module uses. Each account can mint one random token
 * instead; it reads only the .ics that token belongs to. The snapshot is the small part of the
 * core document the writer needs, so the feed works while the app is closed and shows work hours
 * and calendar shifts exactly as the app did when it last saved.
 */
import { randomBytes } from 'node:crypto'
import { get, run, nowIso } from './db.js'

const PLAN_KEYS = ['routines', 'week', 'dayPlan', 'trainWindow', 'schedule', 'calendar']

/** Only the plan fields travel into the snapshot; nothing else of the profile is stored. */
export function planSnapshot(state) {
  const out = {}
  for (const key of PLAN_KEYS) if (state && state[key] !== undefined) out[key] = state[key]
  return out
}

const shape = row => row ? { token: row.token, state: JSON.parse(row.state || '{}'), updatedAt: row.updated_at } : null

export function saveFeed(uid, state) {
  const existing = get('SELECT token FROM calendar_feeds WHERE uid = ?', uid)
  const token = existing?.token || randomBytes(32).toString('base64url')
  const text = JSON.stringify(planSnapshot(state))
  if (existing) {
    run('UPDATE calendar_feeds SET state = ?, updated_at = ? WHERE uid = ?', text, nowIso(), uid)
  } else {
    run('INSERT INTO calendar_feeds (uid, token, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      uid, token, text, nowIso(), nowIso())
  }
  return get('SELECT * FROM calendar_feeds WHERE uid = ?', uid)
}

export function feedFor(uid) {
  return shape(get('SELECT * FROM calendar_feeds WHERE uid = ?', uid))
}

export function feedByToken(token) {
  const value = String(token || '')
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(value)) return null
  return shape(get('SELECT * FROM calendar_feeds WHERE token = ?', value))
}

export function deleteFeed(uid) {
  run('DELETE FROM calendar_feeds WHERE uid = ?', uid)
}

/** The account's feed token, minted on first use without touching an existing
 * calendar snapshot: the phone widgets read with the same token the calendar
 * feed uses (a widget app has no session cookie). */
export function feedTokenFor(uid) {
  const existing = get('SELECT token FROM calendar_feeds WHERE uid = ?', uid)
  if (existing?.token) return existing.token
  const token = randomBytes(32).toString('base64url')
  run('INSERT INTO calendar_feeds (uid, token, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    uid, token, '{}', nowIso(), nowIso())
  return token
}

/** Which account a widget/feed token belongs to, or null. */
export function feedUidByToken(token) {
  const value = String(token || '')
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(value)) return null
  return get('SELECT uid FROM calendar_feeds WHERE token = ?', value)?.uid || null
}
