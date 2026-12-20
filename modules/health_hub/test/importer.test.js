import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The module's database lives in DATA_DIR, read once at import. Give this test its own.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-test-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'

const { importParsed, rebuildDay, registerRemoteFile, findRemoteFile, remoteUnchanged, finishFile, insertManualSample } = await import('../src/sync/importer.js')
const { db, all, get } = await import('../src/db.js')
const { parseHealthCsv } = await import('../src/parsers/health-csv.js')

const DAILY = [
  'Date,Steps,Sleep,Deep Sleep,Resting Heart Rate,Weight (kg),Blood Pressure,SpO2 (%),Water (ml)',
  '2026-12-01,8000,7:30,1:20,52,80.2,120/80,97,1500'
].join('\n')

test('a day file writes each metric once and materialises the daily row', () => {
  const parsed = parseHealthCsv(DAILY, { tz: 'Europe/Berlin' })
  const out = importParsed({ uid: 'u1', parsed, source: 'local' })
  assert.equal(out.samples, 9)
  assert.equal(out.workouts, 0)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-01')
  assert.equal(dm.steps, 8000)
  assert.equal(dm.sleep_min, 450)
  assert.equal(dm.sleep_deep, 80)
  assert.equal(dm.resting_hr, 52)
  assert.equal(dm.weight_kg, 80.2)
  assert.equal(dm.bp_sys, 120)
  assert.equal(dm.bp_dia, 80)
  assert.equal(dm.spo2_avg, 97)
  assert.equal(dm.water_ml, 1500)
})

test('importing the same file again is a no-op', () => {
  const parsed = parseHealthCsv(DAILY, { tz: 'Europe/Berlin' })
  importParsed({ uid: 'u1', parsed, source: 'local' })
  const n = get('SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND day = ?', 'u1', '2026-12-01').n
  assert.equal(n, 9)
})

test('the same run from two sources is one workout', () => {
  const csv = [
    'Start Time,Activity Type,Duration,Distance (km),Calories,Average Heart Rate',
    '2026-12-02 07:30, Running, 00:30:00, 5.0, 350, 150'
  ].join('\n')
  const parsed = parseHealthCsv(csv, { tz: 'Europe/Berlin' })
  importParsed({ uid: 'u1', parsed, source: 'local' })
  importParsed({ uid: 'u1', parsed, source: 'drive' })
  const n = get('SELECT COUNT(*) AS n FROM workouts WHERE uid = ?', 'u1').n
  assert.equal(n, 1)
  const w = get('SELECT * FROM workouts WHERE uid = ?', 'u1')
  assert.equal(w.activity, 'run')
  assert.equal(w.distance_m, 5000)
})

test('repeated step samples for a day are summed, point metrics take the latest', () => {
  const rows = [
    { metric: 'steps', startAt: Date.parse('2026-12-03T08:00:00Z'), endAt: Date.parse('2026-12-03T08:00:00Z'), day: '2026-12-03', value: 3000, unit: 'count' },
    { metric: 'steps', startAt: Date.parse('2026-12-03T18:00:00Z'), endAt: Date.parse('2026-12-03T18:00:00Z'), day: '2026-12-03', value: 5000, unit: 'count' },
    { metric: 'weight', startAt: Date.parse('2026-12-03T07:00:00Z'), endAt: Date.parse('2026-12-03T07:00:00Z'), day: '2026-12-03', value: 80.5, unit: 'kg' },
    { metric: 'weight', startAt: Date.parse('2026-12-03T20:00:00Z'), endAt: Date.parse('2026-12-03T20:00:00Z'), day: '2026-12-03', value: 80.1, unit: 'kg' }
  ]
  importParsed({ uid: 'u1', parsed: { samples: rows, workouts: [] }, source: 'local' })
  rebuildDay('u1', '2026-12-03')
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-03')
  assert.equal(dm.steps, 8000)
  assert.equal(dm.weight_kg, 80.1)
})

