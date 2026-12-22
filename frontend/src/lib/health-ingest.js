// The phone ingest's own decisions (the Health Hub MVP, POST /health-hub/api/ingest): what the
// Android plugin's readIngest hands over becomes samples the server accepts, each with a stable
// idempotency key built from the Health Connect record it came from. The same record read again
// on the next sync builds the same key, so the server stores it once however often the phone
// re-sends it. The sending, buffering and retrying live in lib/health-sync.js; the server-side
// validation and dedupe in modules/health_hub/src/sync/ingest.js.
//
// The plugin's shape (HealthConnectPlugin.readIngest, HealthRead.java):
//   steps:     [{ start, end, count, id, origin }]        one interval of counted steps
//   heartRate: [{ t, bpm, id, origin }]                   one sample of its record
//   sleep:     [{ start, end, id, origin, awake: [[s, e]], stages: [[s, e, code]] }]
//              a session, its awake stretches and every stage (0 awake, 1 light, 2 REM, 3 deep)
//   oxygenSaturation: [{ t, pct, id, origin }]            SpO2 in percent
//   skinTemperature:  [{ start, end, avgC, id, origin }]  absolute skin temperature (baseline + mean delta)
//   weight:    [{ t, kg, id, origin }]                    a weigh-in
//
// Steps go as 'delta' intervals and sleep as the session's 'total' of asleep minutes (the span
// minus the awake stretches), so the server's per-source day rebuild counts the day once and a
// nap simply adds inside its own source. implausible values are left out here already; the
// server checks again.
import { unionOf, minus } from './vitals.js'
import { pickPrimaryOrigin } from './health-local.js'
import { isoOf } from './format.js'

export const INGEST_SOURCE = 'health_connect'
export const INGEST_BATCH = 500
export const INGEST_QUEUE_MAX = 20000

const STEPS_MAX = 200000
const HR_RANGE = [20, 250]
const SLEEP_MAX_MIN = 16 * 60
const SPO2_RANGE = [50, 100]
const SKIN_TEMP_RANGE = [25, 45]
const WEIGHT_RANGE = [20, 400]

const iso = ms => new Date(ms).toISOString()
const keyFor = (kind, rec, tail) =>
  `hc-${kind}:${rec?.id ? String(rec.id) : `${rec?.origin || 'unknown'}:${tail}`}`

/** Asleep minutes of one sleep session: its span as a union (overlapping sessions from two
 * trackers never add up inside one record either), minus the awake stretches. */
export function asleepMinutes(session) {
  const s = Number(session?.start), e = Number(session?.end)
  if (!(e > s)) return 0
  const awake = (Array.isArray(session?.awake) ? session.awake : [])
    .map(([a, b]) => [Number(a), Number(b)]).filter(([a, b]) => b > a)
  const spans = minus([[s, e]], unionOf(awake))
  return Math.round(spans.reduce((sum, [a, b]) => sum + (b - a), 0) / 60000)
}

/**
 * The plugin's readIngest answer as ingest samples. Records without a usable value are left
 * out; order is steps, heart rate, sleep, each in the plugin's order.
 */
