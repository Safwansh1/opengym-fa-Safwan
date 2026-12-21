// The on-phone stress estimate (Phase: Stress & Emotion dual view): a 0-100 score
// from this phone's own HRV and heart-rate readings, each against the person's own
// trailing 14-day baseline. It is a derived display value with source 'estimated' —
// it is never written into the imported stress samples and can never overwrite a
// real Huawei/manual value, which the UI shows next to it under source 'huawei'.
// No HRV that day? The resting/average pulse deviation alone carries the estimate.

const num = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** The band names the imported stress display already uses (same thresholds). */
export function stressBand(v) {
  const n = num(v)
  if (n == null) return null
  return n < 25 ? 'Niedrig' : n < 50 ? 'Normal' : n < 75 ? 'Mittel' : 'Hoch'
}

// Baseline = mean of the up-to-14 preceding days that carry the measure (needs 3+).
function baselineOf(rows, idx, key) {
  const vals = []
  for (let i = Math.max(0, idx - 14); i < idx; i++) {
    const v = num(rows[i]?.[key])
    if (v != null) vals.push(v)
  }
  return vals.length >= 3 ? vals.reduce((a, b) => a + b, 0) / vals.length : null
}

/**
 * One estimate per input day: { day, value (0-100 | null), band, source:'estimated' }.
 * Neutral (exactly at baseline) is 35 — the middle of the Normal band. HRV weighs
 * most (a halved HRV is the strongest stress signal here), then resting pulse
 * (5 points per bpm over baseline), then average pulse (2.5 per bpm) when resting
 * pulse is missing. Pure: inputs are never mutated.
 */
export function estimateStressSeries(days = []) {
  const rows = (Array.isArray(days) ? days : [])
    .filter(r => r && typeof r.day === 'string')
    .slice()
    .sort((a, b) => a.day.localeCompare(b.day))
  return rows.map((r, i) => {
    const comps = []
    const hrv = num(r.hrv), baseHrv = baselineOf(rows, i, 'hrv')
    if (hrv != null && baseHrv) comps.push({ w: 0.5, dev: clamp((1 - hrv / baseHrv) * 100, -60, 100) })
    const rhr = num(r.restingHr), baseRhr = baselineOf(rows, i, 'restingHr')
    if (rhr != null && baseRhr != null) {
      comps.push({ w: 0.35, dev: clamp((rhr - baseRhr) * 5, -60, 100) })
    } else {
      const hr = num(r.hrAvg), baseHr = baselineOf(rows, i, 'hrAvg')
      if (hr != null && baseHr != null) comps.push({ w: 0.35, dev: clamp((hr - baseHr) * 2.5, -60, 100) })
    }
    if (!comps.length) return { day: r.day, value: null, band: null, source: 'estimated' }
    const dev = comps.reduce((a, c) => a + c.w * c.dev, 0) / comps.reduce((a, c) => a + c.w, 0)
    const value = clamp(Math.round(35 + dev), 0, 100)
    return { day: r.day, value, band: stressBand(value), source: 'estimated' }
  })
}
