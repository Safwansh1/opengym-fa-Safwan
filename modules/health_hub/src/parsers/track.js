/* Shared maths for the XML track formats (GPX, TCX, KML). */

const R = 6371000
const rad = d => d * Math.PI / 180

export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function trackStats(points) {
  let dist = 0, gain = 0
  for (let i = 1; i < points.length; i++) {
    dist += haversine(points[i - 1], points[i])
    if (points[i].ele != null && points[i - 1].ele != null) {
      const d = points[i].ele - points[i - 1].ele
      if (d > 0) gain += d
    }
  }
  const hrs = points.map(p => p.hr).filter(v => Number.isFinite(v))
  return {
    distanceM: dist || null,
    elevationGainM: gain || null,
    avgHr: hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null,
    maxHr: hrs.length ? Math.max(...hrs) : null
  }
}

/** A workout-shaped object the importer understands, from parsed track points. */
export function workoutFromPoints(points, { activity = 'other', startAt, endAt, fileFormat, fileName = '' }) {
  const stats = trackStats(points)
  const start = startAt ?? (points.find(p => p.t != null)?.t)
  if (start == null) return null
  const end = endAt ?? (points.length && points[points.length - 1].t != null ? points[points.length - 1].t : null)
  const durationS = end != null ? Math.max(0, Math.round((end - start) / 1000)) : null
  const paceSPerKm = durationS > 0 && stats.distanceM > 0 ? durationS / (stats.distanceM / 1000) : null
  return {
    externalId: `act-${activity}-${Math.floor(start / 60000)}`,
    activity, startAt: start, endAt: end || null,
    durationS, distanceM: stats.distanceM, calories: null,
    avgHr: stats.avgHr, maxHr: stats.maxHr, paceSPerKm,
    cadence: null, elevationGainM: stats.elevationGainM,
    fileFormat, fileName,
    points: points.filter(p => p.lat != null && p.lon != null)
  }
}
