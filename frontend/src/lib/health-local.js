// The phone's own Health Connect samples (local-first, Step P2a): every sample the JS
// read or the background worker produced, kept in the phone health file by idempotency
// key, so the Health tab can show today's real numbers with no server at all. This is
// the display store only — pushing to the server stays with the ingest queue/worker,
// which re-read the same records and dedupe server-side by the same keys.
//
// Day rules mirror the server's materialisation in miniature: steps sum their deltas
// (a day total wins when it is in the intervals' magnitude), sleep belongs to its
// wake day, heart rate/SpO2/skin temperature average, weight takes the latest reading.
import { isoOf } from './format.js'

export const LOCAL_SAMPLES_DAYS = 45
export const LOCAL_SAMPLES_MAX = 20000

const DAY_MS = 86400000
const num = v => (Number.isFinite(Number(v)) ? Number(v) : null)
const startMs = s => Date.parse(s?.start_at || '')

/** Samples merged into the store (object keyed by idempotency_key); first write wins. */
export function mergeLocalSamples(existing, incoming) {
  const out = {}
  for (const [k, v] of Object.entries(existing || {})) {
    if (v && typeof v === 'object' && typeof v.idempotency_key === 'string') out[v.idempotency_key] = v
    else if (v && typeof v === 'object') out[k] = v
  }
  for (const s of Array.isArray(incoming) ? incoming : []) {
    const key = s?.idempotency_key
    if (typeof key === 'string' && key && !out[key]) out[key] = s
  }
  return out
}

/** Drop samples older than `days` (by start), then the oldest beyond `cap`. */
export function pruneLocalSamples(store, { now = Date.now(), days = LOCAL_SAMPLES_DAYS, cap = LOCAL_SAMPLES_MAX } = {}) {
  const cutoff = now - days * DAY_MS
  const kept = Object.values(store || {}).filter(s => {
    const t = startMs(s)
    return Number.isFinite(t) && t >= cutoff
  })
  kept.sort((a, b) => startMs(a) - startMs(b))
  const trimmed = kept.length > cap ? kept.slice(-cap) : kept
  const out = {}
  for (const s of trimmed) out[s.idempotency_key] = s
  return out
}

const avg1 = xs => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 10) / 10 : null

/** Data-origin priority for steps, best writer first: Huawei Health direct, then
 * the Health Sync bridge (on this phone the watch's steps land via Health Sync,
 * because Huawei does not write under com.huawei.health), then other apps, and
 * the phone's built-in sensor last — it is the least accurate counter of the day
 * (5,381 phone steps vs the watch's 6,768 on 2026-12-21). */
export function originRank(origin) {
  const s = String(origin || '')
  if (/huawei/i.test(s)) return 0
  if (/healthsync|appyhapps/i.test(s)) return 1
  if (/healthconnect\.phone/i.test(s)) return 3
  return 2
}

/** Short display name for an origin (the diagnosis line has no room for packages). */
export function originShortLabel(origin) {
  const s = String(origin || '')
  if (!s) return 'unbekannt'
  if (/huawei/i.test(s)) return 'Huawei Health'
  if (/healthsync|appyhapps/i.test(s)) return 'Health Sync'
  if (/healthconnect\.phone/i.test(s)) return 'Handy-Sensor'
  const parts = s.split('.').filter(Boolean)
  return parts.length > 2 ? parts.slice(-2).join('.') : s
}

/** The primary origin for one day's steps from per-origin totals ([origin, sum]
 * pairs): lowest rank wins, then the larger total, then the name (deterministic). */
export function pickPrimaryOrigin(totals) {
  const entries = (totals instanceof Map ? [...totals.entries()] : Object.entries(totals || {}))
    .map(([origin, sum]) => ({ origin: String(origin || ''), sum: Number(sum) || 0 }))
    .filter(e => e.sum > 0)
  if (!entries.length) return null
  entries.sort((a, b) => originRank(a.origin) - originRank(b.origin) || b.sum - a.sum || a.origin.localeCompare(b.origin))
  return entries[0].origin
}

