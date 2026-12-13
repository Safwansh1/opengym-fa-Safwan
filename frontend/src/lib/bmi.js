/* WHO body-mass index arithmetic, pure and testable.
 *
 * BMI = weight (kg) / height (m)^2. The stages are the WHO cut points, not a judgement: the
 * same number means something different for a muscular person, so the UI always shows the
 * stage and the personal healthy weight range next to it.
 *
 * The matrix covers the adult WHO reference range 1.50 m to 2.00 m and 45 kg to 130 kg in
 * whole centimetres and 5 kg columns; the row and the nearest column of the own body are
 * highlighted, so a glance places the reading.
 */

export const WHO_STAGES = [
  { id: 'under', label: 'Untergewicht', short: 'Untergewicht', min: 0, max: 18.5, color: '#38bdf8', tint: '#38bdf81f' },
  { id: 'normal', label: 'Normalgewicht', short: 'Normal', min: 18.5, max: 25, color: '#34d399', tint: '#34d3991f' },
  { id: 'pre', label: 'Präadipositas (Übergewicht)', short: 'Präadipositas', min: 25, max: 30, color: '#fbbf24', tint: '#fbbf241f' },
  { id: 'adip1', label: 'Adipositas Grad I', short: 'Adipositas I', min: 30, max: 35, color: '#fb923c', tint: '#fb923c1f' },
  { id: 'adip2', label: 'Adipositas Grad II', short: 'Adipositas II', min: 35, max: 40, color: '#f87171', tint: '#f871711f' },
  { id: 'adip3', label: 'Adipositas Grad III', short: 'Adipositas III', min: 40, max: Infinity, color: '#dc2626', tint: '#dc26261f' }
]

const round = (n, digits = 1) => {
  const f = 10 ** digits
  return Math.round(n * f) / f
}
const positive = n => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : 0)

/** The BMI of a weight and height, one decimal, or null when an input is missing. */
export function bmiFor(weightKg, heightCm) {
  const w = positive(weightKg)
  const h = positive(heightCm) / 100
  if (!w || !h) return null
  return round(w / (h * h), 1)
}

/** The WHO stage a BMI falls into, or null. 18.5 belongs to Normalgewicht, 25 to Präadipositas. */
export function whoStage(bmi) {
  const value = Number(bmi)
  if (!Number.isFinite(value) || value <= 0) return null
  return WHO_STAGES.find(s => value >= s.min && value < s.max) || WHO_STAGES[WHO_STAGES.length - 1]
}

/** The personal healthy weight range (BMI 18.5 to 24.9) for a height, in kg. */
export function healthyWeightRange(heightCm) {
  const h = positive(heightCm) / 100
  if (!h) return null
  return { minKg: round(18.5 * h * h, 1), maxKg: round(24.9 * h * h, 1) }
}

const span = (from, to, step) => {
  const out = []
  for (let v = from; v <= to + 1e-9; v += step) out.push(round(v, 1))
  return out
}

/** Rows of heights with their weight columns, each cell carrying its BMI and WHO stage. */
export function bmiMatrix({
  heightFrom = 150, heightTo = 200, heightStep = 1,
  weightFrom = 45, weightTo = 130, weightStep = 5
} = {}) {
  const heights = span(heightFrom, heightTo, heightStep)
  const weights = span(weightFrom, weightTo, weightStep)
  const rows = heights.map(height => ({
    height,
    cells: weights.map(weight => {
      const bmi = bmiFor(weight, height)
      return { weight, bmi, stage: whoStage(bmi) }
    })
  }))
  return { heights, weights, rows }
}

/** The own row and the nearest weight column for the matrix highlight. */
export function ownCell(heightCm, weightKg, { weightStep = 5, weightFrom = 45 } = {}) {
  const h = positive(heightCm)
  const w = positive(weightKg)
  if (!h || !w) return null
  return {
    height: Math.round(h),
    weight: round(weightFrom + Math.round((w - weightFrom) / weightStep) * weightStep, 1)
  }
}