test('a daily total and its interval rows are not summed together', () => {
  const at0 = Date.parse('2026-12-04T08:00:00Z')
  const at1 = Date.parse('2026-12-04T18:00:00Z')
  const rows = [
    { metric: 'steps', startAt: Date.parse('2026-12-04T00:00:00Z'), endAt: Date.parse('2026-12-04T00:00:00Z'), day: '2026-12-04', value: 5000, unit: 'count', kind: 'total' },
    { metric: 'steps', startAt: at0, endAt: at0, day: '2026-12-04', value: 3000, unit: 'count', kind: 'delta' },
    { metric: 'steps', startAt: at1, endAt: at1, day: '2026-12-04', value: 2000, unit: 'count', kind: 'delta' }
  ]
  importParsed({ uid: 'u1', parsed: { samples: rows, workouts: [] }, source: 'local' })
  rebuildDay('u1', '2026-12-04')
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-04')
  assert.equal(dm.steps, 5000, 'the daily total already contains the intervals')
})

test('interval-only step rows are summed once', () => {
  const rows = [
    { metric: 'steps', startAt: Date.parse('2026-12-05T08:00:00Z'), endAt: Date.parse('2026-12-05T08:00:00Z'), day: '2026-12-05', value: 3000, unit: 'count', kind: 'delta' },
    { metric: 'steps', startAt: Date.parse('2026-12-05T18:00:00Z'), endAt: Date.parse('2026-12-05T18:00:00Z'), day: '2026-12-05', value: 2000, unit: 'count', kind: 'delta' }
  ]
  importParsed({ uid: 'u1', parsed: { samples: rows, workouts: [] }, source: 'local' })
  rebuildDay('u1', '2026-12-05')
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-05')
  assert.equal(dm.steps, 5000)
})

test('the same day from two sources is not counted twice', () => {
  const parsed = parseHealthCsv(DAILY, { tz: 'Europe/Berlin' })
  importParsed({ uid: 'u1', parsed, source: 'local' })
  importParsed({ uid: 'u1', parsed, source: 'drive' })
  const n = get('SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND day = ?', 'u1', '2026-12-01').n
  assert.equal(n, 9)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-01')
  assert.equal(dm.steps, 8000)
})

test('a Drive file is tracked by remote id and re-read when modifiedTime or md5 changes', () => {
  const base = {
    sourceId: 99, name: 'Gewicht 2026.12.11 Health Connect.csv', remoteId: 'remote-1',
    ext: 'csv', size: 100, md5Checksum: 'md5-a', modifiedAt: '2026-12-11T10:00:00.000Z'
  }
  const first = registerRemoteFile({ ...base, hash: 'sha-a' })
  assert.equal(first.duplicate, false)
  finishFile(first.id, 'imported', { importedAt: '2026-12-11T10:05:00.000Z' })
  const row = findRemoteFile(99, 'remote-1')
  assert.equal(row.id, first.id)
  assert.equal(remoteUnchanged(row, base.modifiedAt, 'md5-a'), true)
  // Either stamp moving means new content: the file must be downloaded again.
  assert.equal(remoteUnchanged(row, '2026-12-11T11:00:00.000Z', 'md5-a'), false)
  assert.equal(remoteUnchanged(row, base.modifiedAt, 'md5-b'), false)

  const changed = registerRemoteFile({
    ...base, hash: 'sha-b', md5Checksum: 'md5-b', modifiedAt: '2026-12-11T11:00:00.000Z'
  })
  assert.equal(changed.id, first.id)
  assert.equal(changed.duplicate, false)
  assert.equal(changed.changed, true)
  finishFile(changed.id, 'imported', { importedAt: '2026-12-11T11:05:00.000Z' })
  const updated = findRemoteFile(99, 'remote-1')
  assert.equal(updated.sha256, 'sha-b')
  assert.equal(remoteUnchanged(updated, '2026-12-11T11:00:00.000Z', 'md5-b'), true)
})

