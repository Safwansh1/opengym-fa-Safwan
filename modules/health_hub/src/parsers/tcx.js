import { parseDate } from '../util/time.js'
import { workoutFromPoints, trackStats } from './track.js'
import { activityOf } from './health-csv.js'

const first = (text, re) => {
  const m = re.exec(text)
  return m ? m[1].trim() : null
}
const tag = (chunk, name) => first(chunk, new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'))
const num = v => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const hrOf = (chunk, name) => {
  const block = tag(chunk, name)
  return block ? num(tag(block, 'Value')) : null
}

export function parseTcx(text, { tz = 'UTC', fileName = '' } = {}) {
  const blocks = [...text.matchAll(/<Activity\b([^>]*)>([\s\S]*?)<\/Activity>/gi)]
  if (!blocks.length) return { kind: 'unknown', samples: [], workouts: [], preview: 'no <Activity> in TCX' }
  const workouts = []
  for (const [, attrs, body] of blocks) {
    const sport = (/Sport\s*=\s*["']([^"']+)/i.exec(attrs) || [])[1] || fileName
    const points = []
    for (const m of body.matchAll(/<Trackpoint>([\s\S]*?)<\/Trackpoint>/gi)) {
      const chunk = m[1]
      const lat = num(tag(chunk, 'LatitudeDegrees'))
      const lon = num(tag(chunk, 'LongitudeDegrees'))
      const time = tag(chunk, 'Time')
      points.push({
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
        ele: num(tag(chunk, 'AltitudeMeters')),
        hr: hrOf(chunk, 'HeartRateBpm'),
        t: time ? parseDate(time, tz) : null
      })
    }
    const firstTime = points.find(p => p.t != null)?.t
    const lapStart = body.match(/<Lap\b[^>]*StartTime\s*=\s*["']([^"']+)/i)
    const start = firstTime ?? (lapStart ? parseDate(lapStart[1], tz) : null)
    const totalTime = num(tag(body, 'TotalTimeSeconds'))
    const distance = num(tag(body, 'DistanceMeters'))
    const calories = num(tag(body, 'Calories'))
    const stat = trackStats(points)
    if (start == null) continue
    const duration = totalTime ?? (points.length ? (points[points.length - 1].t - start) / 1000 : null)
    const end = duration != null ? start + duration * 1000 : null
    workouts.push({
      externalId: `act-${activityOf(sport)}-${Math.floor(start / 60000)}`,
      activity: activityOf(sport), startAt: start, endAt: end,
      durationS: duration != null ? Math.round(duration) : null,
      distanceM: distance ?? stat.distanceM,
      calories, avgHr: hrOf(body, 'AverageHeartRateBpm') ?? stat.avgHr,
      maxHr: hrOf(body, 'MaximumHeartRateBpm') ?? stat.maxHr,
      paceSPerKm: duration > 0 && (distance ?? stat.distanceM) > 0
        ? duration / ((distance ?? stat.distanceM) / 1000) : null,
      cadence: null, elevationGainM: stat.elevationGainM,
      fileFormat: 'tcx', fileName,
      points: points.filter(p => p.lat != null && p.lon != null)
    })
  }
  return { kind: 'workout', samples: [], workouts }
}