/** Sleep-duration score (0–100) against a 7–9 h target: full marks at 8 h, 75 at 6 h, then
 * proportional below — 294 min (just under 5 h) reads 61, never a near-perfect score.
 * Mirrors the sleep component in modules/health_hub/src/health/recovery.js. */
export function sleepDurationScore(minutes) {
  const m = num(minutes)
  if (m == null || m <= 0) return null
  if (m >= 480) return 100
  if (m >= 360) return Math.round(75 + (m - 360) / 120 * 25)
  return Math.round(m / 360 * 75)
}

/**
 * The overview shape the Health tab renders, computed from local samples alone:
 * { daily: [{day, steps, sleep_min, wakeTime, hr_avg, spo2_avg, skin_temp_c, weight_kg}], localLatestAt }.
 * Only days with samples appear. `localLatestAt` is the newest sample start overall.
 */
/** Stage totals of one wake day from the store's sleep_segment samples (code in value,
 * minutes in value2 or the span): the segments inside a session that ends on `day`, or —
 * without the parent session in the store — the segments ending on `day`. */
function stageTotalsForDay(samples, day) {
  const sessions = samples.filter(s => s.metric === 'sleep')
  const segs = samples.filter(s => s.metric === 'sleep_segment')
  const totals = [0, 0, 0, 0]
  for (const seg of segs) {
    const sMs = startMs(seg), eMs = Date.parse(seg.end_at || '') || sMs
    const parent = sessions.find(s => {
      const ss = startMs(s), ee = Date.parse(s.end_at || '')
      return Number.isFinite(ee) && sMs >= ss && eMs <= ee
    })
    const segDay = parent ? isoOf(new Date(Date.parse(parent.end_at))) : isoOf(new Date(eMs))
    if (segDay !== day) continue
    const code = Math.round(num(seg.value) || 0)
    if (!(code >= 0 && code <= 3)) continue
    totals[code] += num(seg.value2) ?? Math.round((eMs - sMs) / 60000)
  }
  return totals
}

