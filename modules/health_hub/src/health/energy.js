/* The calorie and macro engine, as pure functions so the arithmetic is testable without a
 * database. BMR is Mifflin-St Jeor from the profile and the newest weight. Total daily energy is
 * the BMR floor (thermic effect + ordinary movement) plus the day's measured active energy; when
 * Huawei's active-energy total is present it already includes its own workouts and is used as is,
 * and only openGym strength work is added on top, because Huawei does not see it. That is what
 * keeps a run from being counted twice. */

export const FOCI = {
  cut: { id: 'cut', label: 'Fat loss', deltaPct: -0.15, rateKgWeek: -0.5, proteinPerKg: 2.1, fatPerKg: 0.8 },
  maintain: { id: 'maintain', label: 'Health maintenance', deltaPct: 0, rateKgWeek: 0, proteinPerKg: 1.7, fatPerKg: 0.9 },
  bulk: { id: 'bulk', label: 'Muscle gain', deltaPct: 0.1, rateKgWeek: 0.25, proteinPerKg: 1.9, fatPerKg: 0.9 }
}

export const focusOf = id => FOCI[id] || FOCI.maintain

export function ageFromBirthYear(birthYear, now = new Date()) {
  const y = Number(birthYear)
  if (!(y > 1900) || y > now.getFullYear()) return null
  return now.getFullYear() - y
}

/** Mifflin-St Jeor. Sex unknown uses the midpoint of the male and female constants. */
export function bmrMifflin({ sex, age, heightCm, weightKg }) {
  const w = Number(weightKg), h = Number(heightCm), a = Number(age)
  if (!(w > 0) || !(h > 0) || !(a > 0)) return null
  const base = 10 * w + 6.25 * h - 5 * a
  if (sex === 'female') return base - 161
  if (sex === 'male') return base + 5
  return base - 78
}

/** Walking energy from steps: stride ~0.415 of height, net walking ~0.53 kcal/kg/km. */
export function stepsKcal(steps, { heightCm, weightKg } = {}) {
  const n = Number(steps)
  if (!(n > 0)) return 0
  const h = Number(heightCm) > 0 ? Number(heightCm) : 170
  const w = Number(weightKg) > 0 ? Number(weightKg) : 75
  const km = (n * (h * 0.415 / 100)) / 1000
  return Math.round(km * w * 0.53)
}

/** Strength work at MET 5, from the session minutes openGym logged. */
export function strengthKcal(sessions, weightKg) {
  const w = Number(weightKg) > 0 ? Number(weightKg) : 75
  let total = 0
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const min = Number(s.durationMin)
    if (min > 0) total += 5.0 * 3.5 * w / 200 * Math.min(min, 360)
  }
  return Math.round(total)
}

export function energyModel({ profile, weightKg, daily, importedWorkouts = [], strengthSessions = [], tdeeOverride = null }) {
  const age = ageFromBirthYear(profile?.birthYear)
  const bmr = bmrMifflin({ sex: profile?.sex, age, heightCm: profile?.heightCm, weightKg })
  const base = bmr != null ? Math.round(bmr * 1.15) : null
  const steps = Number(daily?.steps) || 0
  const measured = Number(daily?.active_kcal) || 0
  const fromSteps = stepsKcal(steps, { heightCm: profile?.heightCm, weightKg })
  const fromWorkouts = (importedWorkouts || []).reduce((sum, w) => sum + (Number(w.calories) || 0), 0)
  const lifting = strengthKcal(strengthSessions, weightKg)
  const notes = []

  let active, model
  if (measured > 0) {
    active = measured
    model = 'measured'
    notes.push('Active energy comes from Huawei. Imported workouts are inside it, so they are not added again.')
  } else if (steps > 0 || fromWorkouts > 0) {
    active = fromSteps + fromWorkouts
    model = 'estimated'
    notes.push('No Huawei active-energy total for this day, so steps and imported workouts are estimated.')
  } else {
    active = 0
    model = 'missing'
    notes.push('No activity data for this day; the goal uses the BMR floor only.')
  }
  if (lifting > 0) notes.push('openGym strength work is added on top: Huawei does not record it.')

  const computed = base != null ? Math.round(base + active + lifting) : null
  const tdee = Number(tdeeOverride) > 0 ? Math.round(Number(tdeeOverride)) : computed
  return {
    age, weightKg: weightKg ?? null,
    bmr: bmr != null ? Math.round(bmr) : null,
    base,
    steps, stepsKcal: fromSteps,
    importedKcal: Math.round(fromWorkouts),
    strengthKcal: lifting,
    activeKcal: Math.round(active),
    tdee,
    tdeeComputed: computed,
    override: Number(tdeeOverride) > 0 ? Math.round(Number(tdeeOverride)) : null,
    model,
    notes
  }
}

