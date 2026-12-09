import { parseDate } from '../util/time.js'
import { workoutFromPoints } from './track.js'
import { activityOf } from './health-csv.js'

export function parseKml(text, { tz = 'UTC', fileName = '' } = {}) {
  const whens = [...text.matchAll(/<when>([\s\S]*?)<\/when>/gi)].map(m => parseDate(m[1].trim(), tz))
  const coords = []
  for (const m of text.matchAll(/<(?:gx:coord|coord)>([\s\S]*?)<\/(?:gx:coord|coord)>/gi)) {
    const p = m[1].trim().split(/\s+/).map(Number)
    if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
      coords.push({ lon: p[0], lat: p[1], ele: Number.isFinite(p[2]) ? p[2] : null })
    }
  }
  for (const m of text.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/gi)) {
    for (const line of m[1].trim().split(/\s+/)) {
      const p = line.split(',').map(Number)
      if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
        coords.push({ lon: p[0], lat: p[1], ele: Number.isFinite(p[2]) ? p[2] : null })
      }
    }
  }
  if (!coords.length) return { kind: 'unknown', samples: [], workouts: [], preview: 'no coordinates in KML' }
  const points = coords.map((c, i) => ({
    ...c, hr: null,
    t: whens.length === coords.length ? whens[i] : null
  }))
  const times = points.map(p => p.t).filter(t => t != null)
  const workout = workoutFromPoints(points, {
    activity: activityOf(fileName),
    startAt: times[0] ?? null, endAt: times[times.length - 1] ?? null,
    fileFormat: 'kml', fileName
  })
  return { kind: 'workout', samples: [], workouts: workout ? [workout] : [] }
}
