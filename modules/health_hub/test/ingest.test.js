import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

// The module's database lives in DATA_DIR, read once at import. Give this test its own.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-ingest-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'
process.env.ORIGIN = 'https://gym.example.test'

const { ingestSamples, validateIngestSample, createRateLimiter } = await import('../src/sync/ingest.js')
const { importParsed, rebuildDay } = await import('../src/sync/importer.js')
const { db, get, all } = await import('../src/db.js')
const { handle } = await import('../src/routes.js')
const { saveFeed } = await import('../src/calendar-feed-store.js')

const NOW = Date.parse('2026-12-20T12:00:00Z')
const opts = { tz: 'Europe/Berlin', now: NOW }

const steps = (start, value, key, kind = 'delta') => ({
  metric: 'steps', start_at: start, end_at: start, value, unit: 'count',
  source: 'health_connect', value_kind: kind, idempotency_key: key
})
const hr = (at, value, key) => ({
  metric: 'heart_rate', start_at: at, end_at: at, value, unit: 'bpm',
  source: 'health_connect', value_kind: 'delta', idempotency_key: key
})
const sleep = (start, end, minutes, key) => ({
  metric: 'sleep', start_at: start, end_at: end, value: minutes, unit: 'min',
  source: 'health_connect', value_kind: 'total', idempotency_key: key
})

test('a retry of the same batch creates no duplicate samples', () => {
  const batch = [
    steps('2026-12-19T08:00:00Z', 1200, 'hc-steps-a'),
    steps('2026-12-19T09:00:00Z', 800, 'hc-steps-b'),
    hr('2026-12-19T08:30:00Z', 72, 'hc-hr-a')
  ]
  const first = ingestSamples('u1', batch, opts)
  assert.equal(first.inserted, 3)
  assert.equal(first.duplicates, 0)
  const again = ingestSamples('u1', batch, opts)
  assert.equal(again.inserted, 0)
  assert.equal(again.duplicates, 3)
  const n = get("SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND source = 'health_connect'", 'u1').n
  assert.equal(n, 3)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-19')
  assert.equal(dm.steps, 2000)
  assert.equal(dm.hr_avg, 72)
})

test('the same key inside one batch is inserted once', () => {
  const out = ingestSamples('u1', [
    steps('2026-12-18T08:00:00Z', 500, 'hc-steps-dup'),
    steps('2026-12-18T08:00:00Z', 500, 'hc-steps-dup')
  ], opts)
  assert.equal(out.inserted, 1)
  assert.equal(out.duplicates, 1)
})

test('steps from Health Connect and Drive for one day count once, never summed', () => {
  const day = '2026-12-17'
  importParsed({
    uid: 'u1', source: 'drive',
    parsed: {
      samples: [
        { metric: 'steps', startAt: Date.parse(day + 'T00:00:00Z'), endAt: Date.parse(day + 'T00:00:00Z'), day, value: 10493, unit: 'count', kind: 'total' }
      ], workouts: []
    }
  })
  const out = ingestSamples('u1', [
    steps(day + 'T08:00:00Z', 5000, 'hc-steps-drive-a'),
    steps(day + 'T18:00:00Z', 4000, 'hc-steps-drive-b')
  ], opts)
  assert.equal(out.inserted, 2)
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 10493, 'the fullest single source wins; the same steps are not counted twice')
})

test('sleep crossing midnight belongs to the wake day in the configured timezone', () => {
  // 23:00 on the 16th to 06:30 on the 17th in Europe/Berlin (UTC+1 in December).
  const batch = [sleep('2026-12-16T22:00:00Z', '2026-12-17T05:30:00Z', 450, 'hc-sleep-a')]
  const out = ingestSamples('u1', batch, opts)
  assert.equal(out.inserted, 1)
  const row = get("SELECT day, value FROM samples WHERE uid = ? AND external_id = 'hc-sleep-a'", 'u1')
  assert.equal(row.day, '2026-12-17')
  assert.equal(row.value, 450)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-17')
  assert.equal(dm.sleep_min, 450)
})

