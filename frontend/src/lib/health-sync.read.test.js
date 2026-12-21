import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// v1.4.3 (#544, #127): reading heart rate and weigh-ins back from Health Connect / Apple Health.
// The native plugin and the app's data directory are played in memory, the store by a plain
// object and an `apply` that runs the change on it (as useStore's update does).
const h = vi.hoisted(() => {
  vi.stubEnv('VITE_MOBILE', '1')
  return { files: new Map(), calls: [], platform: 'android', granted: { heartRate: true, weight: true }, hr: [], weights: [], fail: null, ingest: null, ingestMode: 'ok' }
})

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    readFile: async ({ path }) => {
      if (!h.files.has(path)) throw new Error('File does not exist')
      return { data: h.files.get(path) }
    },
    writeFile: async ({ path, data }) => { h.files.set(path, data) },
  },
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: () => ({ remove() {} }) } }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => h.platform },
  registerPlugin: () => ({
    status: async () => {
      if (h.statusFail) throw Object.assign(new Error('binder dead'), { code: 'failed' })
      return { status: 'available', granted: false, read: { ...h.granted } }
    },
    requestPermissions: async arg => {
      h.calls.push(['request', arg])
      if (h.reqFalse) return { granted: false, read: { ...h.reqFalse } }
      return h.platform === 'ios' ? { granted: false } : { granted: false, read: { ...h.granted } }
    },
    readHeartRate: async arg => {
      h.calls.push(['readHeartRate', arg])
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      return { samples: h.hr.filter(([t]) => t >= arg.from && t <= arg.to), origins: ['com.garmin.android.apps.connectmobile'] }
    },
    readWeights: async arg => {
      h.calls.push(['readWeights', arg])
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      return { records: h.weights.filter(r => r.t >= arg.since) }
    },
    readBody: async arg => {
      h.calls.push(['readBody', arg])
      if (h.hangRead) return new Promise(() => {})
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      return { records: (h.body || []).filter(r => r.t >= arg.since) }
    },
    readVitals: async arg => {
      h.calls.push(['readVitals', arg])
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      return h.vitals || {}
    },
    readIngest: async arg => {
      h.calls.push(['readIngest', arg])
      if (h.hangIngest) return new Promise(() => {})
      if (h.fail) throw Object.assign(new Error('no'), { code: h.fail })
      return h.ingest || { steps: [], heartRate: [], sleep: [] }
    },
    write: async () => { h.calls.push(['write']) },
    remove: async () => {},
    openSettings: async () => {},
    setEnabled: async () => {},
  }),
}))
// The ingest flush (lib/health-sync.js imports api() lazily for it): recorded, and failing the
// way the server does — 429 with a retryAfter in the body, 401 when the session is gone.
vi.mock('./api.js', () => ({
  remoteAuth: () => null,
  api: async (path, opts) => {
    const body = JSON.parse(opts.body)
    h.calls.push(['api', path, body.samples])
    if (h.ingestMode === '429') throw Object.assign(new Error('too many'), { status: 429, data: { retryAfter: 42 } })
    if (h.ingestMode === '401') throw Object.assign(new Error('not signed in'), { status: 401, data: {} })
    if (h.ingestMode === 'fail') throw Object.assign(new Error('down'), { status: 500, data: {} })
    return { ok: true, inserted: body.samples.length, duplicates: 0, rejected: [] }
  },
}))

// 20:00 on the 15th on the machine's clock: a weigh-in's day is the local one, so the fixture
// days hold in any time zone (the audit runs this in UTC+14 and Los Angeles too).
const NOW = new Date(2026, 9, 15, 20, 0, 0).getTime()
const s = sec => NOW - 3600e3 + sec * 1000
const dense = (from, to, bpm) => { const out = []; for (let x = from; x <= to; x++) out.push([s(x), bpm]); return out }
const workout = (id, endSec = 600, extra = {}) => ({ id, d: '2026-10-15', name: 'Push', start: s(0), end: s(endSec), entries: [{ id: '0025', target: { mode: 'reps' }, sets: [{ w: 60, r: 8, done: true, at: s(100) }] }], ...extra })
const reads = kind => h.calls.filter(c => c[0] === kind)
const file = () => JSON.parse(h.files.get('opengym-health.json') || 'null')