export function buildLocalOverview(store, { from, to } = {}) {
  const samples = Object.values(store || {}).filter(s => s && typeof s === 'object' && Number.isFinite(startMs(s)))
  const latest = samples.reduce((m, s) => Math.max(m, startMs(s)), 0) || null
  const byDay = new Map()
  const bucket = day => {
    if (!byDay.has(day)) {
      byDay.set(day, { day, stepsByOrigin: new Map(), sleep: 0, wakeEnd: 0, deep: 0, light: 0, rem: 0, awake: 0, water: 0, hr: [], spo2: [], skin: [], stress: [], weights: [] })
    }
    return byDay.get(day)
  }
  const stepsGroup = (b, origin) => {
    const key = String(origin || '')
    if (!b.stepsByOrigin.has(key)) b.stepsByOrigin.set(key, { delta: 0, totals: [] })
    return b.stepsByOrigin.get(key)
  }
  for (const s of samples) {
    const at = new Date(startMs(s))
    if (s.metric === 'sleep') {
      const end = Date.parse(s.end_at || '')
      if (!Number.isFinite(end)) continue
      const b = bucket(isoOf(new Date(end)))
      b.sleep += num(s.value) || 0
      b.wakeEnd = Math.max(b.wakeEnd, end)
      continue
    }
    if (s.metric === 'sleep_deep' || s.metric === 'sleep_light' || s.metric === 'sleep_rem' || s.metric === 'sleep_awake') {
      // Stage totals of a session belong to its wake day, like the session itself.
      const end = Date.parse(s.end_at || '')
      if (!Number.isFinite(end)) continue
      const b = bucket(isoOf(new Date(end)))
      const v = num(s.value) || 0
      if (s.metric === 'sleep_deep') b.deep += v
      else if (s.metric === 'sleep_light') b.light += v
      else if (s.metric === 'sleep_rem') b.rem += v
      else b.awake += v
      continue
    }
    if (s.metric === 'skin_temp') {
      // A skin-temperature record spans the night: it belongs to its wake day.
      const endT = Date.parse(s.end_at || '')
      const atMs = Number.isFinite(endT) && endT > startMs(s) ? endT : startMs(s)
      const b = bucket(isoOf(new Date(atMs)))
      const v = num(s.value)
      if (v != null) b.skin.push(v)
      continue
    }
    const b = bucket(isoOf(at))
    const v = num(s.value)
    if (v == null) continue
    if (s.metric === 'steps') {
      const g = stepsGroup(b, s.origin)
      if (s.value_kind === 'total') g.totals.push(v)
      else g.delta += v
    } else if (s.metric === 'water') b.water += v
    else if (s.metric === 'heart_rate') b.hr.push(v)
    else if (s.metric === 'spo2') b.spo2.push(v)
    else if (s.metric === 'stress') b.stress.push(v)
    else if (s.metric === 'weight') b.weights.push([startMs(s), v])
  }
  const daily = [...byDay.values()]
    .filter(b => (!from || b.day >= from) && (!to || b.day <= to))
    .sort((a, b) => a.day.localeCompare(b.day))
    .map(b => {
      // Several apps write steps to Health Connect on this phone (watch, Health Sync,
      // the phone sensor): one day is one body's steps counted once — the primary
      // origin's stream only, never the sum across origins (12,104 vs the real 6,740).
      const totalsByOrigin = new Map()
      for (const [origin, g] of b.stepsByOrigin) totalsByOrigin.set(origin, g.delta + (g.totals.length ? Math.max(...g.totals) : 0))
      const primary = pickPrimaryOrigin(totalsByOrigin)
      const g = primary != null ? b.stepsByOrigin.get(primary) : null
      const maxTotal = g?.totals.length ? Math.max(...g.totals) : null
      const steps = g ? (maxTotal != null && (!g.delta || maxTotal >= g.delta * 0.5) ? Math.round(maxTotal) : Math.round(g.delta)) : 0
      const latestWeight = b.weights.length ? b.weights.sort((x, y) => x[0] - y[0]).at(-1)[1] : null
      // Stage totals from the session aggregate samples, falling back to summing the
      // segment samples themselves (a store that only kept the segments still totals).
      const segTotals = (b.deep || b.light || b.rem || b.awake) ? null : stageTotalsForDay(samples, b.day)
      const stage = code => Math.round((code === 3 ? b.deep : code === 2 ? b.rem : code === 1 ? b.light : b.awake) || segTotals?.[code] || 0) || null
      return {
        day: b.day,
        steps: steps || null,
        stepsOrigin: primary || null,
        sleep_min: b.sleep ? Math.round(b.sleep) : null,
        sleep_deep: stage(3),
        sleep_light: stage(1),
        sleep_rem: stage(2),
        sleep_awake: stage(0),
        water_ml: b.water ? Math.round(b.water) : null,
        wakeTime: b.wakeEnd ? new Date(b.wakeEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null,
        hr_avg: avg1(b.hr),
        spo2_avg: avg1(b.spo2),
        skin_temp_c: avg1(b.skin),
        stress_avg: avg1(b.stress),
        weight_kg: latestWeight
      }
    })
  return { daily, localLatestAt: latest, local: true }
}

/** Cache rows under local rows, per day: a local non-null field wins (it was read
 * from Health Connect just now), a null local field never erases a cached value. */
export function mergeDailyRows(cachedRows = [], localRows = []) {
  const byDay = new Map()
  for (const r of cachedRows || []) if (r?.day) byDay.set(r.day, { ...r })
  for (const r of localRows || []) {
    if (!r?.day) continue
    const merged = { ...(byDay.get(r.day) || { day: r.day }) }
    for (const [k, v] of Object.entries(r)) if (v != null) merged[k] = v
    byDay.set(r.day, merged)
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day))
}

/** Server points under local points, keyed by timestamp: the phone's own reading
 * of the same moment wins over the server's copy. */
export function mergeMetricPoints(serverPoints = [], localPoints = []) {
  const byAt = new Map()
  for (const p of serverPoints || []) if (p?.at) byAt.set(p.at, p)
  for (const p of localPoints || []) if (p?.at) byAt.set(p.at, p)
  return [...byAt.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)))
}

/** The store with one day's steps swapped for the fresh filtered set: a re-read
 * of today (primary origin only) replaces whatever mixed-origin samples an older
 * build left behind, instead of merging into the double count (12,104 stays). */