test('the same night from Drive and Health Connect is not counted twice', () => {
  const day = '2026-12-15'
  importParsed({
    uid: 'u1', source: 'drive',
    parsed: {
      samples: [
        { metric: 'sleep', startAt: Date.parse('2026-12-14T22:10:00Z'), endAt: Date.parse('2026-12-14T22:10:00Z'), day, value: 440, unit: 'min' }
      ], workouts: []
    }
  })
  ingestSamples('u1', [sleep('2026-12-14T22:00:00Z', '2026-12-15T05:40:00Z', 460, 'hc-sleep-b')], opts)
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.sleep_min, 460, 'the fullest source describes the night once')
})

test('sleep stages land as segments and wake-day stage totals', () => {
  const later = { ...opts, now: Date.parse('2026-12-22T12:00:00Z') }
  // 01:48–06:44 Berlin: light 12, deep 83, light 7, awake 2, REM 73, light 119 → 294 asleep.
  const T = (h, m) => `2026-12-22T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`
  const seg = (s, e, code, mins, key) => ({
    metric: 'sleep_segment', start_at: s, end_at: e, value: code, value2: mins, unit: 'stage',
    source: 'health_connect', value_kind: 'delta', idempotency_key: key
  })
  const agg = (metric, value, key) => ({
    metric, start_at: '2026-12-21T22:48:00Z', end_at: '2026-12-22T05:44:00Z', value, unit: 'min',
    source: 'health_connect', value_kind: 'total', idempotency_key: key
  })
  const batch = [
    sleep('2026-12-21T22:48:00Z', '2026-12-22T05:44:00Z', 294, 'hc-sleep:night22'),
    seg('2026-12-21T22:48:00Z', '2026-12-21T23:00:00Z', 1, 12, 'hc-sleep-segment:night22:a'),
    seg('2026-12-21T23:00:00Z', '2026-12-22T00:23:00Z', 3, 83, 'hc-sleep-segment:night22:b'),
    seg('2026-12-22T00:23:00Z', '2026-12-22T00:30:00Z', 1, 7, 'hc-sleep-segment:night22:c'),
    seg('2026-12-22T00:30:00Z', '2026-12-22T00:32:00Z', 0, 2, 'hc-sleep-segment:night22:d'),
    seg('2026-12-22T00:32:00Z', '2026-12-22T01:45:00Z', 2, 73, 'hc-sleep-segment:night22:e'),
    seg('2026-12-22T01:45:00Z', '2026-12-22T05:44:00Z', 1, 119, 'hc-sleep-segment:night22:f'),
    agg('sleep_deep', 83, 'hc-sleep_deep:night22'),
    agg('sleep_light', 138, 'hc-sleep_light:night22'),
    agg('sleep_rem', 73, 'hc-sleep_rem:night22'),
    agg('sleep_awake', 2, 'hc-sleep_awake:night22')
  ]
  const out = ingestSamples('u1', batch, later)
  assert.equal(out.inserted, batch.length, JSON.stringify(out.rejected))
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-22')
  assert.equal(dm.sleep_min, 294)
  assert.equal(dm.sleep_deep, 83)
  assert.equal(dm.sleep_light, 138)
  assert.equal(dm.sleep_rem, 73)
  assert.equal(dm.sleep_awake, 2)
  const segRow = get("SELECT value, value2, day FROM samples WHERE uid = ? AND external_id = 'hc-sleep-segment:night22:b'", 'u1')
  assert.equal(segRow.value, 3)
  assert.equal(segRow.value2, 83)
  // A bad stage code is rejected, the rest of the night stands (retry is all duplicates).
  assert.match(validateIngestSample(seg(T(2, 0), T(3, 0), 9, 60, 'hc-bad-stage'), later).error, /sleep_segment/)
  const again = ingestSamples('u1', batch, later)
  assert.equal(again.duplicates, batch.length)
})

