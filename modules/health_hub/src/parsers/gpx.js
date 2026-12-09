import { parseDate } from '../util/time.js'
import { workoutFromPoints } from './track.js'
import { activityOf } from './health-csv.js'

const tag = (chunk, names) => {
  for (const n of names) {
    const m = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i').exec(chunk)
    if (m) return m[1].trim()
  }
  return null
}
const numOr = v => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function parseGpx(text, { tz = 'UTC', fileName = '' } = {}) {
  const points = []
  const re = /<(trkpt|rtept|wpt)\b([^>]*)>([\s\S]*?)<\/\1>/gi
  let m
  while ((m = re.exec(text))) {
    const lat = Number((/lat\s*=\s*["']([^"']+)/i.exec(m[2]) || [])[1])
    const lon = Number((/lon\s*=\s*["']([^"']+)/i.exec(m[2]) || [])[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
    const body = m[3]
    const time = tag(body, ['time'])
    const ele = tag(body, ['ele', 'elevation'])
    const hr = tag(body, ['gpxtpx:hr', 'ns3:hr', 'hr', 'heartrate'])
    points.push({
      lat, lon,
      ele: numOr(ele),
      hr: numOr(hr),
      t: time ? parseDate(time, tz) : null
    })
  }
  if (!points.length) return { kind: 'unknown', samples: [], workouts: [], preview: 'no track points in GPX' }
  const first = points.find(p => p.t != null)?.t
  const last = [...points].reverse().find(p => p.t != null)?.t
  const workout = workoutFromPoints(points, {
    activity: activityOf(fileName), startAt: first, endAt: last,
    fileFormat: 'gpx', fileName
  })
  return { kind: 'workout', samples: [], workouts: workout ? [workout] : [] }
}
