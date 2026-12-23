// The local Health Connect store's day aggregation (lib/health-local.js): samples from the
// JS read and the background worker merge by idempotency key, and the day rows are the
// same shapes the overview carries (steps sum, sleep on its wake day, HR/SpO2/skin means,
// latest weight).
import { describe, it, expect } from 'vitest'
import { mergeLocalSamples, pruneLocalSamples, buildLocalOverview, localDaySamples, localMetricPoints, mergeDailyRows, mergeMetricPoints, replaceLocalStepsForDay, originShortLabel, sleepDurationScore } from './health-local.js'

const s = (metric, at, value, key, extra = {}) => ({
  metric, start_at: at, end_at: extra.end_at || at, value,
  unit: extra.unit || '', value_kind: extra.value_kind || 'delta', idempotency_key: key,
  source: 'health_connect',
  ...(extra.origin ? { origin: extra.origin } : {})
})
const at = (day, h, m = 0) => `${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`

describe('mergeLocalSamples', () => {
  it('dedupes by idempotency key, first write wins', () => {
    const a = s('steps', at('2026-12-20', 10), 100, 'hc-steps:1')
    const b = s('steps', at('2026-12-20', 10), 999, 'hc-steps:1')
    let m = mergeLocalSamples({}, [a])
    m = mergeLocalSamples(m, [b, s('steps', at('2026-12-20', 11), 50, 'hc-steps:2')])
    expect(Object.keys(m)).toHaveLength(2)
    expect(m['hc-steps:1'].value).toBe(100)
  })

  it('prunes by age and by cap, oldest first', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    const m = {
      old: s('steps', at('2026-10-01', 10), 1, 'old'),
      fresh: s('steps', at('2026-12-20', 10), 1, 'fresh'),
      mid: s('steps', at('2026-12-01', 10), 1, 'mid')
    }
    const pruned = pruneLocalSamples(m, { now, days: 45 })
    expect(Object.keys(pruned).sort()).toEqual(['fresh', 'mid'])
    const capped = pruneLocalSamples(m, { now, days: 9999, cap: 2 })
    expect(Object.keys(capped).sort()).toEqual(['fresh', 'mid'])
  })
})

