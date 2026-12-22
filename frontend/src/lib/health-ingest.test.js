// The ingest builder (lib/health-ingest.js): the plugin's records become server samples with a
// key that survives a re-read, sleep counts only the asleep part of a session, and the queue
// merges by key instead of growing a duplicate for every sync.
import { describe, it, expect } from 'vitest'
import { buildIngestSamples, asleepMinutes, batchesOf, mergeIngestQueue, INGEST_SOURCE } from './health-ingest.js'

const at = (iso, h, m = 0) => new Date(`${iso}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`).getTime()

describe('buildIngestSamples', () => {
  it('turns step intervals into delta samples keyed by their record id', () => {
    const out = buildIngestSamples({
      steps: [{ start: at('2026-12-19', 8), end: at('2026-12-19', 8, 5), count: 321, id: 'rec-1', origin: 'com.google.android.apps.healthdata' }]
    })
    expect(out).toEqual([{
      metric: 'steps', start_at: new Date(at('2026-12-19', 8)).toISOString(),
      end_at: new Date(at('2026-12-19', 8, 5)).toISOString(), value: 321, unit: 'count',
      source: INGEST_SOURCE, value_kind: 'delta', origin: 'com.google.android.apps.healthdata',
      idempotency_key: 'hc-steps:rec-1'
    }])
  })

  it('keys heart-rate samples by record and time, and leaves implausible beats out', () => {
    const out = buildIngestSamples({
      heartRate: [
        { t: at('2026-12-19', 9), bpm: 88, id: 'hr-1', origin: 'com.garmin.android.apps.connectmobile' },
        { t: at('2026-12-19', 9, 1), bpm: 9, id: 'hr-1', origin: 'com.garmin.android.apps.connectmobile' },
        { t: at('2026-12-19', 9, 2), bpm: 400, id: 'hr-1', origin: 'com.garmin.android.apps.connectmobile' }
      ]
    })
    expect(out).toHaveLength(1)
    expect(out[0].metric).toBe('heart_rate')
    expect(out[0].value_kind).toBe('delta')
    expect(out[0].idempotency_key).toBe(`hc-heart-rate:hr-1:${at('2026-12-19', 9)}`)
  })

  it('counts sleep as asleep minutes: the span minus its awake stretches, night crossing midnight', () => {
    const session = {
      start: at('2026-12-16', 23), end: at('2026-12-17', 7), id: 'sleep-1', origin: 'com.example.watch',
      awake: [[at('2026-12-17', 3), at('2026-12-17', 3, 30)]]
    }
    expect(asleepMinutes(session)).toBe(450)
    const out = buildIngestSamples({ sleep: [session] })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      metric: 'sleep', value: 450, unit: 'min', value_kind: 'total', idempotency_key: 'hc-sleep:sleep-1'
    })
    // The payload keeps the true session span; the wake day is the server's to derive.
    expect(out[0].start_at).toBe(new Date(at('2026-12-16', 23)).toISOString())
    expect(out[0].end_at).toBe(new Date(at('2026-12-17', 7)).toISOString())
  })

  it('unpacks a session\u2019s stages into segments and stage totals (the 22.12. night)', () => {
    // 01:48–06:44 local: light 12, deep 83, light 7, awake 2, REM 73, light 119 → 294 asleep.
    const T = (h, m) => at('2026-12-22', h, m)
    const session = {
      start: T(1, 48), end: T(6, 44), id: 'sleep-22', origin: 'com.huawei.health',
      awake: [[T(3, 30), T(3, 32)]],
      stages: [
        [T(1, 48), T(2, 0), 1], [T(2, 0), T(3, 23), 3], [T(3, 23), T(3, 30), 1],
        [T(3, 30), T(3, 32), 0], [T(3, 32), T(4, 45), 2], [T(4, 45), T(6, 44), 1]
      ]
    }
    const out = buildIngestSamples({ sleep: [session] })
    const by = m => out.filter(s => s.metric === m)
    expect(by('sleep')).toHaveLength(1)
    expect(by('sleep')[0]).toMatchObject({ value: 294, idempotency_key: 'hc-sleep:sleep-22' })
    expect(by('sleep_segment').map(s => [s.value, s.value2])).toEqual([[1, 12], [3, 83], [1, 7], [0, 2], [2, 73], [1, 119]])
    expect(by('sleep_segment')[1]).toMatchObject({
      unit: 'stage', value_kind: 'delta', idempotency_key: `hc-sleep-segment:sleep-22:${T(2, 0)}-${T(3, 23)}-3`
    })
    expect(Object.fromEntries(by('sleep_deep').map(s => ['deep', s.value]))).toEqual({ deep: 83 })
    expect(by('sleep_light')[0].value).toBe(138)
    expect(by('sleep_rem')[0].value).toBe(73)
    expect(by('sleep_awake')[0].value).toBe(2)
    expect(by('sleep_deep')[0].idempotency_key).toBe('hc-sleep_deep:sleep-22')
  })

  it('turns SpO2, skin temperature and weight into samples, implausible ones left out', () => {
    const out = buildIngestSamples({
      oxygenSaturation: [
        { t: at('2026-12-19', 1), pct: 97, id: 'spo2-1', origin: 'com.example.watch' },
        { t: at('2026-12-19', 2), pct: 120, id: 'spo2-2', origin: 'com.example.watch' }
      ],
      skinTemperature: [
        { start: at('2026-12-19', 0), end: at('2026-12-19', 6), avgC: 33.456, id: 'skin-1', origin: 'com.example.watch' }
      ],
      weight: [
        { t: at('2026-12-19', 7), kg: 80.4, id: 'w-1', origin: 'com.example.scale' },
        { t: at('2026-12-19', 8), kg: 5, id: 'w-2', origin: 'com.example.scale' }
      ]
    })
    expect(out.map(s => s.metric)).toEqual(['spo2', 'skin_temp', 'weight'])
    expect(out[0]).toMatchObject({ value: 97, unit: '%', idempotency_key: `hc-spo2:spo2-1:${at('2026-12-19', 1)}` })
    expect(out[1]).toMatchObject({ value: 33.46, unit: 'C', idempotency_key: 'hc-skin-temp:skin-1' })
    expect(out[2]).toMatchObject({ value: 80.4, unit: 'kg', idempotency_key: 'hc-weight:w-1' })
  })

  it('steps from several origins: only the primary origin per day is emitted', () => {
    const rec = (origin, h, count, id) => ({ start: at('2026-12-20', h), end: at('2026-12-20', h, 30), count, id, origin })
    const out = buildIngestSamples({
      steps: [
        rec('com.huawei.health', 9, 2000, 'hw-1'),
        rec('com.google.android.apps.healthdata', 9, 1900, 'ph-1'),
        rec('com.huawei.health', 18, 2000, 'hw-2'),
        rec('nl.appyhapps.healthsync', 18, 1500, 'hs-1')
      ]
    })
    expect(out.map(x => x.idempotency_key)).toEqual(['hc-steps:hw-1', 'hc-steps:hw-2'])
    expect(out[0].origin).toBe('com.huawei.health')

    const noHuawei = buildIngestSamples({
      steps: [
        rec('nl.appyhapps.healthsync', 9, 1500, 'hs-1'),
        rec('com.android.healthconnect.phone.j574691b3f548301bb9d28', 9, 1400, 'ph-1')
      ]
    })
    expect(noHuawei.map(x => x.idempotency_key)).toEqual(['hc-steps:hs-1'], 'Health Sync beats the phone sensor')

    const phoneOnly = buildIngestSamples({
      steps: [rec('com.android.healthconnect.phone.j574691b3f548301bb9d28', 9, 1400, 'ph-1')]
    })
    expect(phoneOnly.map(x => x.idempotency_key)).toEqual(['hc-steps:ph-1'], 'phone sensor still counts when it is the only writer')
  })

  it('falls back to origin and times when a record has no id, and skips empty values', () => {
    const out = buildIngestSamples({
      steps: [
        { start: at('2026-12-19', 8), end: at('2026-12-19', 8), count: 10, origin: 'com.example.steps' },
        { start: at('2026-12-19', 9), end: at('2026-12-19', 10), count: 0, origin: 'com.example.steps' }
      ],
      sleep: [{ start: at('2026-12-19', 1), end: at('2026-12-19', 2), awake: [[at('2026-12-19', 1), at('2026-12-19', 2)]] }]
    })
    expect(out).toEqual([])
  })
})

describe('queue', () => {
  it('merges by idempotency key: a re-read replaces, never duplicates', () => {
    const a = { idempotency_key: 'hc-steps:1', value: 10 }
    const a2 = { idempotency_key: 'hc-steps:1', value: 12 }
    const b = { idempotency_key: 'hc-steps:2', value: 5 }
    expect(mergeIngestQueue([a], [a2, b])).toEqual([a2, b])
    expect(mergeIngestQueue(null, null)).toEqual([])
    expect(mergeIngestQueue([a, b, a2], [], 2)).toEqual([a2, b])
  })

  it('batches in order', () => {
    expect(batchesOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(batchesOf([], 2)).toEqual([])
  })
})