let hs, S, applied
const getState = () => S
const apply = fn => { applied++; const next = JSON.parse(JSON.stringify(S)); fn(next); S = next }
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  vi.resetModules()
  h.files.clear(); h.calls = []; h.platform = 'android'; h.granted = { heartRate: true, weight: true }; h.hr = []; h.weights = []; h.fail = null; h.ingest = null; h.ingestMode = 'ok'; h.reqFalse = null; h.hangRead = false; h.statusFail = false; h.hangIngest = false
  S = { unit: 'kg', workouts: [workout('w1')], bodyweight: [] }
  applied = 0
  hs = await import('./health-sync.js')
})

// restoreAllMocks: the history tests spy on registerPlugin, which outlived them in a shuffled order.
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('switched off (the default)', () => {
  it('reads nothing at all', async () => {
    await hs.loadHealth()
    h.hr = dense(0, 600, 130)
    await hs.readHealth(getState, { force: true, now: NOW, apply })
    expect(h.calls).toEqual([])
    expect(applied).toBe(0)
  })
})

describe('heart rate', () => {
  it('asks for that read permission only, then fills the workout just finished', async () => {
    h.hr = dense(0, 600, 130)
    const r = await hs.enableRead('hr', getState, { apply })
    expect(r.ok).toBe(true)
    expect(h.calls[0]).toEqual(['request', { read: ['heartRate'], write: [] }])
    expect(reads('readHeartRate')).toHaveLength(1)
    expect(S.workouts[0].entries[0].sets[0].hr).toEqual({ avg: 130, max: 130 })
    expect(S.workouts[0].hr).toMatchObject({ src: 'hc', avg: 130 })
    expect(file()).toMatchObject({ readHr: true, readWeight: false, on: false })
    expect(reads('write')).toEqual([])
  })

  it('stays off when the permission is not granted', async () => {
    h.granted.heartRate = false
    expect(await hs.enableRead('hr', getState, { apply })).toEqual({ ok: false, reason: 'denied' })
    expect(reads('readHeartRate')).toEqual([])
    // The switch stays off, but the reason is persisted for the diagnosis line.
    expect(file().readHr).toBe(false)
    expect(file().readError).toMatch(/permission denied: hr/)
  })

  it('looks only at workouts of the last 24 hours, and not more than every few minutes', async () => {
    S.workouts.push({ ...workout('old'), start: NOW - 30 * 3600e3, end: NOW - 29 * 3600e3 })
    await hs.enableRead('hr', getState, { apply })
    expect(reads('readHeartRate').map(c => c[1].from)).toEqual([s(0)])
    // Nothing yet (the watch has not synced): tried again later, not right away.
    await hs.readHealth(getState, { now: NOW + 60e3, apply })
    expect(reads('readHeartRate')).toHaveLength(1)
    h.hr = dense(0, 600, 125)
    await hs.readHealth(getState, { now: NOW + 11 * 60e3, apply })
    expect(reads('readHeartRate')).toHaveLength(2)
    expect(S.workouts[0].hr.avg).toBe(125)
    // A day later it stops looking.
    await hs.readHealth(getState, { force: true, now: NOW + 25 * 3600e3, apply })
    expect(reads('readHeartRate')).toHaveLength(2)
  })

  it('never touches the Apple Watch’s own reading on the iPhone', async () => {
    vi.resetModules(); h.platform = 'ios'; hs = await import('./health-sync.js')
    const watch = { avg: 111, max: 140 }
    S.workouts[0].entries[0].sets[0].hr = watch
    S.workouts[0].hr = { avg: 110, max: 140, src: 'watch', n: 600 }
    h.hr = dense(0, 600, 150)
    await hs.enableRead('hr', getState, { apply })
    expect(S.workouts[0].entries[0].sets[0].hr).toEqual(watch)
    expect(S.workouts[0].hr.src).toBe('watch')
  })

  it('a withdrawn permission is remembered, for Settings to offer asking again', async () => {
    await hs.enableRead('hr', getState, { apply })
    h.fail = 'permission'
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3, apply })
    expect(file().readError).toBe('permission')
  })

  it('turning it off stops the reads and keeps what came in', async () => {
    h.hr = dense(0, 600, 130)
    await hs.enableRead('hr', getState, { apply })
    await hs.disableRead('hr')
    S.workouts.push(workout('w2'))
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3, apply })
    expect(reads('readHeartRate')).toHaveLength(1)
    expect(S.workouts[0].hr.src).toBe('hc')
  })
})

