/* The phone ingest (POST /health-hub/api/ingest): Health Connect readings the Android app
 * pushes itself, beside the file paths (Drive, local folder, upload) that stay untouched.
 *
 * A batch is a list of samples shaped
 *   { metric, start_at, end_at, value, unit, source: 'health_connect', value_kind, idempotency_key }
 * Only steps, heart rate, sleep (its stages as sleep_segment rows plus the sleep_deep/_light/
 * _rem/_awake totals), SpO2, skin temperature and weight are accepted, each in its
 * one unit. The idempotency key is
 * stored as the sample's external id, so a retry (the phone re-sends a buffered batch after a
 * crash, or taps Sync now twice) is a duplicate, never a second reading. Steps land as
 * intervals ('delta') or a day total ('total') and ride the existing per-source dedupe in
 * rebuildDay, so the same day from Drive and from the phone counts once. Sleep lands as the
 * session total in minutes and belongs to its wake day; within one source a nap adds to the
 * night, across sources the fullest wins (importer.js sleepDayValue).
 *
 * Invalid samples are rejected one by one with a reason; the valid rest of the batch lands.
 * The caller (routes.js) owns authentication and the rate limit.
 */
import { tx } from '../db.js'
import { dayIn, parseDate } from '../util/time.js'
import { insertIngestedSample, rebuildDays } from './importer.js'

export const INGEST_SOURCE = 'health_connect'
export const INGEST_MAX_BATCH = 1000

// The one unit and the value kinds each accepted metric may carry, plus its value range.
const SPECS = {
  steps: { unit: 'count', kinds: ['delta', 'total'], min: 0, max: 200000, integer: true },
  heart_rate: { unit: 'bpm', kinds: ['delta'], min: 20, max: 250 },
  sleep: { unit: 'min', kinds: ['total'], min: 1, max: 16 * 60, integer: true },
  // One stage of a session: value is the stage code (0 awake, 1 light, 2 REM, 3 deep),
  // value2 its minutes — the shape the file imports already store.
  sleep_segment: { unit: 'stage', kinds: ['delta'], min: 0, max: 3, integer: true },
  sleep_deep: { unit: 'min', kinds: ['total'], min: 1, max: 16 * 60, integer: true },
  sleep_light: { unit: 'min', kinds: ['total'], min: 1, max: 16 * 60, integer: true },
  sleep_rem: { unit: 'min', kinds: ['total'], min: 1, max: 16 * 60, integer: true },
  sleep_awake: { unit: 'min', kinds: ['total'], min: 1, max: 16 * 60, integer: true },
  // Step 4 metrics: SpO2 and skin temperature average over the day (importer AVG), weight
  // takes the day's latest reading. Body temperature has no column of its own and is not
  // ingested (it would corrupt skin_temp_c); stress/emotion are not Health Connect types.
  spo2: { unit: '%', kinds: ['delta'], min: 50, max: 100 },
  skin_temp: { unit: 'C', kinds: ['delta'], min: 25, max: 45 },
  weight: { unit: 'kg', kinds: ['delta'], min: 20, max: 400 }
}
const MAX_SPAN_MS = { steps: 48 * 3600e3, heart_rate: 24 * 3600e3, sleep: 36 * 3600e3, sleep_segment: 36 * 3600e3, sleep_deep: 36 * 3600e3, sleep_light: 36 * 3600e3, sleep_rem: 36 * 3600e3, sleep_awake: 36 * 3600e3, spo2: 24 * 3600e3, skin_temp: 24 * 3600e3, weight: 24 * 3600e3 }
const KEY_RE = /^[A-Za-z0-9_.:@/-]{1,200}$/

const num = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) ? Number(v) : NaN