test('re-importing a changed file by file id replaces its samples without duplicates', () => {
  const reg = registerRemoteFile({
    sourceId: 99, name: 'Gewicht 2026.12.20 Health Connect.csv', remoteId: 'remote-2',
    ext: 'csv', size: 100, hash: 'sha-c', md5Checksum: 'md5-c',
    modifiedAt: '2026-12-20T10:00:00.000Z'
  })
  const at = Date.parse('2026-12-20T07:00:00Z')
  importParsed({
    uid: 'u1', source: 'drive', fileId: reg.id,
    parsed: {
      samples: [
        { metric: 'weight', startAt: at, endAt: at, day: '2026-12-20', value: 114, unit: 'kg' },
        { metric: 'steps', startAt: at, endAt: at, day: '2026-12-20', value: 100, unit: 'count' }
      ], workouts: []
    }
  })
  // The corrected export: weight changed, the steps row was withdrawn upstream.
  importParsed({
    uid: 'u1', source: 'drive', fileId: reg.id,
    parsed: {
      samples: [
        { metric: 'weight', startAt: at, endAt: at, day: '2026-12-20', value: 116.2, unit: 'kg' }
      ], workouts: []
    }
  })
  const rows = all('SELECT metric, value FROM samples WHERE uid = ? AND file_id = ?', 'u1', reg.id)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].metric, 'weight')
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-20')
  assert.equal(dm.weight_kg, 116.2)
  assert.equal(dm.steps, null)
})

test('same bytes under a new remote id adopt the unknown row instead of skipping the parse', () => {
  // Health Sync replaces an upload under a fresh remote id. If the old row for these
  // bytes is still unknown (parsed before a fix), the new file must be parsed, not
  // filed away as a duplicate of a row that never imported anything.
  const first = registerRemoteFile({
    sourceId: 99, name: 'Schlaf 2026.12.21 00.00 Health Connect.csv', remoteId: 'remote-old',
    ext: 'csv', size: 100, hash: 'sha-sleep', md5Checksum: 'md5-s',
    modifiedAt: '2026-12-21T06:00:00.000Z'
  })
  finishFile(first.id, 'unknown', { preview: 'headers: Datum | Zeit' })
  const replaced = registerRemoteFile({
    sourceId: 99, name: 'Schlaf 2026.12.21 00.00 Health Connect.csv', remoteId: 'remote-new',
    ext: 'csv', size: 100, hash: 'sha-sleep', md5Checksum: 'md5-s',
    modifiedAt: '2026-12-21T11:00:00.000Z'
  })
  assert.equal(replaced.id, first.id)
  assert.equal(replaced.duplicate, false)
  const row = findRemoteFile(99, 'remote-new')
  assert.equal(row.id, first.id)
  assert.equal(row.status, 'pending')
  assert.equal(findRemoteFile(99, 'remote-old'), null)
})

test('a manually entered reading lands in the day and survives a Drive re-import', () => {
  const reg = registerRemoteFile({
    sourceId: 99, name: 'Gewicht 2026.12.22 Health Connect.csv', remoteId: 'remote-manual',
    ext: 'csv', size: 100, hash: 'sha-m', md5Checksum: 'md5-m',
    modifiedAt: '2026-12-22T08:00:00.000Z'
  })
  const t1 = Date.parse('2026-12-22T07:00:00Z')
  const t2 = Date.parse('2026-12-22T09:00:00Z')
  importParsed({
    uid: 'u1', source: 'drive', fileId: reg.id,
    parsed: { samples: [{ metric: 'weight', startAt: t1, endAt: t1, day: '2026-12-22', value: 115, unit: 'kg' }], workouts: [] }
  })
  insertManualSample('u1', { metric: 'weight', startAt: t2, endAt: t2, day: '2026-12-22', value: 116.2, unit: 'kg' })
  let dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-22')
  assert.equal(dm.weight_kg, 116.2)

  // The changed Drive export re-imports later: it replaces its own samples only.
  importParsed({
    uid: 'u1', source: 'drive', fileId: reg.id,
    parsed: { samples: [{ metric: 'weight', startAt: t1, endAt: t1, day: '2026-12-22', value: 114.8, unit: 'kg' }], workouts: [] }
  })
  const manual = all("SELECT value FROM samples WHERE uid = ? AND source = 'manual' AND day = ?", 'u1', '2026-12-22')
  assert.equal(manual.length, 1)
  assert.equal(manual[0].value, 116.2)
  dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-22')
  assert.equal(dm.weight_kg, 116.2)
})