describe('weigh-ins', () => {
  const rec = (hAgo, kg, extra = {}) => ({ t: NOW - hAgo * 3600e3, kg, id: 'r' + hAgo, origin: 'com.withings.wiscale2', clientId: null, ...extra })

  it('reads the last 30 days the first time, then from the newest seen', async () => {
    h.weights = [rec(2, 80.4), rec(26, 81, { clientId: 'opengym-bw-2026-10-14' })]
    await hs.enableRead('weight', getState, { apply })
    expect(h.calls[0]).toEqual(['request', { read: ['weight'], write: [] }])
    expect(reads('readWeights')[0][1].since).toBe(NOW - 30 * 24 * 3600e3)
    expect(S.bodyweight).toHaveLength(1)
    expect(S.bodyweight[0]).toMatchObject({ d: '2026-10-15', w: 80.4, t: NOW - 2 * 3600e3, src: 'hc' })
    expect(S.bodyweight[0].ins).toHaveLength(1)
    expect(file().wCursor).toBe(NOW - 2 * 3600e3)
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3, apply })
    expect(reads('readWeights')[1][1].since).toBe(NOW - 2 * 3600e3 - 2 * 24 * 3600e3)
  })

  it('changes nothing on a second read of the same records', async () => {
    h.weights = [rec(2, 80.4)]
    await hs.enableRead('weight', getState, { apply })
    expect(applied).toBe(1)
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3, apply })
    expect(applied).toBe(1)
  })

  // #859: the scale's weigh-in joins the typed one at its own time; the typed one is not touched.
  it('keeps a weigh-in typed into openGym that day, the scale\'s beside it', async () => {
    S.bodyweight = [{ d: '2026-10-15', w: 82, t: NOW - 10 * 3600e3 }]
    h.weights = [rec(2, 80.4)]
    await hs.enableRead('weight', getState, { apply })
    expect(applied).toBe(1)
    expect(S.bodyweight[0].ins.map(r => [r.id, r.w, r.src || null])).toEqual([['0', 82, null], [S.bodyweight[0].ins[1].id, 80.4, 'hc']])
  })

  it('on the iPhone, where Apple Health never says whether reading is allowed, just reads', async () => {
    vi.resetModules(); h.platform = 'ios'; hs = await import('./health-sync.js')
    h.weights = [rec(2, 80.4)]
    expect((await hs.enableRead('weight', getState, { apply })).ok).toBe(true)
    expect(S.bodyweight[0].src).toBe('ah')
  })
})

// Idea from #801 (antoni-heredia): Health Connect's history permission lets the first read of
// weigh-ins go further back than the 30 days before the grant.
describe('weigh-ins with the history permission', () => {
  const rec = (dAgo, kg) => ({ t: NOW - dAgo * 24 * 3600e3, kg, id: 'd' + dAgo, origin: 'com.withings.wiscale2', clientId: null })
  const withHistory = async (granted, platform = 'android') => {
    vi.resetModules()
    h.platform = platform
    h.granted = { heartRate: true, weight: true, history: granted }
    const core = await import('@capacitor/core')
    const hc = core.registerPlugin()
    vi.spyOn(core, 'registerPlugin').mockReturnValue({ ...hc, status: async () => ({ status: 'available', granted: false, read: { ...h.granted }, history: true }) })
    hs = await import('./health-sync.js')
  }

  it('asks for it with the weight and then reads a year back', async () => {
    await withHistory(true)
    h.weights = [rec(200, 84), rec(1, 80)]
    await hs.enableRead('weight', getState, { apply })
    expect(h.calls[0]).toEqual(['request', { read: ['weight', 'history'], write: [] }])
    expect(reads('readWeights')[0][1].since).toBe(NOW - 365 * 24 * 3600e3)
    expect(S.bodyweight.map(b => b.w)).toEqual([84, 80])
    expect(file().wHistory).toBe(true)
  })

  it('refused, it still reads the 30 days', async () => {
    await withHistory(false)
    h.weights = [rec(200, 84), rec(1, 80)]
    expect((await hs.enableRead('weight', getState, { apply })).ok).toBe(true)
    expect(reads('readWeights')[0][1].since).toBe(NOW - 30 * 24 * 3600e3)
    expect(S.bodyweight.map(b => b.w)).toEqual([80])
    expect(file().wHistory).toBe(false)
  })

  it('taken back later, the read falls back to 30 days instead of failing', async () => {
    await withHistory(true)
    await hs.enableRead('weight', getState, { apply })
    h.calls = []
    const core = await import('@capacitor/core')
    const plugin = core.registerPlugin()
    let first = true
    const readWeights = plugin.readWeights
    plugin.readWeights = async arg => {
      if (first) { first = false; h.calls.push(['readWeights', arg]); throw Object.assign(new Error('no'), { code: 'permission' }) }
      return readWeights(arg)
    }
    h.weights = [rec(1, 79.5)]
    await hs.readHealth(getState, { force: true, now: NOW + 3 * 60e3, apply })
    expect(reads('readWeights').map(c => c[1].since)).toEqual([NOW + 3 * 60e3 - 365 * 24 * 3600e3, NOW + 3 * 60e3 - 30 * 24 * 3600e3])
    expect(file().wHistory).toBe(false)
    expect(file().readError).toBe(null)
  })

  it('heart rate and the iPhone never ask for it', async () => {
    await withHistory(true)
    await hs.enableRead('hr', getState, { apply })
    expect(h.calls[0]).toEqual(['request', { read: ['heartRate'], write: [] }])
    await withHistory(true, 'ios')
    h.calls = []
    await hs.enableRead('weight', getState, { apply })
    expect(h.calls[0]).toEqual(['request', { read: ['weight'], write: [] }])
  })
})

