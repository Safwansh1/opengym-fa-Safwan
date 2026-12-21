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

/**
 * The overview shape the Health tab renders, computed from local samples alone:
 * { daily: [{day, steps, sleep_min, wakeTime, hr_avg, spo2_avg, skin_temp_c, weight_kg}], localLatestAt }.
 * Only days with samples appear. `localLatestAt` is the newest sample start overall.
 */
export function buildLocalOverview(store, { from, to } = {}) {
  const samples = Object.values(store || {}).filter(s => s && typeof s === 'object' && Number.isFinite(startMs(s)))
  const latest = samples.reduce((m, s) => Math.max(m, startMs(s)), 0) || null
  const byDay = new Map()
  const bucket = day => {
    if (!byDay.has(day)) byDay.set(day, { day, stepsDelta: 0, stepsTotals: [], sleep: 0, wakeEnd: 0, hr: [], spo2: [], skin: [], weights: [] })
    return byDay.get(day)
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
    const b = bucket(isoOf(at))
    const v = num(s.value)
    if (v == null) continue
    if (s.metric === 'steps') {
      if (s.value_kind === 'total') b.stepsTotals.push(v)
      else b.stepsDelta += v
    } else if (s.metric === 'heart_rate') b.hr.push(v)
    else if (s.metric === 'spo2') b.spo2.push(v)
    else if (s.metric === 'skin_temp') b.skin.push(v)
    else if (s.metric === 'weight') b.weights.push([startMs(s), v])
  }
  const daily = [...byDay.values()]
    .filter(b => (!from || b.day >= from) && (!to || b.day <= to))
    .sort((a, b) => a.day.localeCompare(b.day))
    .map(b => {
      const maxTotal = b.stepsTotals.length ? Math.max(...b.stepsTotals) : null
      const steps = maxTotal != null && (!b.stepsDelta || maxTotal >= b.stepsDelta * 0.5) ? Math.round(maxTotal) : Math.round(b.stepsDelta)
      const latestWeight = b.weights.length ? b.weights.sort((x, y) => x[0] - y[0]).at(-1)[1] : null
      return {
        day: b.day,
        steps: steps || null,
        sleep_min: b.sleep ? Math.round(b.sleep) : null,
        wakeTime: b.wakeEnd ? new Date(b.wakeEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null,
        hr_avg: avg1(b.hr),
        spo2_avg: avg1(b.spo2),
        skin_temp_c: avg1(b.skin),
        weight_kg: latestWeight
      }
    })
  return { daily, localLatestAt: latest, local: true }
}