test('two sources describing the same day are never summed (Huawei 10,493 + phone sensor)', () => {
  // Huawei Health via Drive: the whole-day total. The phone sensor via manual
  // readings: its own intervals for the same day, a little less complete.
  const day = '2026-12-24'
  importParsed({
    uid: 'u1', source: 'drive',
    parsed: {
      samples: [
        { metric: 'steps', startAt: Date.parse(day + 'T00:00:00Z'), endAt: Date.parse(day + 'T00:00:00Z'), day, value: 10493, unit: 'count', kind: 'total' }
      ], workouts: []
    }
  })
  importParsed({
    uid: 'u1', source: 'manual',
    parsed: {
      samples: [
        { metric: 'steps', startAt: Date.parse(day + 'T08:00:00Z'), endAt: Date.parse(day + 'T08:00:00Z'), day, value: 5000, unit: 'count', kind: 'delta' },
        { metric: 'steps', startAt: Date.parse(day + 'T18:00:00Z'), endAt: Date.parse(day + 'T18:00:00Z'), day, value: 3932, unit: 'count', kind: 'delta' }
      ], workouts: []
    }
  })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 10493, 'the primary Huawei day wins; the phone intervals are the same steps, not more')
})

test('two interval sources for one day count once, and re-syncing does not add again', () => {
  const day = '2026-12-25'
  const driveRows = [
    { metric: 'steps', startAt: Date.parse(day + 'T09:00:00Z'), endAt: Date.parse(day + 'T09:00:00Z'), day, value: 6000, unit: 'count', kind: 'delta' },
    { metric: 'steps', startAt: Date.parse(day + 'T20:00:00Z'), endAt: Date.parse(day + 'T20:00:00Z'), day, value: 4493, unit: 'count', kind: 'delta' }
  ]
  const manualRows = [
    { metric: 'steps', startAt: Date.parse(day + 'T10:00:00Z'), endAt: Date.parse(day + 'T10:00:00Z'), day, value: 8932, unit: 'count', kind: 'delta' }
  ]
  importParsed({ uid: 'u1', source: 'drive', parsed: { samples: driveRows, workouts: [] } })
  importParsed({ uid: 'u1', source: 'manual', parsed: { samples: manualRows, workouts: [] } })
  // The same sync tapped again: identical readings upsert over themselves.
  importParsed({ uid: 'u1', source: 'drive', parsed: { samples: driveRows, workouts: [] } })
  importParsed({ uid: 'u1', source: 'manual', parsed: { samples: manualRows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 10493)
  const n = get('SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND metric = ? AND day = ?', 'u1', 'steps', day).n
  assert.equal(n, 3, 're-importing the same readings adds no rows')
})

test('cumulative phone snapshots of one day are that day, not their sum', () => {
  const day = '2026-12-26'
  const rows = [3000, 7000, 10493].map((value, i) => ({
    metric: 'steps',
    startAt: Date.parse(`${day}T${12 + i}:00:00Z`),
    endAt: Date.parse(`${day}T${12 + i}:00:00Z`),
    day, value, unit: 'count'
  }))
  importParsed({ uid: 'u1', source: 'manual', parsed: { samples: rows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 10493)
})

test('one export file carrying watch minutes and phone events counts the minute stream once', () => {
  // The reported day: Huawei Health showed 10,493 steps while the import
  // summed 19,425. The file interleaves the watch's minute-aggregated
  // readings (:00 seconds) with the phone's own step events (arbitrary
  // seconds) for the same walks. The minute stream spans the day, so it is
  // the primary stream and the phone events must not add on top.
  const day = '2026-12-27'
  const rows = []
  for (let i = 0; i < 12; i++) {
    rows.push({ metric: 'steps', startAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:00Z`), endAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:00Z`), day, value: 800, unit: 'count', kind: 'delta' })
    rows.push({ metric: 'steps', startAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:27Z`), endAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:27Z`), day, value: 700, unit: 'count', kind: 'delta' })
  }
  importParsed({ uid: 'u1', source: 'drive', fileId: 771, parsed: { samples: rows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 9600, 'only the minute-aligned primary stream counts, not 9600 + 8400')
})

test('a phone-only file without an aligned stream still sums all its readings', () => {
  const day = '2026-12-28'
  const rows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((minute, i) => ({
    metric: 'steps',
    startAt: Date.parse(`${day}T10:${String(minute).padStart(2, '0')}:${String(10 + i * 3).padStart(2, '0')}Z`),
    endAt: Date.parse(`${day}T10:${String(minute).padStart(2, '0')}:${String(10 + i * 3).padStart(2, '0')}Z`),
    day, value: 100, unit: 'count', kind: 'delta'
  }))
  importParsed({ uid: 'u1', source: 'drive', fileId: 772, parsed: { samples: rows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 1200)
})

test('the two-stream shape is also read from rows imported before value_kind existed', () => {
  const day = '2026-12-29'
  const rows = []
  for (let i = 0; i < 12; i++) {
    rows.push({ metric: 'steps', startAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:00Z`), endAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:00Z`), day, value: 500, unit: 'count' })
    rows.push({ metric: 'steps', startAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:41Z`), endAt: Date.parse(`${day}T${String(8 + i).padStart(2, '0')}:00:41Z`), day, value: 450, unit: 'count' })
  }
  importParsed({ uid: 'u1', source: 'drive', fileId: 773, parsed: { samples: rows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 6000, 'kind-less rows: the minute stream alone, not 6000 + 5400')
})

test('the 2026-12-20 Health Sync shape: >200/min chunk rows are a second stream, not minutes', () => {
  // Regression (live day): one Drive file held two minute-aligned streams — sparse
  // ~250/min chunk rows (sum 5178) plus a consecutive per-minute evening stream
  // (sum 4941) and odd-second phone pairs (174). Summing the aligned rows counted
  // the day twice (10119, Huawei ~6000). Per-minute counts above 200 do not occur
  // in the normal watch stream (0 of 412 aligned rows on 18./19.12.), so when a
  // plausible per-minute stream exists, the chunk stream is the duplicate.
  const day = '2026-12-30'
  const at = (h, m, s = 0) => Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}Z`)
  const rows = []
  for (const v of [258, 250, 260, 304, 279, 265, 262, 271, 251, 279, 269, 255, 261, 274, 277, 254, 340, 269, 300]) {
    rows.push({ metric: 'steps', startAt: at(13, rows.length), endAt: at(13, rows.length), day, value: v, unit: 'count', kind: 'delta' })
  }
  for (let i = 0; i < 43; i++) {
    rows.push({ metric: 'steps', startAt: at(22, 6 + i), endAt: at(22, 6 + i), day, value: i === 0 ? 60 : i === 1 ? 62 : 112 + (i % 9), unit: 'count', kind: 'delta' })
  }
  rows.push({ metric: 'steps', startAt: at(0, 5, 34), endAt: at(0, 5, 34), day, value: 1, unit: 'count', kind: 'delta' })
  rows.push({ metric: 'steps', startAt: at(0, 5, 36), endAt: at(0, 5, 36), day, value: 4, unit: 'count', kind: 'delta' })
  importParsed({ uid: 'u1', source: 'drive', fileId: 9901, parsed: { samples: rows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  const plausibleSum = rows.filter(r => new Date(r.startAt).getUTCSeconds() === 0 && r.value < 200).reduce((a, r) => a + r.value, 0)
  assert.equal(dm.steps, plausibleSum, 'only the per-minute stream counts; chunk rows are the same steps again')
  assert.ok(dm.steps < 6000 && dm.steps > 4000, 'in the Huawei ~6000 neighbourhood, not the doubled day')
})

test('a midnight total row of a few steps does not erase the day (2026-12-19 shape)', () => {
  // Regression: parser marks a 00:00 row 'total'; a value of 21 there is that
  // minute's count, not the day total. It must not win over the interval stream.
  const day = '2026-12-31'
  const rows = [
    { metric: 'steps', startAt: Date.parse(day + 'T00:00:00Z'), endAt: Date.parse(day + 'T00:00:00Z'), day, value: 21, unit: 'count', kind: 'total' }
  ]
  for (let i = 0; i < 12; i++) {
    const t = Date.parse(`${day}T10:${String(i).padStart(2, '0')}:00Z`)
    rows.push({ metric: 'steps', startAt: t, endAt: t, day, value: 100, unit: 'count', kind: 'delta' })
  }
  importParsed({ uid: 'u1', source: 'drive', fileId: 9902, parsed: { samples: rows, workouts: [] } })
  rebuildDay('u1', day)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', day)
  assert.equal(dm.steps, 1200, 'the interval stream wins over a 21-step midnight row')
})

test('the database is keyed by uid, so a second account sees its own rows', () => {
  const n = all('SELECT day FROM daily_metrics WHERE uid = ?', 'someone-else').length
  assert.equal(n, 0)
})

test.after(() => db.close())