describe('body composition (v1.4.5)', () => {
  it('asks for the four reads, keeps what the scale saved in this phone\'s file, never in the log', async () => {
    h.granted = { heartRate: false, weight: false, body: true }
    h.body = [{ kind: 'fat', t: NOW - 3600e3, v: 18.2, id: 'a', origin: 'com.withings.wiscale2' }, { kind: 'bmr', t: NOW - 3600e3, v: 1790, id: 'b' }]
    const r = await hs.enableRead('body', getState, { apply })
    expect(r.ok).toBe(true)
    expect(reads('request')[0][1].read).toEqual(['bodyFat', 'leanMass', 'boneMass', 'bodyWater', 'bmr'])
    expect(reads('readBody')).toHaveLength(1)
    expect(file().body.fat).toEqual([{ t: NOW - 3600e3, v: 18.2, id: 'a' }])
    expect(file().body.bmr).toHaveLength(1)
    expect(applied).toBe(0)
    // Off keeps what came in.
    const off = await hs.disableRead('body')
    expect(off.readBody).toBe(false)
    expect(off.body.fat).toHaveLength(1)
  })
  it('turns down when Health Connect refused all four', async () => {
    h.granted = { heartRate: false, weight: false, body: false }
    expect((await hs.enableRead('body', getState, { apply })).reason).toBe('denied')
  })
})