describe('buildLocalOverview', () => {
  const samples = {
    a: s('steps', at('2026-12-20', 9), 1000, 'a'),
    b: s('steps', at('2026-12-20', 10), 500, 'b'),
    c: s('heart_rate', at('2026-12-20', 9, 30), 70, 'c', { unit: 'bpm' }),
    d: s('heart_rate', at('2026-12-20', 10, 30), 80, 'd', { unit: 'bpm' }),
    e: s('spo2', at('2026-12-20', 9), 97, 'e', { unit: '%' }),
    f: s('spo2', at('2026-12-20', 10), 99, 'f', { unit: '%' }),
    g: s('skin_temp', at('2026-12-20', 1), 33, 'g', { unit: 'C', end_at: at('2026-12-20', 5) }),
    h: s('skin_temp', at('2026-12-20', 5), 35, 'h', { unit: 'C', end_at: at('2026-12-20', 9) }),
    i: s('weight', at('2026-12-20', 7), 80.5, 'i', { unit: 'kg' }),
    j: s('weight', at('2026-12-20', 20), 81.0, 'j', { unit: 'kg' }),
    // Sleep started 19.12. 23:00 local evening (22:00Z) and ended 20.12. 06:00 (05:00Z):
    // the wake day is the 20th wherever the device sits in Europe.
    k: s('sleep', at('2026-12-19', 22), 420, 'k', { unit: 'min', end_at: at('2026-12-20', 5), value_kind: 'total' })
  }

  it('aggregates one day in overview shape', () => {
    const ov = buildLocalOverview(samples, { from: '2026-12-20', to: '2026-12-20' })
    expect(ov.daily).toHaveLength(1)
    const row = ov.daily[0]
    expect(row.day).toBe('2026-12-20')
    expect(row.steps).toBe(1500)
    expect(row.hr_avg).toBe(75)
    expect(row.spo2_avg).toBe(98)
    expect(row.skin_temp_c).toBe(34)
    expect(row.weight_kg).toBe(81)
    expect(row.sleep_min).toBe(420)
    expect(row.wakeTime).toBeTruthy()
  })

  it('a day total beats its intervals, other days stay empty/absent', () => {
    const withTotal = {
      ...samples,
      t: s('steps', at('2026-12-20', 0), 9000, 't', { unit: 'count', value_kind: 'total' })
    }
    // Samples are stored with their unit from the builder ('count' for steps); the total
    // row above carries no unit in this fixture shorthand, the builder shape always does.
    const ov = buildLocalOverview(withTotal, { from: '2026-12-20', to: '2026-12-21' })
    expect(ov.daily.map(r => r.day)).toEqual(['2026-12-20'])
    expect(ov.daily[0].steps).toBe(9000)
  })

  it('day samples and metric points come from the local store', () => {
    const daySamples = localDaySamples(samples, '2026-12-20', 'heart_rate')
    expect(daySamples.map(p => p.value)).toEqual([70, 80])
    expect(daySamples[0]).toMatchObject({ at: at('2026-12-20', 9, 30) })
    const segs = localDaySamples(samples, '2026-12-20', 'sleep')
    expect(segs).toHaveLength(1)
    expect(segs[0].value).toBe(420)
    const hrPoints = localMetricPoints(samples, 'heart_rate', { from: '2026-12-20', to: '2026-12-20' })
    expect(hrPoints.map(p => p.value)).toEqual([70, 80])
    expect(localMetricPoints(samples, 'spo2', { from: '2026-12-21', to: '2026-12-21' })).toEqual([])
  })

  it('skin temperature samples belong to their wake day in day samples and metric points', () => {
    const store = {
      sk: s('skin_temp', at('2026-12-19', 22), 33.2, 'sk', { unit: 'C', end_at: at('2026-12-20', 5) })
    }
    expect(localDaySamples(store, '2026-12-20', 'skin_temp').map(p => p.value)).toEqual([33.2])
    expect(localDaySamples(store, '2026-12-19', 'skin_temp')).toEqual([])
    expect(localMetricPoints(store, 'skin_temp', { from: '2026-12-19', to: '2026-12-19' })).toEqual([])
    expect(localMetricPoints(store, 'skin_temp', { from: '2026-12-20', to: '2026-12-20' }).map(p => p.day)).toEqual(['2026-12-20'])
  })

  it('stress samples average into the day row (stress_avg)', () => {
    const store = {
      s1: s('stress', at('2026-12-20', 9), 40, 's1'),
      s2: s('stress', at('2026-12-20', 15), 50, 's2')
    }
    const ov = buildLocalOverview(store, { from: '2026-12-20', to: '2026-12-20' })
    expect(ov.daily[0].stress_avg).toBe(45)
  })

  it('sleep stages total on the wake day and come back as hypnogram segments (22.12. night)', () => {
    const seg = (h1, m1, h2, m2, code, mins, key) => ({
      ...s('sleep_segment', at('2026-12-22', h1, m1), code, key, { unit: 'stage', end_at: at('2026-12-22', h2, m2) }),
      value2: mins
    })
    const store = {
      slp: s('sleep', at('2026-12-22', 0, 48), 294, 'hc-sleep:night22', { unit: 'min', end_at: at('2026-12-22', 5, 44), value_kind: 'total' }),
      g1: seg(0, 48, 1, 0, 1, 12, 'g1'), g2: seg(1, 0, 2, 23, 3, 83, 'g2'), g3: seg(2, 23, 2, 30, 1, 7, 'g3'),
      g4: seg(2, 30, 2, 32, 0, 2, 'g4'), g5: seg(2, 32, 3, 45, 2, 73, 'g5'), g6: seg(3, 45, 5, 44, 1, 119, 'g6'),
      d: s('sleep_deep', at('2026-12-22', 0, 48), 83, 'hc-sleep_deep:night22', { unit: 'min', end_at: at('2026-12-22', 5, 44), value_kind: 'total' }),
      l: s('sleep_light', at('2026-12-22', 0, 48), 138, 'hc-sleep_light:night22', { unit: 'min', end_at: at('2026-12-22', 5, 44), value_kind: 'total' }),
      r: s('sleep_rem', at('2026-12-22', 0, 48), 73, 'hc-sleep_rem:night22', { unit: 'min', end_at: at('2026-12-22', 5, 44), value_kind: 'total' }),
      a: s('sleep_awake', at('2026-12-22', 0, 48), 2, 'hc-sleep_awake:night22', { unit: 'min', end_at: at('2026-12-22', 5, 44), value_kind: 'total' })
    }
    const row = buildLocalOverview(store, { from: '2026-12-22', to: '2026-12-22' }).daily[0]
    expect(row.sleep_min).toBe(294)
    expect(row.sleep_deep).toBe(83)
    expect(row.sleep_light).toBe(138)
    expect(row.sleep_rem).toBe(73)
    expect(row.sleep_awake).toBe(2)
    expect(row.wakeTime).toContain(':44')
    const segs = localDaySamples(store, '2026-12-22', 'sleep_segment')
    expect(segs.map(x => [x.value, x.value2])).toEqual([[1, 12], [3, 83], [1, 7], [0, 2], [2, 73], [1, 119]])
    expect(segs[0].at).toBe(at('2026-12-22', 0, 48))
  })

  it('water entries sum into the day’s water_ml (the glass card)', () => {
    const store = {
      w1: s('water', at('2026-12-22', 9), 250, 'w1', { unit: 'ml' }),
      w2: s('water', at('2026-12-22', 13), 250, 'w2', { unit: 'ml' }),
      w3: s('water', at('2026-12-22', 18), 500, 'w3', { unit: 'ml' }),
      w4: s('water', at('2026-12-21', 18), 250, 'w4', { unit: 'ml' })
    }
    const ov = buildLocalOverview(store, { from: '2026-12-22', to: '2026-12-22' })
    expect(ov.daily).toHaveLength(1)
    expect(ov.daily[0].water_ml).toBe(1000)
  })

  it('sleepDurationScore weighs duration against a 7–9 h target', () => {
    expect(sleepDurationScore(294)).toBe(61)
    expect(sleepDurationScore(480)).toBe(100)
    expect(sleepDurationScore(540)).toBe(100)
    expect(sleepDurationScore(360)).toBe(75)
    expect(sleepDurationScore(420)).toBe(88)
    expect(sleepDurationScore(240)).toBe(50)
    expect(sleepDurationScore(null)).toBeNull()
  })

  it('mergeDailyRows layers fresher local values over the cache, nulls never overwrite', () => {
    const cached = [
      { day: '2026-12-20', steps: 6547, sleep_min: 400, hr_avg: 70, wakeTime: '06:10' },
      { day: '2026-12-19', steps: 5000 }
    ]
    const local = [
      { day: '2026-12-20', steps: 6735, sleep_min: null, hr_avg: 72, wakeTime: null }
    ]
    const merged = mergeDailyRows(cached, local)
    expect(merged.map(r => r.day)).toEqual(['2026-12-19', '2026-12-20'])
    const row = merged.find(r => r.day === '2026-12-20')
    expect(row.steps).toBe(6735)
    expect(row.hr_avg).toBe(72)
    expect(row.sleep_min).toBe(400, 'a null local field keeps the cached value')
    expect(row.wakeTime).toBe('06:10')
    expect(merged.find(r => r.day === '2026-12-19').steps).toBe(5000)
  })

  it('replaceLocalStepsForDay swaps today for the fresh filtered set only', () => {
    const store = {
      old1: s('steps', at('2026-12-20', 9), 6000, 'old1', { unit: 'count' }),
      old2: s('steps', at('2026-12-20', 18), 6104, 'old2', { unit: 'count' }),
      keep: s('steps', at('2026-12-19', 9), 4000, 'keep', { unit: 'count' }),
      hr: s('heart_rate', at('2026-12-20', 9), 70, 'hr', { unit: 'bpm' })
    }
    const fresh = [s('steps', at('2026-12-20', 12), 6740, 'fresh1', { unit: 'count', origin: 'com.huawei.health' })]
    const out = replaceLocalStepsForDay(store, '2026-12-20', fresh)
    expect(Object.keys(out).sort()).toEqual(['fresh1', 'hr', 'keep'])
    expect(buildLocalOverview(out, { from: '2026-12-20', to: '2026-12-20' }).daily[0].steps).toBe(6740)
  })

  it('mergeMetricPoints layers local points over server points by timestamp', () => {
    const server = [
      { day: '2026-12-20', at: '2026-12-20T09:00:00.000Z', value: 60 },
      { day: '2026-12-20', at: '2026-12-20T10:00:00.000Z', value: 70 }
    ]
    const local = [
      { day: '2026-12-20', at: '2026-12-20T10:00:00.000Z', value: 75 },
      { day: '2026-12-20', at: '2026-12-20T11:00:00.000Z', value: 80 }
    ]
    const merged = mergeMetricPoints(server, local)
    expect(merged.map(p => p.value)).toEqual([60, 75, 80])
  })

  it('steps from two origins on one day count once: the primary origin wins', () => {
    const both = {
      hw1: s('steps', at('2026-12-20', 9), 2000, 'hw1', { unit: 'count', origin: 'com.huawei.health' }),
      hw2: s('steps', at('2026-12-20', 18), 2000, 'hw2', { unit: 'count', origin: 'com.huawei.health' }),
      ph1: s('steps', at('2026-12-20', 9), 1900, 'ph1', { unit: 'count', origin: 'com.google.android.apps.healthdata' }),
      ph2: s('steps', at('2026-12-20', 18), 1600, 'ph2', { unit: 'count', origin: 'com.google.android.apps.healthdata' })
    }
    const ov = buildLocalOverview(both, { from: '2026-12-20', to: '2026-12-20' })
    expect(ov.daily[0].steps).toBe(4000, 'Huawei direct wins over the phone sensor, never summed')
    expect(ov.daily[0].stepsOrigin).toBe('com.huawei.health')

    const syncOnly = {
      hs1: s('steps', at('2026-12-20', 9), 3000, 'hs1', { unit: 'count', origin: 'nl.appyhapps.healthsync' })
    }
    expect(buildLocalOverview(syncOnly, { from: '2026-12-20', to: '2026-12-20' }).daily[0].steps).toBe(3000)

    // Phone sensor vs Health Sync bridge (live case 2026-12-21): the watch's steps
    // arrive via Health Sync and must beat the phone's own counter (5,381 < 6,768).
    const bridge = {
      ph: s('steps', at('2026-12-20', 9), 5381, 'ph1', { unit: 'count', origin: 'com.android.healthconnect.phone.j574691b3f548301bb9d28' }),
      hs: s('steps', at('2026-12-20', 9), 6768, 'hs1', { unit: 'count', origin: 'nl.appyhapps.healthsync' })
    }
    const ov2 = buildLocalOverview(bridge, { from: '2026-12-20', to: '2026-12-20' })
    expect(ov2.daily[0].steps).toBe(6768)
    expect(ov2.daily[0].stepsOrigin).toBe('nl.appyhapps.healthsync')
  })

  it('originShortLabel keeps the diagnosis line readable', () => {
    expect(originShortLabel('com.huawei.health')).toBe('Huawei Health')
    expect(originShortLabel('nl.appyhapps.healthsync')).toBe('Health Sync')
    expect(originShortLabel('com.android.healthconnect.phone.j574691b3f548301bb9d28')).toBe('Handy-Sensor')
    expect(originShortLabel('')).toBe('unbekannt')
    expect(originShortLabel('com.google.android.apps.healthdata')).toBe('apps.healthdata')
  })

  it('reports the newest sample time for the offline banner', () => {
    const ov = buildLocalOverview(samples, { from: '2026-12-20', to: '2026-12-20' })
    expect(ov.localLatestAt).toBe(Date.parse(at('2026-12-20', 20)))
  })
})