/** One pushed sample, checked. Returns { sample } in the importer's shape, or { error }. */
export function validateIngestSample(raw, { tz = 'Europe/Berlin', now = Date.now() } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'sample must be an object' }
  const metric = String(raw.metric || '')
  const spec = SPECS[metric]
  if (!spec) return { error: `unknown metric ${JSON.stringify(metric)}: only ${Object.keys(SPECS).join(', ')} are accepted` }
  const source = raw.source == null || raw.source === '' ? INGEST_SOURCE : String(raw.source)
  if (source !== INGEST_SOURCE) return { error: `source must be "${INGEST_SOURCE}"` }
  const unit = raw.unit == null || raw.unit === '' ? spec.unit : String(raw.unit)
  if (unit !== spec.unit) return { error: `${metric} must be in ${spec.unit}, not ${JSON.stringify(unit)}` }
  const kind = raw.value_kind == null || raw.value_kind === '' ? spec.kinds[0] : String(raw.value_kind)
  if (!spec.kinds.includes(kind)) return { error: `${metric} value_kind must be one of ${spec.kinds.join(', ')}` }
  const key = String(raw.idempotency_key || '').trim()
  if (!KEY_RE.test(key)) return { error: 'idempotency_key is required (1-200 characters: letters, digits, _ . : @ / -)' }
  const startAt = parseDate(raw.start_at, tz)
  const endAt = raw.end_at == null || raw.end_at === '' ? startAt : parseDate(raw.end_at, tz)
  if (startAt == null || endAt == null) return { error: 'start_at and end_at must be timestamps' }
  if (endAt < startAt) return { error: 'end_at is before start_at' }
  if (endAt - startAt > MAX_SPAN_MS[metric]) return { error: `${metric} span is too long` }
  if (startAt > now + 24 * 3600e3) return { error: 'timestamp is too far in the future' }
  if (startAt < Date.UTC(2000, 0, 1)) return { error: 'timestamp is before 2000' }
  if (metric === 'sleep' && endAt === startAt) return { error: 'sleep needs an end_at after start_at' }
  const value = num(raw.value)
  if (!Number.isFinite(value) || value < spec.min || value > spec.max) {
    return { error: `${metric} value must be between ${spec.min} and ${spec.max} ${spec.unit}` }
  }
  const rounded = spec.integer ? Math.round(value) : value
  if (metric === 'sleep' || metric.startsWith('sleep_')) {
    const spanMin = (endAt - startAt) / 60000
    if (metric !== 'sleep_segment' && rounded > spanMin + 1) return { error: 'sleep minutes cannot exceed the time between start_at and end_at' }
  }
  // Segment minutes ride in value2 (the file imports' shape); without a usable one the
  // span itself is the stage's length.
  let value2 = null
  if (metric === 'sleep_segment') {
    const v2 = num(raw.value2)
    const spanMin = Math.round((endAt - startAt) / 60000)
    value2 = Number.isFinite(v2) && v2 > 0 && v2 <= 16 * 60 ? Math.round(v2) : spanMin
    if (!(value2 > 0)) return { error: 'sleep_segment needs positive minutes' }
  }
  // Steps and heart rate belong to the day they start on; a sleep session (and its stage
  // totals) belongs to the day it ends on (the wake day), like the file imports. Segments
  // themselves start on their own day; the day-samples route widens them to the night.
  const day = metric === 'sleep' || ['sleep_deep', 'sleep_light', 'sleep_rem', 'sleep_awake'].includes(metric)
    ? dayIn(endAt, tz) : dayIn(startAt, tz)
  return {
    sample: {
      metric, startAt, endAt, day, value: rounded, value2, unit, source,
      kind, externalId: key
    }
  }
}

/** A whole batch. Valid samples are upserted in one transaction, then their days rebuilt.
 * Returns { inserted, duplicates, rejected: [{ index, error }], days }. */
export function ingestSamples(uid, list, opts = {}) {
  const rejected = []
  const valid = []
  ;(Array.isArray(list) ? list : []).forEach((raw, index) => {
    const { sample, error } = validateIngestSample(raw, opts)
    if (error) rejected.push({ index, error })
    else valid.push(sample)
  })
  let inserted = 0, duplicates = 0
  const days = new Set()
  tx(() => {
    for (const s of valid) {
      if (insertIngestedSample(uid, s)) { inserted++; days.add(s.day) }
      else duplicates++
    }
  })
  rebuildDays(uid, [...days])
  return { inserted, duplicates, rejected, days: days.size }
}

/** Fixed-window limiter per key. Over the limit it says how many whole seconds to wait
 * (rounded up, at least 1), which the route sends as Retry-After and in the body. */
export function createRateLimiter({ limit = 60, windowMs = 60000 } = {}) {
  const hits = new Map()
  return {
    check(key, now = Date.now()) {
      const list = (hits.get(key) || []).filter(t => now - t < windowMs)
      if (list.length >= limit) {
        hits.set(key, list)
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000)) }
      }
      list.push(now)
      hits.set(key, list)
      if (hits.size > 10000) hits.clear()
      return { ok: true, retryAfterSec: 0 }
    }
  }
}

/** The route's limiter: 60 ingest requests a minute per account. A phone flushing a buffered
 * backlog in 500-sample batches needs a handful; a retry loop gets a clear 429 instead. */
export const ingestLimiter = createRateLimiter({ limit: 60, windowMs: 60000 })