describe('vitals (v1.4.5)', () => {
  it('asks for sleep, resting heart rate, HRV and steps, keeps them in this phone\'s file, never in the log', async () => {
    h.granted = { heartRate: false, weight: false, vitals: true }
    h.vitals = {
      sleep: [{ s: new Date(2026, 9, 14, 23).getTime(), e: new Date(2026, 9, 15, 7).getTime(), a: 0 }],
      rhr: [{ t: NOW - 3600e3 * 10, v: 54 }], hrv: [], steps: [{ d: '2026-10-15', n: 6400 }], hrvKind: 'rmssd',
    }
    const r = await hs.enableRead('vitals', getState, { apply })
    expect(r.ok).toBe(true)
    expect(reads('request')[0][1].read).toEqual(['sleep', 'restingHeartRate', 'hrv', 'steps', 'oxygenSaturation', 'skinTemperature'])
    // The first read goes a month back.
    expect(reads('readVitals')[0][1]).toEqual({ from: '2026-09-15' })
    expect(file().vitals.days['2026-10-15']).toEqual({ sleepMin: 480, rhr: 54, steps: 6400 })
    expect(applied).toBe(0)
    const off = await hs.disableRead('vitals')
    expect(off.readVitals).toBe(false)
    expect(off.vitals.days['2026-10-15'].steps).toBe(6400)
  })
  it('stays on when the dialog answer is empty but the status already grants (Android 16 contract quirk)', async () => {
    h.granted = { heartRate: true, weight: true, body: true, vitals: true, exercise: true }
    h.reqFalse = { body: false, vitals: false, exercise: false, heartRate: false, weight: false }
    const r = await hs.enableRead('body', getState, { apply })
    expect(r.ok).toBe(true)
    expect(file().readBody).toBe(true)
    const rv = await hs.enableRead('vitals', getState, { apply })
    expect(rv.ok).toBe(true)
    expect(file().readVitals).toBe(true)
  })

  it('a hanging follow-up read cannot wedge the switch (busy release via timeout)', async () => {
    h.granted = { heartRate: true, weight: true, body: true }
    h.hangRead = true
    const started = Date.now()
    const r = await hs.enableRead('body', getState, { apply, readTimeoutMs: 60 })
    expect(r.ok).toBe(true)
    expect(Date.now() - started).toBeLessThan(5000)
    expect(file().readBody).toBe(true)
  })

  it('a failing status() check does not block enabling a read that is granted', async () => {
    h.granted = { heartRate: true, weight: true, body: true }
    h.statusFail = true
    const r = await hs.enableRead('body', getState, { apply })
    expect(r.ok).toBe(true)
    expect(file().readBody).toBe(true)
  })

  it('turns down when none of the four was allowed', async () => {
    h.granted = { heartRate: false, weight: false, vitals: false }
    expect((await hs.enableRead('vitals', getState, { apply })).reason).toBe('denied')
  })
})

