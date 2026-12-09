import test from 'node:test'
import assert from 'node:assert/strict'
import { parseGpx } from '../src/parsers/gpx.js'
import { parseTcx } from '../src/parsers/tcx.js'

test('a GPX track becomes one workout with a distance and an end time', () => {
  const gpx = `<?xml version="1.0"?>
<gpx><trk><trkseg>
<trkpt lat="52.5000" lon="13.4000"><ele>30</ele><time>2026-12-01T07:30:00Z</time></trkpt>
<trkpt lat="52.5010" lon="13.4010"><ele>31</ele><time>2026-12-01T07:31:00Z</time></trkpt>
<trkpt lat="52.5020" lon="13.4020"><ele>32</ele><time>2026-12-01T07:32:00Z</time></trkpt>
</trkseg></trk></gpx>`
  const out = parseGpx(gpx, { tz: 'UTC', fileName: 'morning-run.gpx' })
  assert.equal(out.workouts.length, 1)
  const w = out.workouts[0]
  assert.equal(w.fileFormat, 'gpx')
  assert.equal(w.activity, 'run')
  assert.equal(w.durationS, 120)
  assert.ok(w.distanceM > 100)
  assert.equal(w.points.length, 3)
})

test('a TCX activity keeps its sport, totals and heart rate', () => {
  const tcx = `<?xml version="1.0"?>
<TrainingCenterDatabase><Activities><Activity Sport="Running">
<Lap StartTime="2026-12-01T07:30:00Z">
<TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>5000</DistanceMeters><Calories>350</Calories>
<AverageHeartRateBpm><Value>150</Value></AverageHeartRateBpm>
<MaximumHeartRateBpm><Value>172</Value></MaximumHeartRateBpm>
<Track><Trackpoint><Time>2026-12-01T07:30:00Z</Time>
<Position><LatitudeDegrees>52.5</LatitudeDegrees><LongitudeDegrees>13.4</LongitudeDegrees></Position>
<AltitudeMeters>30</AltitudeMeters><HeartRateBpm><Value>120</Value></HeartRateBpm>
</Trackpoint></Track>
</Lap></Activity></Activities></TrainingCenterDatabase>`
  const out = parseTcx(tcx, { tz: 'UTC', fileName: 'run.tcx' })
  assert.equal(out.workouts.length, 1)
  const w = out.workouts[0]
  assert.equal(w.activity, 'run')
  assert.equal(w.durationS, 1800)
  assert.equal(w.distanceM, 5000)
  assert.equal(w.calories, 350)
  assert.equal(w.avgHr, 150)
  assert.equal(w.maxHr, 172)
})

test('an unreadable XML file is a diagnostic, not a crash', () => {
  const out = parseGpx('<not-gpx/>', { tz: 'UTC' })
  assert.equal(out.kind, 'unknown')
  assert.equal(out.workouts.length, 0)
})
