/* A recovery score from four signals, each read against the person's own recent baseline rather
 * than a population table: sleep length, resting heart rate, skin temperature and training load.
 * The output carries the components, so the UI can say which one is pulling the score down
 * instead of showing a black box. Missing components are left out and the weights renormalised. */

const median = values => {
  const v = values.filter(x => Number.isFinite(x)).sort((a, b) => a - b)
  if (!v.length) return null
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}
const mean = values => {
  const v = values.filter(x => Number.isFinite(x))
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const clamp = n => Math.max(0, Math.min(100, Math.round(n)))
const dayMs = d => Date.parse(d + 'T12:00:00Z')

export function recoverySeries({ rows = [], strengthByDay = new Map(), baselineDays = 28 } = {}) {
  const days = rows.map(r => r.day)
  const source = rows.map(r => ({
    day: r.day,
    sleep: Number(r.sleep_min) > 0 ? Number(r.sleep_min) : null,
    rhr: Number(r.resting_hr) > 0 ? Number(r.resting_hr) : null,
    temp: Number.isFinite(Number(r.skin_temp_c)) && r.skin_temp_c !== null ? Number(r.skin_temp_c) : null
  }))

  // Rolling 7-day strength minutes per day, so one hard session in seven is not "load".
  const load = source.map(row => {
    let sum = 0
    for (let i = 0; i < source.length; i++) {
      const d = source[i].day
      if (dayMs(d) <= dayMs(row.day) && dayMs(row.day) - dayMs(d) < 7 * 86400000) {
        sum += strengthByDay.get(d)?.durationMin || 0
      }
    }
    return sum
  })

  return source.map((row, i) => {
    const from = Math.max(0, i - baselineDays)
    const prior = source.slice(from, i)
    const sleepBase = median(prior.map(x => x.sleep))
    const rhrBase = mean(prior.map(x => x.rhr))
    const tempBase = median(prior.map(x => x.temp))
    const loadBase = mean(load.slice(from, i))

    const parts = []
    if (row.sleep != null) {
      // Against a 7–9 h target: 8 h is 100, 6 h is 75, then proportional below — a just
      // under 5 h night (294 min) reads 61, so duration alone can never near-perfect a
      // short night. Mirrors sleepDurationScore in frontend/src/lib/health-local.js.
      const sleepScore = row.sleep >= 480 ? 100
        : row.sleep >= 360 ? 75 + (row.sleep - 360) / 120 * 25
        : row.sleep / 360 * 75
      parts.push({ key: 'sleep', weight: 0.35, score: clamp(sleepScore), value: row.sleep, baseline: sleepBase })
    }
    if (row.rhr != null && rhrBase != null) {
      parts.push({ key: 'rhr', weight: 0.2, score: clamp(100 - (row.rhr - rhrBase) * 4), value: row.rhr, baseline: Math.round(rhrBase) })
    }
    if (row.temp != null && tempBase != null) {
      parts.push({ key: 'temp', weight: 0.15, score: clamp(100 - Math.abs(row.temp - tempBase) * 40), value: row.temp, baseline: Math.round(tempBase * 100) / 100 })
    }
    if (loadBase != null && loadBase > 0) {
      const ratio = load[i] / loadBase
      parts.push({ key: 'load', weight: 0.3, score: clamp(100 - Math.max(0, ratio - 1) * 60), value: Math.round(load[i]), baseline: Math.round(loadBase) })
    }
    const weight = parts.reduce((a, p) => a + p.weight, 0)
    const score = weight > 0
      ? Math.round(parts.reduce((a, p) => a + p.score * p.weight, 0) / weight)
      : null
    const byKey = Object.fromEntries(parts.map(p => [p.key, p.score]))
    return {
      day: row.day,
      score,
      sleepScore: byKey.sleep ?? null,
      rhrScore: byKey.rhr ?? null,
      tempScore: byKey.temp ?? null,
      loadScore: byKey.load ?? null,
      load7: Math.round(load[i]),
      components: parts,
      missing: ['sleep', 'rhr', 'temp', 'load'].filter(k => byKey[k] == null)
    }
  })
}

/** The one-line reading the overview shows next to the score. */
export function recoveryVerdict(row) {
  if (!row || row.score == null) return { tone: 'muted', text: 'Not enough data for a recovery read yet.' }
  if (row.score >= 80) return { tone: 'good', text: 'Recovered well. A normal session should feel fine.' }
  if (row.score >= 60) return { tone: 'ok', text: 'Mostly recovered. Keep the plan, watch how it feels.' }
  if (row.score >= 40) return { tone: 'warn', text: 'Some strain. Consider a lighter session or more sleep.' }
  return { tone: 'bad', text: 'Running low. Rest, sleep and food matter more than another hard session today.' }
}