/** The daily intake and macro split for a focus, with a floor it will not go below. */
export function recommend({ energy, goals, weightKg, sex }) {
  const focus = focusOf(goals?.focus)
  const tdee = Number(energy?.tdee)
  if (!(tdee > 0)) {
    return { focus, kcal: null, protein_g: null, fat_g: null, carbs_g: null, deficit: null, rateKgWeek: null, notes: ['Not enough data for a target.'] }
  }
  const w = Number(weightKg) > 0 ? Number(weightKg) : 75
  const rawRate = goals?.targetRateKgWeek
  const rate = rawRate === null || rawRate === undefined || rawRate === '' ? null : Number(rawRate)
  const kgWeek = Number.isFinite(rate) ? rate : focus.rateKgWeek
  let delta = kgWeek * 7700 / 7
  const cap = Math.abs(focus.deltaPct) * tdee
  if (focus.deltaPct === 0) delta = 0
  else delta = Math.max(-cap, Math.min(cap, delta))

  const floor = Math.max(0.8 * (Number(energy?.bmr) || 0), sex === 'female' ? 1200 : 1500)
  let intake = tdee + delta
  const notes = []
  if (intake < floor) {
    intake = floor
    notes.push(`Raised to the safety floor of ${Math.round(floor)} kcal.`)
  }

  const perKg = Number(goals?.proteinPerKg) > 0 ? Number(goals.proteinPerKg) : focus.proteinPerKg
  let protein = perKg * w
  let fat = focus.fatPerKg * w
  let carbs = (intake - protein * 4 - fat * 9) / 4
  if (carbs < 0) {
    fat = Math.max(0.5 * w, (intake - protein * 4) / 9)
    carbs = Math.max(0, (intake - protein * 4 - fat * 9) / 4)
    notes.push('Fat was reduced to keep the protein target inside the calorie goal.')
  }
  return {
    focus,
    kcal: Math.round(intake),
    protein_g: Math.round(protein),
    fat_g: Math.round(fat),
    carbs_g: Math.round(carbs),
    deficit: Math.round(intake - tdee),
    rateKgWeek: Math.round((intake - tdee) * 7 / 7700 * 100) / 100,
    floor: Math.round(floor),
    notes
  }
}

/**
 * A measured TDEE from what was eaten and how the weight moved, once there is enough of both:
 * at least 10 intake days and 3 weigh-ins in a 14-day window. Null otherwise, so the UI can say
 * the model is not ready instead of inventing a number.
 */
export function adaptiveTdee({ rows = [], weights = [], windowDays = 14 } = {}) {
  const intake = rows.filter(r => Number(r.kcal_in) > 0).slice(-windowDays)
  const pts = weights.filter(w => Number(w.w) > 0 && typeof w.d === 'string').slice(-windowDays)
  if (intake.length < 10 || pts.length < 3) return null
  const byDay = new Map()
  for (const r of intake) byDay.set(r.day, Number(r.kcal_in))
  const avgIntake = [...byDay.values()].reduce((a, b) => a + b, 0) / byDay.size
  const first = pts[0], last = pts[pts.length - 1]
  const days = Math.max(1, (Date.parse(last.d + 'T12:00:00Z') - Date.parse(first.d + 'T12:00:00Z')) / 86400000)
  const deltaKg = Number(last.w) - Number(first.w)
  const tdee = avgIntake - (deltaKg * 7700 / days)
  if (!(tdee > 800) || !(tdee < 8000)) return null
  return {
    tdee: Math.round(tdee), avgIntake: Math.round(avgIntake),
    deltaKg: Math.round(deltaKg * 100) / 100, days: Math.round(days), samples: byDay.size
  }
}
