/* FIT is a binary format, so it is the one place the module leans on a small parser package
 * (fit-file-parser, MIT). It is loaded lazily: an installation that never imports a FIT file
 * still boots, and the status endpoint says whether the parser is available. */
import { parseDate } from '../util/time.js'

const SPORTS = {
  1: 'run', 2: 'ride', 5: 'swim', 10: 'strength', 11: 'walk', 17: 'walk',
  21: 'ride', 36: 'other'
}

function toMs(value, tz) {
  if (value == null) return null
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value > 1e12 ? value : value > 1e9 ? value * 1000 : null
  return parseDate(String(value), tz)
}

function sportOf(value) {
  if (typeof value === 'number') return SPORTS[value] || 'other'
  const s = String(value || '').toLowerCase()
  if (/run|treadmill/.test(s)) return 'run'
  if (/cycl|bik|ride/.test(s)) return 'ride'
  if (/swim/.test(s)) return 'swim'
  if (/train|strength|weight/.test(s)) return 'strength'
  if (/walk|hike/.test(s)) return 'walk'
  return 'other'
}

export async function parseFit(buffer, { tz = 'UTC', fileName = '' } = {}) {
  let mod
  try {
    mod = await import('fit-file-parser')
  } catch {
    return { kind: 'unknown', samples: [], workouts: [], preview: 'fit-file-parser is not installed' }
  }
  const FitParser = mod.default || mod
  const parser = new FitParser({
    force: true, mode: 'cascade',
    speedUnit: 'm/s', lengthUnit: 'm', temperatureUnit: 'celsius', elapsedRecordField: true
  })
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  const data = await new Promise((resolve, reject) => {
    try {
      parser.parse(arrayBuffer, (err, parsed) => (err ? reject(err) : resolve(parsed)))
    } catch (err) { reject(err) }
  })

  const sessions = data?.sessions || data?.activity?.sessions || []
  const records = data?.records || data?.activity?.records || []
  if (!sessions.length && !records.length) {
    return { kind: 'unknown', samples: [], workouts: [], preview: 'FIT file carries no sessions or records' }
  }

  const workouts = []
  const list = sessions.length ? sessions : [null]
  for (const session of list) {
    const sessionStart = session ? toMs(session.start_time, tz) : null
    const sessionEnd = session ? toMs(session.timestamp, tz) : null
    const own = records.filter(r => {
      const t = toMs(r.timestamp, tz)
      if (t == null) return false
      if (sessionStart == null) return true
      const end = sessionEnd ?? (sessionStart + ((Number(session.total_elapsed_time) || 0) * 1000))
      return t >= sessionStart - 60000 && t <= end + 60000
    })
    const start = sessionStart ?? (own.length ? toMs(own[0].timestamp, tz) : null)
    if (start == null) continue
    const duration = Number(session?.total_elapsed_time ?? session?.total_timer_time) ||
      (own.length ? (toMs(own[own.length - 1].timestamp, tz) - start) / 1000 : null)
    const end = sessionEnd ?? (duration != null ? start + duration * 1000 : null)
    const distance = Number(session?.total_distance) || null
    const calories = Number(session?.total_calories) || null
    const points = own.map(r => ({
      t: toMs(r.timestamp, tz),
      hr: Number.isFinite(Number(r.heart_rate)) ? Number(r.heart_rate) : null,
      lat: Number.isFinite(Number(r.position_lat)) ? Number(r.position_lat) : null,
      lon: Number.isFinite(Number(r.position_long)) ? Number(r.position_long) : null,
      ele: Number.isFinite(Number(r.altitude)) ? Number(r.altitude) : null,
      cadence: Number.isFinite(Number(r.cadence)) ? Number(r.cadence) : null,
      speed: Number.isFinite(Number(r.speed)) ? Number(r.speed) : null
    }))
    const act = sportOf(session?.sport ?? fileName)
    workouts.push({
      externalId: `act-${act}-${Math.floor(start / 60000)}`,
      activity: act, startAt: start, endAt: end,
      durationS: duration != null ? Math.round(duration) : null,
      distanceM: distance, calories,
      avgHr: Number(session?.avg_heart_rate) || null,
      maxHr: Number(session?.max_heart_rate) || null,
      paceSPerKm: duration > 0 && distance > 0 ? duration / (distance / 1000) : null,
      cadence: Number(session?.avg_cadence) || null,
      elevationGainM: Number(session?.total_ascent) || null,
      fileFormat: 'fit', fileName,
      points: points.filter(p => p.t != null)
    })
  }
  return { kind: 'workout', samples: [], workouts }
}