export function replaceLocalStepsForDay(store, day, freshSteps = []) {
  const out = {}
  for (const [k, v] of Object.entries(store || {})) {
    const t = Date.parse(v?.start_at || '')
    if (v?.metric === 'steps' && Number.isFinite(t) && isoOf(new Date(t)) === day) continue
    out[k] = v
  }
  for (const s of Array.isArray(freshSteps) ? freshSteps : []) {
    if (s?.idempotency_key) out[s.idempotency_key] = s
  }
  return out
}

/** Intraday points of one day from the local store, server day-samples shape
 * ({at, endAt, value, value2, value3, unit}). Sleep sessions count on their wake
 * day (and as one segment on their start day for the segment strip). */
export function localDaySamples(store, day, metric) {
  const samples = Object.values(store || {}).filter(s => s && typeof s === 'object' && Number.isFinite(startMs(s)))
  if (metric === 'sleep') {
    return samples
      .filter(s => s.metric === 'sleep' && isoOf(new Date(Date.parse(s.end_at || ''))) === day)
      .sort((a, b) => startMs(a) - startMs(b))
      .map(s => ({
        at: s.start_at, endAt: s.end_at || s.start_at,
        value: num(s.value),
        value2: Math.round(num(s.value) || 0), value3: null, unit: 'min'
      }))
  }
  if (metric === 'sleep_segment') {
    // Real stages when the store has them (segments inside a session ending on `day`);
    // a store written before stages existed falls back to the session as one light block.
    const segs = samples
      .filter(s => s.metric === 'sleep_segment')
      .filter(seg => {
        const sMs = startMs(seg), eMs = Date.parse(seg.end_at || '') || sMs
        const parent = samples.find(s => s.metric === 'sleep' && isoOf(new Date(Date.parse(s.end_at || ''))) === day
          && sMs >= startMs(s) && eMs <= Date.parse(s.end_at || ''))
        if (parent) return true
        return isoOf(new Date(eMs)) === day
      })
      .sort((a, b) => startMs(a) - startMs(b))
      .map(s => {
        const mins = num(s.value2) ?? Math.round(((Date.parse(s.end_at || '') || startMs(s)) - startMs(s)) / 60000)
        return {
          at: s.start_at, endAt: s.end_at || s.start_at,
          value: num(s.value), value2: Math.round(mins) || 0, value3: null, unit: 'stage'
        }
      })
    if (segs.length) return segs
    return samples
      .filter(s => s.metric === 'sleep' && isoOf(new Date(Date.parse(s.end_at || ''))) === day)
      .sort((a, b) => startMs(a) - startMs(b))
      .map(s => ({
        at: s.start_at, endAt: s.end_at || s.start_at,
        value: 1, value2: Math.round(num(s.value) || 0), value3: null, unit: 'stage'
      }))
  }
  if (metric === 'skin_temp') {
    return samples
      .filter(s => s.metric === metric && isoOf(new Date(Date.parse(s.end_at || '') || startMs(s))) === day)
      .sort((a, b) => startMs(a) - startMs(b))
      .map(s => ({ at: s.start_at, endAt: s.end_at || s.start_at, value: num(s.value), value2: null, value3: null, unit: s.unit || null }))
  }
  return samples
    .filter(s => s.metric === metric && isoOf(new Date(startMs(s))) === day)
    .sort((a, b) => startMs(a) - startMs(b))
    .map(s => ({ at: s.start_at, endAt: s.end_at || s.start_at, value: num(s.value), value2: null, value3: null, unit: s.unit || null }))
}

/** Series points ({day, at, value}) of one metric in a range, local device days. */
export function localMetricPoints(store, metric, { from, to } = {}) {
  return Object.values(store || {})
    .filter(s => s && s.metric === metric && Number.isFinite(startMs(s)))
    .map(s => ({
      day: (metric === 'sleep' || metric === 'skin_temp') ? isoOf(new Date(Date.parse(s.end_at || '') || startMs(s))) : isoOf(new Date(startMs(s))),
      at: s.start_at, value: num(s.value)
    }))
    .filter(p => (!from || p.day >= from) && (!to || p.day <= to) && p.value != null)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
}