describe('server ingest (Health Hub MVP)', () => {
  const ingestData = () => ({
    steps: [{ start: NOW - 3600e3, end: NOW - 3540e3, count: 420, id: 'steps-1', origin: 'com.google.android.apps.healthdata' }],
    heartRate: [{ t: NOW - 1800e3, bpm: 76, id: 'hr-1', origin: 'com.garmin.android.apps.connectmobile' }],
    sleep: [{ start: NOW - 9 * 3600e3, end: NOW - 3600e3, id: 'sleep-1', origin: 'com.example.watch', awake: [] }]
  })
  const posts = () => h.calls.filter(c => c[0] === 'api')

  it('reads the first window, posts steps, heart rate and sleep, and empties the buffer', async () => {
    await hs.enableRead('vitals', getState, { apply })
    h.ingest = ingestData()
    const out = await hs.syncHealthIngest(getState, { now: NOW })
    expect(reads('readIngest')[0][1]).toEqual({ from: NOW - hs.INGEST_FIRST_MS, to: NOW })
    expect(posts()).toHaveLength(1)
    expect(posts()[0][1]).toBe('/health-hub/api/ingest')
    expect(posts()[0][2].map(x => x.metric)).toEqual(['steps', 'heart_rate', 'sleep'])
    expect(posts()[0][2].map(x => x.idempotency_key)).toEqual([
      'hc-steps:steps-1', `hc-heart-rate:hr-1:${NOW - 1800e3}`, 'hc-sleep:sleep-1'
    ])
    expect(out.ingestQueue).toEqual([])
    expect(out.ingestCursor).toBe(NOW)
    expect(file().ingestCursor).toBe(NOW)
    // The same samples are kept locally for the offline Health tab.
    expect(Object.keys(file().localSamples).sort()).toEqual(posts()[0][2].map(x => x.idempotency_key).sort())
  })

  it('keeps the buffer on a 429, honours Retry-After automatically, and a manual retry sends the same keys', async () => {
    // The enable pass is the first sync: it reads, buffers, posts — and buffers again on 429.
    h.ingest = ingestData()
    h.ingestMode = '429'
    const enabled = await hs.enableRead('vitals', getState, { apply })
    const first = enabled.health
    expect(first.ingestError).toBe('rate-limited')
    expect(first.ingestQueue).toHaveLength(3)
    expect(first.ingestRetryAt).toBe(NOW + 42000)
    expect(first.ingestCursor).toBe(0)
    // Automatic sync inside the wait: no new read, no new post.
    await hs.syncHealthIngest(getState, { now: NOW + 1000 })
    expect(reads('readIngest')).toHaveLength(1)
    expect(posts()).toHaveLength(1)
    // Manual Sync now after the wait: the re-read merges by key (still 3), then posts once.
    vi.setSystemTime(NOW + 43000)
    h.ingestMode = 'ok'
    const second = await hs.syncHealthIngest(getState, { manual: true, now: NOW + 43000 })
    expect(second.ingestQueue).toEqual([])
    expect(second.ingestCursor).toBe(NOW + 43000)
    expect(posts()).toHaveLength(2)
    expect(posts()[1][2].map(x => x.idempotency_key)).toEqual(posts()[0][2].map(x => x.idempotency_key))
  })

  it('keeps the buffer when the server refuses the session, and says so', async () => {
    h.ingest = ingestData()
    h.ingestMode = '401'
    const out = (await hs.enableRead('vitals', getState, { apply })).health
    expect(out.ingestError).toBe('auth')
    expect(out.ingestQueue).toHaveLength(3)
    expect(out.ingestCursor).toBe(0)
  })

  it('a network failure keeps the buffer; the next sync sends the same keys and clears it', async () => {
    h.ingest = ingestData()
    h.ingestMode = 'fail'
    const first = (await hs.enableRead('vitals', getState, { apply })).health
    expect(first.ingestError).toBe('failed')
    expect(first.ingestQueue).toHaveLength(3)
    expect(first.ingestCursor).toBe(0)
    expect(file().ingestQueue).toHaveLength(3)
    vi.setSystemTime(NOW + 60000)
    h.ingestMode = 'ok'
    const second = await hs.syncHealthIngest(getState, { manual: true, now: NOW + 60000 })
    expect(second.ingestQueue).toEqual([])
    expect(second.ingestCursor).toBe(NOW + 60000)
    expect(posts()).toHaveLength(2)
    expect(posts()[1][2].map(x => x.idempotency_key)).toEqual(posts()[0][2].map(x => x.idempotency_key))
  })

  it('turning the vitals read on starts an ingest pass right away', async () => {
    h.ingest = ingestData()
    const r = await hs.enableRead('vitals', getState, { apply })
    expect(r.ok).toBe(true)
    expect(reads('readIngest')).toHaveLength(1)
    expect(posts()).toHaveLength(1)
    expect(posts()[0][2]).toHaveLength(3)
    expect(file().ingestQueue).toEqual([])
  })

  it('refreshLocalSamples reads Health Connect straight into the local store', async () => {
    await hs.enableRead('vitals', getState, { apply })
    h.calls = []
    h.ingest = ingestData()
    const samples = await hs.refreshLocalSamples(getState)
    expect(reads('readIngest')).toHaveLength(1)
    expect(Object.keys(samples).sort()).toEqual(['hc-heart-rate:hr-1:' + (NOW - 1800e3), 'hc-sleep:sleep-1', 'hc-steps:steps-1'])
    expect(file().localSamples['hc-steps:steps-1'].value).toBe(420)
  })

  it('refresh reads from today 00:00 even with a cursor ahead and a push rate-limit pending', async () => {
    await hs.enableRead('vitals', getState, { apply })
    // Simulate: cursor already at NOW (a completed pass jumped ahead) and a 429 wait set.
    const f = file()
    f.ingestCursor = NOW
    f.ingestRetryAt = NOW + 3600000
    h.files.set('opengym-health.json', JSON.stringify(f))
    await hs.loadHealth()
    h.calls = []
    h.ingest = ingestData()
    const samples = await hs.refreshLocalSamples(getState)
    const todayStart = new Date(NOW); todayStart.setHours(0, 0, 0, 0)
    expect(reads('readIngest')[0][1].from).toBeLessThanOrEqual(todayStart.getTime())
    expect(Object.keys(samples)).toHaveLength(3)
  })

  it('a failing Health Connect read is recorded for the diagnosis line, not swallowed', async () => {
    await hs.enableRead('vitals', getState, { apply })
    h.fail = 'permission'
    await hs.refreshLocalSamples(getState)
    expect(file().ingestError).toBe('permission')
    expect(file().lastReadAt).toBeGreaterThan(0)
    h.fail = null
  })

  it('refresh replaces today\u2019s steps with the fresh primary-origin set (no stale double)', async () => {
    const today = new Date(NOW); today.setHours(0, 0, 0, 0)
    const isoAt = h => new Date(today.getTime() + h * 3600000).toISOString()
    h.files.set('opengym-health.json', JSON.stringify({
      readVitals: true,
      localSamples: {
        'hc-steps:old-phone': { metric: 'steps', start_at: isoAt(9), end_at: isoAt(9), value: 6104, unit: 'count', value_kind: 'delta', idempotency_key: 'hc-steps:old-phone', source: 'health_connect' },
        'hc-steps:old-extra': { metric: 'steps', start_at: isoAt(18), end_at: isoAt(18), value: 6000, unit: 'count', value_kind: 'delta', idempotency_key: 'hc-steps:old-extra', source: 'health_connect' }
      }
    }))
    h.ingest = {
      steps: [{ start: today.getTime() + 3600000, end: today.getTime() + 7200000, count: 6740, id: 'hw-today', origin: 'com.huawei.health' }],
      heartRate: [], sleep: []
    }
    const samples = await hs.refreshLocalSamples(getState)
    const stepKeys = Object.keys(samples).filter(k => samples[k].metric === 'steps')
    expect(stepKeys).toEqual(['hc-steps:hw-today'])
    expect(samples['hc-steps:hw-today'].value).toBe(6740)
  })

  it('mergeHealthPatch keeps newer toggle state when a stale writer saves its slice', async () => {
    const prev = { readBody: true, readVitals: true, written: { a: 1 } }
    const stale = { readBody: false, readVitals: false, written: { b: 2 }, error: null }
    const merged = hs.mergeHealthPatch(prev, stale, ['written', 'error'])
    expect(merged.readBody).toBe(true)
    expect(merged.readVitals).toBe(true)
    expect(merged.written).toEqual({ b: 2 })
  })

  it('manual entries save locally first and push exactly once when the server answers', async () => {
    const at = new Date(NOW).toISOString()
    const entry = await hs.saveManualEntry({ metric: 'stress', value: 44, at })
    expect(entry.clientId).toMatch(/^manual-/)
    expect(file().manualEntries).toHaveLength(1)
    expect(file().manualEntries[0].pushedAt).toBeNull()
    expect(Object.values(file().localSamples).some(s => s.metric === 'stress' && s.value === 44)).toBe(true)

    let calls = 0
    const okFetch = async () => { calls++; return { ok: true, status: 200, json: async () => ({ ok: true }) } }
    expect(await hs.pushManualEntries({ fetchImpl: okFetch })).toEqual({ pushed: 1 })
    expect(calls).toBe(1)
    expect(file().manualEntries[0].pushedAt).toBeGreaterThan(0)
    // Second push: nothing pending, no second POST (no duplicate server sample).
    expect(await hs.pushManualEntries({ fetchImpl: okFetch })).toEqual({ pushed: 0 })
    expect(calls).toBe(1)
  })

  it('a failed push keeps the manual entry pending for the next sync', async () => {
    await hs.saveManualEntry({ metric: 'weight', value: 81.5, at: new Date(NOW).toISOString() })
    const failFetch = async () => { throw new TypeError('Failed to fetch') }
    const out = await hs.pushManualEntries({ fetchImpl: failFetch })
    expect(out.pushed).toBe(0)
    expect(file().manualEntries[0].pushedAt).toBeNull()
  })

  it('foreground refresh ticks every 60s, pauses on stop, and never overlaps a running read', async () => {
    await hs.enableRead('vitals', getState, { apply })
    h.calls = []
    h.ingest = ingestData()
    vi.useFakeTimers()
    try {
      hs.startForegroundRefresh(getState)
      await vi.advanceTimersByTimeAsync(60000)
      expect(reads('readIngest')).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(60000)
      expect(reads('readIngest')).toHaveLength(2)
      hs.stopForegroundRefresh()
      await vi.advanceTimersByTimeAsync(180000)
      expect(reads('readIngest')).toHaveLength(2)
      // A hanging read blocks the next tick instead of piling up reads.
      h.hangIngest = true
      hs.startForegroundRefresh(getState)
      await vi.advanceTimersByTimeAsync(60000)
      expect(reads('readIngest')).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(60000)
      expect(reads('readIngest')).toHaveLength(3)
      hs.stopForegroundRefresh()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does nothing without a read switch on', async () => {
    h.ingest = ingestData()
    await hs.loadHealth()
    const out = await hs.syncHealthIngest(getState, { now: NOW })
    expect(reads('readIngest')).toHaveLength(0)
    expect(posts()).toHaveLength(0)
    expect(out.ingestQueue).toEqual([])
  })
})