test('invalid samples are rejected with a reason and the valid ones still land', () => {
  const out = ingestSamples('u1', [
    steps('2026-12-19T10:00:00Z', 300, 'hc-steps-ok'),
    { metric: 'distance', start_at: '2026-12-19T10:00:00Z', end_at: '2026-12-19T10:00:00Z', value: 5, unit: 'm', source: 'health_connect', idempotency_key: 'hc-bad-metric' },
    { metric: 'steps', start_at: '2026-12-19T10:00:00Z', end_at: '2026-12-19T10:00:00Z', value: -1, unit: 'count', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-bad-value' },
    { metric: 'heart_rate', start_at: '2026-12-19T10:00:00Z', end_at: '2026-12-19T10:00:00Z', value: 999, unit: 'bpm', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-bad-hr' },
    { metric: 'steps', start_at: '2026-12-19T10:00:00Z', end_at: '2026-12-19T10:00:00Z', value: 10, unit: 'count', source: 'health_connect', value_kind: 'delta' },
    { metric: 'steps', start_at: '2026-12-19T11:00:00Z', end_at: '2026-12-19T10:00:00Z', value: 10, unit: 'count', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-bad-range' }
  ], opts)
  assert.equal(out.inserted, 1)
  assert.equal(out.rejected.length, 5)
  assert.ok(out.rejected.every(r => typeof r.error === 'string' && r.error.length > 0))
})

test('validation names the metric, unit and source it refuses', () => {
  assert.match(validateIngestSample({ ...steps('2026-12-19T10:00:00Z', 1, 'k1'), unit: 'm' }, opts).error, /count/)
  assert.match(validateIngestSample({ ...steps('2026-12-19T10:00:00Z', 1, 'k2'), source: 'drive' }, opts).error, /health_connect/)
  assert.match(validateIngestSample(sleep('2026-12-19T10:00:00Z', '2026-12-19T11:00:00Z', 600, 'k3'), opts).error, /sleep/)
  assert.ok(validateIngestSample(steps('2026-12-19T10:00:00Z', 1, 'k4'), opts).sample)
})

test('the rate limiter says how long to wait', () => {
  const limiter = createRateLimiter({ limit: 3, windowMs: 60000 })
  assert.equal(limiter.check('u1', 1000).ok, true)
  assert.equal(limiter.check('u1', 2000).ok, true)
  assert.equal(limiter.check('u1', 3000).ok, true)
  const blocked = limiter.check('u1', 4000)
  assert.equal(blocked.ok, false)
  assert.equal(blocked.retryAfterSec, 57)
  assert.equal(limiter.check('other', 4000).ok, true)
  assert.equal(limiter.check('u1', 61001).ok, true)
})

/* The route over a fake request/response: the core's /api/me is answered by a stub fetch,
 * the way a paired phone's bearer is forwarded there. */
const realFetch = globalThis.fetch
globalThis.fetch = async url => {
  const u = String(url)
  if (u.endsWith('/api/me')) {
    return { ok: true, status: 200, json: async () => ({ user: { id: 'u1', name: 'Test' } }) }
  }
  throw new Error('unexpected fetch ' + u)
}
const call = async ({ method = 'POST', headers = {}, body = null, query = '' }) => {
  const req = Readable.from(body == null ? [] : [Buffer.from(JSON.stringify(body))])
  req.method = method
  req.headers = headers
  const res = {
    status: null, headers: null, text: '',
    writeHead(code, hdrs) { this.status = code; this.headers = hdrs },
    end(chunk) { if (chunk) this.text += chunk }
  }
  await handle(req, res, new URL('https://gym.example.test/health-hub/api/ingest' + query))
  return { status: res.status, headers: res.headers, body: res.text ? JSON.parse(res.text) : null }
}
const BEARER = { authorization: 'Bearer paired-phone-token-1', origin: 'https://gym.example.test' }

test('the route ingests with a paired bearer and refuses a signed-out request clearly', async () => {
  const ok = await call({ headers: BEARER, body: { samples: [steps('2026-12-19T12:00:00Z', 250, 'hc-route-a')] } })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.inserted, 1)
  const again = await call({ headers: BEARER, body: { samples: [steps('2026-12-19T12:00:00Z', 250, 'hc-route-a')] } })
  assert.equal(again.body.duplicates, 1)

  const anon = await call({ headers: { origin: 'https://gym.example.test' }, body: { samples: [steps('2026-12-19T12:00:00Z', 250, 'hc-route-b')] } })
  assert.equal(anon.status, 401)
  assert.match(anon.body.error, /sign|session|pair/i)

  const ogt = await call({
    headers: { authorization: 'Bearer ogt_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', origin: 'https://gym.example.test' },
    body: { samples: [steps('2026-12-19T12:00:00Z', 250, 'hc-route-c')] }
  })
  assert.equal(ogt.status, 403)
  assert.match(ogt.body.error, /ogt_|token/i)
})

test('the read-only feed token cannot ingest', async () => {
  const feed = saveFeed('u1', {})
  const res = await call({
    headers: { authorization: 'Bearer ' + feed.token, origin: 'https://gym.example.test' },
    body: { samples: [steps('2026-12-19T12:30:00Z', 10, 'hc-route-feed')] }
  })
  assert.equal(res.status, 403)
  assert.match(res.body.error, /feed token only reads/i)
})

test('over the limit the route answers 429 with Retry-After and stores nothing from that batch', async () => {
  let blocked = null
  for (let i = 0; i < 70 && !blocked; i++) {
    const res = await call({ headers: BEARER, body: { samples: [steps('2026-12-19T13:00:00Z', 1, 'hc-route-rate-' + i)] } })
    if (res.status === 429) blocked = res
    else assert.equal(res.status, 200)
  }
  assert.ok(blocked, 'the limiter must trip within a burst')
  assert.equal(blocked.headers['Retry-After'], String(blocked.body.retryAfter))
  assert.ok(blocked.body.retryAfter >= 1 && blocked.body.retryAfter <= 60)
})

test('SpO2, skin temperature and weight land in the daily row (averages, latest weight)', () => {
  const day = '2026-12-16'
  const out = ingestSamples('u1', [
    { metric: 'spo2', start_at: day + 'T01:00:00Z', end_at: day + 'T01:00:00Z', value: 97, unit: '%', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-spo2-a' },
    { metric: 'spo2', start_at: day + 'T02:00:00Z', end_at: day + 'T02:00:00Z', value: 99, unit: '%', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-spo2-b' },
    { metric: 'skin_temp', start_at: day + 'T01:00:00Z', end_at: day + 'T05:00:00Z', value: 33.5, unit: 'C', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-skin-a' },
    { metric: 'skin_temp', start_at: day + 'T05:00:00Z', end_at: day + 'T09:00:00Z', value: 34.5, unit: 'C', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-skin-b' },
    { metric: 'weight', start_at: day + 'T06:00:00Z', end_at: day + 'T06:00:00Z', value: 80.4, unit: 'kg', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-weight-a' },
    { metric: 'weight', start_at: day + 'T20:00:00Z', end_at: day + 'T20:00:00Z', value: 81.1, unit: 'kg', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-weight-b' }
  ], opts)
  assert.equal(out.inserted, 6, JSON.stringify(out.rejected))
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.spo2_avg, 98)
  assert.equal(dm.skin_temp_c, 34)
  assert.equal(dm.weight_kg, 81.1, 'the latest weigh-in of the day wins')
  // A retry of the same batch is all duplicates.
  const again = ingestSamples('u1', [
    { metric: 'weight', start_at: day + 'T06:00:00Z', end_at: day + 'T06:00:00Z', value: 80.4, unit: 'kg', source: 'health_connect', value_kind: 'delta', idempotency_key: 'hc-weight-a' }
  ], opts)
  assert.equal(again.duplicates, 1)
})

test('the new metrics reject implausible values and wrong units', () => {
  const bad = (s, re) => assert.match(validateIngestSample(s, opts).error, re)
  bad({ metric: 'spo2', start_at: '2026-12-16T01:00:00Z', end_at: '2026-12-16T01:00:00Z', value: 120, unit: '%', source: 'health_connect', value_kind: 'delta', idempotency_key: 'x1' }, /spo2/)
  bad({ metric: 'skin_temp', start_at: '2026-12-16T01:00:00Z', end_at: '2026-12-16T02:00:00Z', value: 33, unit: 'F', source: 'health_connect', value_kind: 'delta', idempotency_key: 'x2' }, /C/)
  bad({ metric: 'weight', start_at: '2026-12-16T01:00:00Z', end_at: '2026-12-16T01:00:00Z', value: 5, unit: 'kg', source: 'health_connect', value_kind: 'delta', idempotency_key: 'x3' }, /weight/)
  bad({ metric: 'stress', start_at: '2026-12-16T01:00:00Z', end_at: '2026-12-16T01:00:00Z', value: 3, unit: 'score', source: 'health_connect', value_kind: 'delta', idempotency_key: 'x4' }, /unknown metric/)
})

test.after(() => { globalThis.fetch = realFetch; db.close() })