export function buildIngestSamples(raw = {}) {
  const out = []
  // Steps first pass: several apps write them to Health Connect on this phone at
  // once (Huawei Health direct, Health Sync bridge, the phone sensor) — counting
  // every origin summed the day twice (12,104 for a real ~6,740). Per day only the
  // primary origin's stream is emitted (health-local pickPrimaryOrigin rules).
  const stepRecs = []
  for (const r of Array.isArray(raw?.steps) ? raw.steps : []) {
    const start = Number(r?.start), end = Number(r?.end), count = Math.round(Number(r?.count))
    if (!(end > start) || !(count > 0) || count > STEPS_MAX) continue
    stepRecs.push({ r, start, end, count, day: isoOf(new Date(start)), origin: String(r?.origin || '') })
  }
  const primaryByDay = new Map()
  {
    const totals = new Map()
    for (const s of stepRecs) {
      const k = `${s.day}|${s.origin}`
      totals.set(k, (totals.get(k) || 0) + s.count)
    }
    for (const day of new Set(stepRecs.map(s => s.day))) {
      const perOrigin = new Map()
      for (const [k, sum] of totals) {
        const [d, origin] = [k.slice(0, 10), k.slice(11)]
        if (d === day) perOrigin.set(origin, sum)
      }
      primaryByDay.set(day, pickPrimaryOrigin(perOrigin))
    }
  }
  for (const s of stepRecs) {
    if (s.origin !== primaryByDay.get(s.day)) continue
    out.push({
      metric: 'steps', start_at: iso(s.start), end_at: iso(s.end), value: s.count, unit: 'count',
      source: INGEST_SOURCE, value_kind: 'delta', origin: s.origin || undefined,
      idempotency_key: keyFor('steps', s.r, `${s.start}-${s.end}-${s.count}`)
    })
  }
  for (const r of Array.isArray(raw?.heartRate) ? raw.heartRate : []) {
    const t = Number(r?.t), bpm = Number(r?.bpm)
    if (!(t > 0) || !(bpm >= HR_RANGE[0] && bpm <= HR_RANGE[1])) continue
    out.push({
      metric: 'heart_rate', start_at: iso(t), end_at: iso(t), value: bpm, unit: 'bpm',
      source: INGEST_SOURCE, value_kind: 'delta',
      // One record holds many samples: the time belongs in the key, or they would collide.
      idempotency_key: r?.id ? `hc-heart-rate:${r.id}:${t}` : keyFor('heart-rate', r, `${t}-${bpm}`)
    })
  }
  for (const r of Array.isArray(raw?.sleep) ? raw.sleep : []) {
    const minutes = asleepMinutes(r)
    if (!(minutes > 0) || minutes > SLEEP_MAX_MIN) continue
    const base = r?.id ? `hc-sleep:${r.id}` : keyFor('sleep', r, `${r.start}-${r.end}`)
    out.push({
      metric: 'sleep', start_at: iso(Number(r.start)), end_at: iso(Number(r.end)), value: minutes, unit: 'min',
      source: INGEST_SOURCE, value_kind: 'total',
      idempotency_key: base
    })
    // The stages themselves: one sleep_segment per stage (code in value, minutes in value2 —
    // the shape the hypnogram and the server's wake-time derivation read) plus the session's
    // stage totals (sleep_deep/_light/_rem/_awake) the day rebuild materialises. Mirrors the
    // worker's HealthRead.ingestSamples, keys included, so both paths land the same samples.
    const totals = [0, 0, 0, 0]
    for (const st of Array.isArray(r?.stages) ? r.stages : []) {
      const [s0, e0, codeRaw] = Array.isArray(st) ? st : []
      const s = Number(s0), e = Number(e0), code = Math.round(Number(codeRaw))
      const mins = Math.round((e - s) / 60000)
      if (!(e > s) || !(mins > 0) || !(code >= 0 && code <= 3)) continue
      totals[code] += mins
      out.push({
        metric: 'sleep_segment', start_at: iso(s), end_at: iso(e), value: code, value2: mins, unit: 'stage',
        source: INGEST_SOURCE, value_kind: 'delta',
        idempotency_key: `${base.replace('hc-sleep:', 'hc-sleep-segment:')}:${s}-${e}-${code}`
      })
    }
    const names = ['sleep_awake', 'sleep_light', 'sleep_rem', 'sleep_deep']
    for (let code = 0; code < 4; code++) {
      if (!(totals[code] > 0)) continue
      out.push({
        metric: names[code], start_at: iso(Number(r.start)), end_at: iso(Number(r.end)), value: totals[code], unit: 'min',
        source: INGEST_SOURCE, value_kind: 'total',
        idempotency_key: base.replace('hc-sleep:', `hc-${names[code]}:`)
      })
    }
  }
  for (const r of Array.isArray(raw?.oxygenSaturation) ? raw.oxygenSaturation : []) {
    const t = Number(r?.t), pct = Number(r?.pct)
    if (!(t > 0) || !(pct >= SPO2_RANGE[0] && pct <= SPO2_RANGE[1])) continue
    out.push({
      metric: 'spo2', start_at: iso(t), end_at: iso(t), value: pct, unit: '%',
      source: INGEST_SOURCE, value_kind: 'delta',
      idempotency_key: r?.id ? `hc-spo2:${r.id}:${t}` : keyFor('spo2', r, `${t}-${pct}`)
    })
  }
  for (const r of Array.isArray(raw?.skinTemperature) ? raw.skinTemperature : []) {
    const start = Number(r?.start), end = Number(r?.end)
    const avgC = Math.round(Number(r?.avgC) * 100) / 100
    if (!(end > start) || !(avgC >= SKIN_TEMP_RANGE[0] && avgC <= SKIN_TEMP_RANGE[1])) continue
    out.push({
      metric: 'skin_temp', start_at: iso(start), end_at: iso(end), value: avgC, unit: 'C',
      source: INGEST_SOURCE, value_kind: 'delta',
      idempotency_key: keyFor('skin-temp', r, `${start}-${end}`)
    })
  }
  for (const r of Array.isArray(raw?.weight) ? raw.weight : []) {
    const t = Number(r?.t), kg = Number(r?.kg)
    if (!(t > 0) || !(kg >= WEIGHT_RANGE[0] && kg <= WEIGHT_RANGE[1])) continue
    out.push({
      metric: 'weight', start_at: iso(t), end_at: iso(t), value: kg, unit: 'kg',
      source: INGEST_SOURCE, value_kind: 'delta',
      idempotency_key: keyFor('weight', r, `${t}-${kg}`)
    })
  }
  return out
}

/** `list` in slices of `size`, in order. */
export function batchesOf(list, size = INGEST_BATCH) {
  const out = []
  const step = Math.max(1, Math.floor(size) || INGEST_BATCH)
  for (let i = 0; i < list.length; i += step) out.push(list.slice(i, i + step))
  return out
}

/**
 * The buffered backlog with `incoming` merged in, keyed by idempotency_key (a re-read record
 * replaces its buffered copy, never duplicates it). Capped at `cap`: the oldest go first, a
 * backlog that large means the server has been unreachable for a very long time.
 */
export function mergeIngestQueue(queued, incoming, cap = INGEST_QUEUE_MAX) {
  const byKey = new Map()
  for (const s of [...(queued || []), ...(incoming || [])]) {
    const key = s?.idempotency_key
    if (typeof key === 'string' && key) byKey.set(key, s)
  }
  const merged = [...byKey.values()]
  return merged.length > cap ? merged.slice(-cap) : merged
}
