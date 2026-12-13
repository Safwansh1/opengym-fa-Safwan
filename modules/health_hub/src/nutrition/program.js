/* The AI program builder: one complete training week, a nutrition and steps plan and the
 * prognosis, from the data snapshot in context.js.
 *
 * The rules half is pure and always produces something usable, so the studio works without an
 * external key (and when the provider fails, its answer is replaced, never half-saved). With a
 * key configured, the model gets the anonymised snapshot and the same JSON shape; the rules
 * fill any part it left out. Applying writes only what the module owns (nutrition targets,
 * steps goal, the report); the training routines are written into the core by the frontend,
 * which has the exercise catalogue. */
import { get, run, nowIso } from '../db.js'
import { weekStartOf } from './calc.js'
import { callProvider, parseAiJson } from './ai.js'
import { saveSettings } from './store.js'
import { saveHealthGoals } from '../health/planning.js'
import { RECIPES } from './data.js'
import { filterRecipes, recipeNutrition, scaledIngredients } from './calc.js'
import { prognosis } from './onboarding.js'

const round25 = v => Math.max(0, Math.round(Number(v) / 2.5) * 2.5)
const addDaysTo = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/* Exercises by role. The names are exact entries of openGym's own catalogue, so the frontend
 * can resolve them to real exercise ids without fuzzy matching. `base` is a share of body
 * weight for the starting load; bodyweight drills carry none. */
export const LIB = {
  squat: { name: 'barbell full squat', base: 0.75, group: 'Beine' },
  hinge: { name: 'barbell romanian deadlift', base: 0.55, group: 'Beine' },
  deadlift: { name: 'barbell deadlift', base: 0.9, group: 'Rücken' },
  bench: { name: 'barbell bench press', base: 0.5, group: 'Brust' },
  incline: { name: 'barbell incline bench press', base: 0.4, group: 'Brust' },
  row: { name: 'cable seated row', base: 0.35, group: 'Rücken' },
  pulldown: { name: 'cable wide grip lat pulldown', base: 0.35, group: 'Rücken' },
  ohp: { name: 'lever shoulder press', base: 0.25, group: 'Schultern' },
  lateral: { name: 'dumbbell lateral raise', base: 0.08, group: 'Schultern' },
  curl: { name: 'dumbbell biceps curl', base: 0.1, group: 'Arme' },
  pushdown: { name: 'cable triceps pushdown (v bar)', base: 0.2, group: 'Arme' },
  legpress: { name: 'sled 45° leg press', base: 1.0, group: 'Beine' },
  legext: { name: 'lever leg extension', base: 0.3, group: 'Beine' },
  legcurl: { name: 'lever seated leg curl', base: 0.25, group: 'Beine' },
  hip: { name: 'barbell hip thrust', base: 0.7, group: 'Beine' },
  calf: { name: 'standing calf raise', base: 0.5, group: 'Beine' },
  plank: { name: 'front plank', base: 0, group: 'Core', time: true },
  pushup: { name: 'push-up', base: 0, group: 'Brust', reps: [8, 15] },
  pullup: { name: 'pull-up', base: 0, group: 'Rücken', reps: [4, 8] },
  bike: { name: 'air bike', base: 0, group: 'Cardio', cardio: true }
}

const DAY_TEMPLATES = {
  beginner: [
    { weekday: 1, name: 'Ganzkörper A', roles: ['squat', 'bench', 'row', 'plank'] },
    { weekday: 3, name: 'Ganzkörper B', roles: ['hinge', 'ohp', 'pulldown', 'curl'] },
    { weekday: 5, name: 'Ganzkörper C', roles: ['legpress', 'incline', 'row', 'pushdown'] }
  ],
  intermediate: [
    { weekday: 1, name: 'Oberkörper A', roles: ['bench', 'row', 'ohp', 'lateral', 'pushdown'] },
    { weekday: 2, name: 'Unterkörper A', roles: ['squat', 'hinge', 'legext', 'legcurl', 'calf'] },
    { weekday: 4, name: 'Oberkörper B', roles: ['incline', 'pulldown', 'ohp', 'curl'] },
    { weekday: 5, name: 'Unterkörper B', roles: ['deadlift', 'legpress', 'hip', 'plank'] }
  ],
  active: [
    { weekday: 1, name: 'Push', roles: ['bench', 'ohp', 'incline', 'lateral', 'pushdown'] },
    { weekday: 2, name: 'Pull', roles: ['deadlift', 'row', 'pulldown', 'curl', 'plank'] },
    { weekday: 4, name: 'Legs', roles: ['squat', 'hinge', 'legpress', 'legcurl', 'calf'] },
    { weekday: 5, name: 'Upper', roles: ['bench', 'row', 'ohp', 'pullup', 'pushup'] }
  ]
}

const daysFor = choices => (choices.sportLevel === 'none' || choices.mobility === 'beginner' ? 'beginner'
  : choices.sportLevel === 'active' ? 'active' : 'intermediate')

function exerciseOf(role, { weightKg, level, weeks }) {
  const lib = LIB[role]
  if (!lib) return null
  if (lib.cardio) return { name: lib.name, group: lib.group, sets: 1, reps: 12, unit: 'min', startWeightKg: 0, progression: '5 Min locker nach jedem Training' }
  if (lib.time) return { name: lib.name, group: lib.group, sets: 3, reps: 30, unit: 's', startWeightKg: 0, progression: level === 'beginner' ? 'jede Woche +10 s' : 'jede 2. Woche +10 s' }
  if (lib.base === 0) {
    const [lo, hi] = lib.reps || [8, 12]
    return { name: lib.name, group: lib.group, sets: 3, reps: hi, unit: 'reps', startWeightKg: 0, progression: `erst ${hi} Wiederholungen sauber, dann ${lo} mit Zusatzgewicht` }
  }
  const factor = level === 'beginner' ? 0.7 : level === 'active' ? 1.05 : 0.9
  const start = round25(weightKg * lib.base * factor)
  const lower = ['squat', 'hinge', 'deadlift', 'legpress', 'hip'].includes(role)
  return {
    name: lib.name, group: lib.group, sets: lower ? 4 : 3, reps: 8, unit: 'reps',
    startWeightKg: start,
    progression: level === 'beginner'
      ? (lower ? 'alle 2 Wochen +5 kg, erst wenn 3×10 sauber klappt' : 'alle 2 Wochen +2,5 kg, erst wenn 3×12 sauber klappt')
      : 'letzte Woche im Bereich +2,5 kg (Beine +5 kg), dann zurück auf 8 Wiederholungen',
    weeks: weeks
  }
}

function stepsGoalOf(ctx, choices) {
  const current = Number(ctx?.health?.steps?.month) || 0
  const base = Math.max(6000, Math.round((current * 1.1 + 750) / 500) * 500)
  const cap = choices.sportLevel === 'none' ? 9000 : choices.sportLevel === 'active' ? 12000 : 10500
  return Math.min(cap, base)
}

/** The rule-based program: always complete, no network. */
export function buildRuleProgram(ctx = {}, choices = {}) {
  const weightKg = Number(ctx?.body?.weightKg) > 0 ? Number(ctx.body.weightKg) : 80
  const level = daysFor(choices)
  const today = new Date(ctx?.day || Date.now())
  const todayWeekday = ((today.getDay() + 6) % 7) + 1 // Monday = 1
  const days = DAY_TEMPLATES[level].map(d => ({
    weekday: d.weekday,
    name: d.name,
    focus: d.roles.map(r => LIB[r]?.group).filter((g, i, a) => g && a.indexOf(g) === i).join(' · '),
    exercises: d.roles.map(r => exerciseOf(r, { weightKg, level, weeks: choices.periodWeeks })).filter(Boolean)
  }))
  // The first training day is the next one on the calendar, so the plan starts where the week is.
  const startWeekday = todayWeekday
  const first = days.map(d => d.weekday).sort((a, b) => ((a - startWeekday + 7) % 7 || 7) - ((b - startWeekday + 7) % 7 || 7))[0]

  const bmr = Number(ctx?.body?.bmr) || Math.round(10 * weightKg + 6.25 * (Number(ctx?.body?.heightCm) || 175) - 5 * (Number(ctx?.body?.age) || 30) - 78)
  const tdee = Number(ctx?.body?.tdee) || Math.round(bmr * 1.45)
  const rate = Math.max(0.5, Math.min(2, Number(choices.rateKgWeek) || 0.5))
  const direction = choices.goal === 'bulk' ? 1 : choices.goal === 'wellbeing' ? 0 : -1
  const floor = Math.max(1200, Math.round(bmr * 0.85))
  const kcal = Math.max(floor, Math.round(tdee + direction * rate * 7700 / 7))
  const protein = Math.round((choices.goal === 'cut' ? 2.0 : 1.8) * weightKg)
  const fat = Math.round(0.9 * weightKg)
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
  const stepsGoal = stepsGoalOf(ctx, choices)

  const mode = ['both', 'training', 'nutrition'].includes(choices.mode) ? choices.mode : 'both'
  const goalForRecipes = choices.goal === 'bulk' ? 'bulk' : choices.goal === 'wellbeing' ? 'wellbeing' : choices.goal === 'recomp' ? 'recomp' : 'cut'
  const allowed = filterRecipes(RECIPES, {
    exclusions: choices.exclusions || [], customExclusions: choices.customExclusions || [], goal: goalForRecipes
  })
  const anyGoal = allowed.length ? allowed : filterRecipes(RECIPES, {
    exclusions: choices.exclusions || [], customExclusions: choices.customExclusions || []
  })
  const recipes = anyGoal.slice(0, 3).map(r => ({ id: r.id, title: r.title }))

  const prog = prognosis({
    ...choices,
    weightKg, heightCm: ctx?.body?.heightCm, age: ctx?.body?.age, sex: ctx?.body?.sex,
    bellyCm: ctx?.body?.measurements?.bellyCm, chestCm: ctx?.body?.measurements?.chestCm,
    armCm: ctx?.body?.measurements?.armCm, legCm: ctx?.body?.measurements?.legCm,
    figureType: ctx?.body?.figureType
  }, { startDay: ctx?.day })

  const mealPlan = mode === 'training' ? null : buildMealPlan({ recipes: anyGoal, kcal, protein })
  const startWaist = Number(ctx?.body?.measurements?.bellyCm) || prog.circumferences?.start?.belly || null
  const endWaist = prog.circumferences?.end?.belly
  const duration = choices.periodWeeks >= 30 ? `${Math.round(choices.periodWeeks / 4.33)} Monate / ${choices.periodWeeks} Wochen` : `${choices.periodWeeks} Wochen`
  const transformation = [
    `Du beginnst heute bei ${weightKg} kg${startWaist ? ` und Bauchumfang ${Math.round(startWaist)} cm` : ''}.`,
    `In deinem Zeitraum (${duration}) nimmst du voraussichtlich ${prog.expected.minKg}–${prog.expected.maxKg} kg ${direction > 0 ? 'zu' : direction < 0 ? 'ab' : 'kaum zu oder ab'},`,
    direction > 0 ? 'baust gleichzeitig gezielt Muskulatur auf' : 'baust gleichzeitig gezielt Muskulatur an Schultern, Brust, Rücken und Beinen auf, reduzierst Viszeralfett und straffst deine Körperproportionen spürbar.',
    endWaist && startWaist ? `Der Bauchumfang bewegt sich im Modell von ${Math.round(startWaist)} auf etwa ${Math.round(endWaist)} cm.` : '',
    `Täglich ${kcal} kcal, ${protein} g Protein, ${stepsGoal} Schritte.`
  ].filter(Boolean).join(' ')

  const training = mode === 'nutrition' ? [] : days
  return {
    source: 'rules',
    mode,
    transformation,
    summary: `Regelbasierter ${level === 'beginner' ? 'Ganzkörper' : level === 'active' ? 'Push/Pull/Legs' : 'Ober-/Unterkörper'}-Plan, `
      + `${training.length} Trainingstage, ${kcal} kcal und ${protein} g Protein am Tag, ${stepsGoal} Schritte.`,
    training,
    mealPlan,
    firstTrainingWeekday: first || days[0]?.weekday || 1,
    nutrition: {
      kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, stepsGoal,
      recipes, note: `Ziel ${direction < 0 ? `${rate} kg pro Woche abnehmen` : direction > 0 ? 'ruhig aufbauen' : 'Gewicht halten'}, ${protein} g Protein für den Muskelerhalt.`
    },
    prognosis: prog,
    coaching: [
      `Starte mit ${days.length} Einheiten pro Woche, jede Übung 3 Sätze mit 2–3 Wiederholungen Reserve.`,
      'Schritte zuerst: jede Woche 500 mehr bis zum Ziel.',
      'Schlaf 7–9 h, an harten Tagen nach dem Training 5 Minuten Atemübung.'
    ],
    notes: []
  }
}

/* --------------------------------------------------------------- meal plan */

const BREAKFAST = /haferbrei|skyr|omelett/i
const LUNCH = /bowl|pasta|wrap|salat|curry|suppe/i
const DINNER = /lachs|curry|suppe|pasta|bowl|pfanne/i

const MEAL_SLOTS = [['breakfast', 'Frühstück'], ['lunch', 'Mittagessen'], ['dinner', 'Abendessen']]

function pickFor(pool, matcher, offset) {
  const matching = pool.filter(r => matcher.test(r.title))
  const list = matching.length ? matching : pool
  return list.length ? list[offset % list.length] : null
}

/** Seven days of breakfast, lunch and dinner from the allowed recipes, each with its serving
 * numbers and the ingredients one person eats. Never empty when one recipe is allowed. */
export function buildMealPlan({ recipes = [], kcal = 0, protein = 0 } = {}) {
  const pool = Array.isArray(recipes) && recipes.length ? recipes : RECIPES
  const days = []
  for (let weekday = 1; weekday <= 7; weekday++) {
    const meals = []
    MEAL_SLOTS.forEach(([slot, label], k) => {
      const recipe = pickFor(pool, slot === 'breakfast' ? BREAKFAST : slot === 'lunch' ? LUNCH : DINNER, weekday + k * 3)
      if (!recipe) return
      const nutrition = recipeNutrition(recipe)
      meals.push({
        slot, label, recipeId: recipe.id, title: recipe.title,
        kcal: nutrition.perServing.kcal, protein_g: nutrition.perServing.protein_g,
        carbs_g: nutrition.perServing.carbs_g, fat_g: nutrition.perServing.fat_g,
        ingredients: scaledIngredients(recipe, 1).map(l => ({ name: l.name, qty: l.qty, unit: l.unit }))
      })
    })
    days.push({ weekday, meals, targetKcal: kcal, targetProteinG: protein })
  }
  return { days, note: 'Rezepte aus der freien Ernährungs-Docs-/TK-/DGE-orientierten Sammlung, gefiltert nach deinen Ausschlüssen.' }
}

/* ------------------------------------------------------------------ the AI */

export const PROGRAM_SYSTEM = 'Du bist ein nüchterner Trainings- und Ernährungscoach. Du hältst Allergien strikt ein, erfindest keine Diagnosen und antwortest auf Deutsch nur mit gültigem JSON.'

export function programPrompt(ctx = {}, choices = {}, rules = {}) {
  const b = ctx.body || {}, h = ctx.health || {}, tr = ctx.training || {}, n = ctx.nutrition || {}
  return [
    'Erstelle ein komplettes Trainings- und Ernährungsprogramm.',
    `Person (aggregiert): ${b.sex || 'unbekannt'}, ${b.age ?? '?'} Jahre, ${b.heightCm ?? '?'} cm, ${b.weightKg ?? '?'} kg, Zielgewicht ${b.targetWeightKg ?? '?'} kg, BMI ${b.bmi ?? '?'}, Figurtyp ${b.figureType ?? '?'}.`,
    `Gesundheit: Ruhepuls ${h.restingHr?.month ?? '?'} bpm, HFV ${h.hrvMs?.month ?? '?'} ms, Schlaf ${h.sleepHours?.month ?? '?'} h (Tief ${h.sleepDeepShare ?? '?'} %, REM ${h.sleepRemShare ?? '?'} %), Blutdruck ${h.bpSys?.month ?? '?'}/${h.bpDia?.month ?? '?'}, SpO2 ${h.spo2?.month ?? '?'} %, Hauttemperatur ${h.skinTempC ?? '?'} °C, Schritte ${h.steps?.month ?? '?'}, Stress ${h.stress?.month ?? '?'}, Krankentage ${h.illnessDays ?? 0}.`,
    `Training: ${tr.workouts30 ?? 0} Workouts in 30 Tagen, Routinen ${(tr.routines || []).map(r => r.name).join(', ') || 'keine'}, Volumen ${tr.volumeKg ?? 0} kg.`,
    `Ernährung: Ausschlüsse ${[...(n.exclusions || []), ...(choices.customExclusions || [])].join(', ') || 'keine'}, bevorzugt ${(n.preferredProteins || []).join(', ') || 'keine Vorgabe'}, Ø Aufnahme ${n.avgIntakeKcal ?? '?'} kcal.`,
    `Ziel: ${choices.goalLabel || choices.goal || 'Rekomposition'}, Zeitraum ${choices.periodWeeks || 12} Wochen, Rate ${choices.rateKgWeek || 0.5} kg/Woche, Beruf ${choices.profession || 'gemischt'}, Sport-Level ${choices.sportLevel || 'beginner'}.`,
    `Erstelle nur: ${choices.mode === 'training' ? 'den Trainingsplan' : choices.mode === 'nutrition' ? 'den Ernährungsplan (Frühstück, Mittagessen, Abendessen für Mo–So)' : 'Trainingsplan UND Ernährungsplan (Frühstück, Mittagessen, Abendessen für Mo–So)'}.`,
    `Die Vorgabe aus den Regeln: ${JSON.stringify({ training: rules.training?.map(d => ({ name: d.name, exercises: d.exercises?.map(e => e.name) })), nutrition: rules.nutrition })}.`,
    'Übungen müssen zu dieser Liste passen (exakte Namen verwenden):',
    Object.values(LIB).map(x => x.name).join(', '),
    'Antworte ausschließlich mit JSON in dieser Form:',
    '{"transformation":"motivierender Bericht: Startgewicht und Bauchumfang, erwartete Min-Max-Abnahme, Muskelaufbau an Schultern/Brust/Rücken/Beinen, Viszeralfett, Proportionen","summary":"...","training":[{"weekday":1,"name":"...","focus":"...","exercises":[{"name":"barbell bench press","sets":3,"reps":8,"unit":"reps","startWeightKg":40,"progression":"..."}]}],"mealPlan":{"days":[{"weekday":1,"meals":[{"slot":"breakfast","title":"...","kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"ingredients":[{"name":"Haferflocken","qty":60,"unit":"g"}]}]}]},"nutrition":{"kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"stepsGoal":0,"note":"..."},"coaching":["..."],"notes":["..."]}',
    'weekday: 1 = Montag bis 7 = Sonntag. Jeder Tag hat Frühstück, Mittagessen und Abendessen. Keine Lebensmittel mit den Ausschlüssen nennen, weder im Training noch im Essen.'
  ].join('\n')
}

// A wild number is capped, not thrown away (the model's 50000 kcal is still a plan),
// but a non-number falls back to the rules' value.
const clampNum = (v, min, max, fallback) => {
  const n = Number(v)
  if (!Number.isFinite(n) || v === '' || v == null) return fallback
  return Math.max(min, Math.min(max, n))
}

/** Merge the model's answer into the rule program: every missing or invalid part is the rules'. */
export function shapeProgram(raw, rules) {
  const out = { ...rules }
  if (!raw || typeof raw !== 'object') return out
  const training = (Array.isArray(raw.training) ? raw.training : []).map(d => ({
    weekday: clampNum(d?.weekday, 1, 7, null),
    name: String(d?.name || 'Training').slice(0, 80),
    focus: String(d?.focus || '').slice(0, 80),
    exercises: (Array.isArray(d?.exercises) ? d.exercises : []).slice(0, 10).map(e => ({
      name: String(e?.name || '').slice(0, 120),
      group: String(e?.group || '').slice(0, 40),
      sets: clampNum(e?.sets, 1, 10, 3),
      reps: clampNum(e?.reps, 1, 120, 10),
      unit: ['reps', 's', 'min'].includes(e?.unit) ? e.unit : 'reps',
      startWeightKg: clampNum(e?.startWeightKg, 0, 500, 0),
      progression: String(e?.progression || '').slice(0, 200)
    })).filter(e => e.name)
  })).filter(d => d.weekday && d.exercises.length)
  if (training.length) {
    out.training = training
    out.firstTrainingWeekday = Math.min(...training.map(d => d.weekday))
  }
  const n = raw.nutrition && typeof raw.nutrition === 'object' ? raw.nutrition : {}
  out.nutrition = {
    ...rules.nutrition,
    kcal: clampNum(n.kcal, 800, 8000, rules.nutrition.kcal),
    protein_g: clampNum(n.protein_g, 20, 400, rules.nutrition.protein_g),
    carbs_g: clampNum(n.carbs_g, 0, 1000, rules.nutrition.carbs_g),
    fat_g: clampNum(n.fat_g, 10, 300, rules.nutrition.fat_g),
    stepsGoal: clampNum(n.stepsGoal, 1000, 30000, rules.nutrition.stepsGoal),
    note: String(n.note || rules.nutrition.note).slice(0, 400)
  }
  out.summary = String(raw.summary || rules.summary).slice(0, 800)
  out.transformation = String(raw.transformation || rules.transformation || '').slice(0, 1500)
  const rawDays = Array.isArray(raw.mealPlan?.days) ? raw.mealPlan.days : Array.isArray(raw.mealPlan) ? raw.mealPlan : []
  const mealDays = rawDays.map(d => ({
    weekday: clampNum(d?.weekday, 1, 7, null),
    targetKcal: rules.mealPlan?.days?.[0]?.targetKcal ?? null,
    targetProteinG: rules.mealPlan?.days?.[0]?.targetProteinG ?? null,
    meals: (Array.isArray(d?.meals) ? d.meals : []).filter(m => ['breakfast', 'lunch', 'dinner'].includes(m?.slot)).slice(0, 3).map(m => ({
      slot: m.slot,
      label: m.slot === 'breakfast' ? 'Frühstück' : m.slot === 'lunch' ? 'Mittagessen' : 'Abendessen',
      recipeId: null,
      title: String(m?.title || 'Mahlzeit').slice(0, 160),
      kcal: clampNum(m?.kcal, 0, 5000, 0),
      protein_g: clampNum(m?.protein_g, 0, 500, 0),
      carbs_g: clampNum(m?.carbs_g, 0, 1000, 0),
      fat_g: clampNum(m?.fat_g, 0, 300, 0),
      ingredients: (Array.isArray(m?.ingredients) ? m.ingredients : []).slice(0, 20).map(i => ({
        name: String(i?.name || '').slice(0, 120), qty: clampNum(i?.qty, 0, 100000, 0), unit: String(i?.unit || 'g').slice(0, 10)
      })).filter(i => i.name)
    })).filter(m => m.title)
  })).filter(d => d.weekday && d.meals.length)
  if (mealDays.length >= 3) out.mealPlan = { days: mealDays, note: String(raw.mealPlan?.note || rules.mealPlan?.note || '').slice(0, 400) }
  // The requested mode wins over whatever the model sent.
  if (rules.mode === 'training') out.mealPlan = null
  if (rules.mode === 'nutrition') out.training = []
  out.coaching = (Array.isArray(raw.coaching) ? raw.coaching : rules.coaching)
    .filter(x => typeof x === 'string' && x.trim()).slice(0, 8).map(x => x.slice(0, 300))
  out.notes = (Array.isArray(raw.notes) ? raw.notes : []).filter(x => typeof x === 'string').slice(0, 8).map(x => x.slice(0, 300))
  out.source = 'ai'
  return out
}

export async function generateProgram({ ai, ctx, choices, fetchImpl = globalThis.fetch }) {
  const rules = buildRuleProgram(ctx, choices)
  if (!ai?.apiKey) {
    return { ...rules, note: 'Kein API-Schlüssel hinterlegt: der regelbasierte Plan wurde erstellt. Für einen KI-Text: Konto → KI-Einstellungen.' }
  }
  try {
    const out = await callProvider(ai, {
      system: PROGRAM_SYSTEM, text: programPrompt(ctx, choices, rules), json: true
    }, fetchImpl)
    const parsed = parseAiJson(out.text)
    if (!parsed) throw new Error('Die KI-Antwort war kein lesbares JSON.')
    const shaped = shapeProgram(parsed, rules)
    return { ...shaped, note: `Mit ${ai.provider}${ai.model ? ' · ' + ai.model : ''} erstellt und gegen die Regeln geprüft.` }
  } catch (err) {
    return { ...rules, note: `Die KI-Antwort konnte nicht übernommen werden (${err.message}). Der regelbasierte Plan wurde erstellt.` }
  }
}

/* ------------------------------------------------------------------ apply */

/** Writes what the module owns and stores the report for Statistik. The training routines are
 * returned for the frontend to write into the core. */
export function applyProgram(uid, program = {}) {
  const n = program.nutrition || {}
  saveSettings(uid, {
    ...(Number(n.kcal) > 0 ? { kcalTarget: Number(n.kcal) } : {}),
    ...(Number(n.protein_g) > 0 ? { proteinTargetG: Number(n.protein_g) } : {})
  })
  if (Number(n.stepsGoal) > 0) saveHealthGoals(uid, { stepsDaily: Number(n.stepsGoal) })

  const report = program.prognosis || null
  if (report) {
    run(`INSERT INTO onboarding (uid, step, data, report, completed_at, created_at, updated_at)
         VALUES (?, 5, '{}', ?, ?, ?, ?)
         ON CONFLICT (uid) DO UPDATE SET step = 5, report = excluded.report,
           completed_at = excluded.completed_at, updated_at = excluded.updated_at`,
    uid, JSON.stringify({ ...report, source: program.source || 'rules' }), nowIso(), nowIso(), nowIso())
  }
  run(`INSERT INTO ai_reports (uid, kind, title, payload, analysis, plan, applied, created_at)
       VALUES (?, 'program', ?, ?, ?, ?, ?, ?)`, uid, 'KI-Programm', JSON.stringify({ summary: program.summary || '' }),
    JSON.stringify({ coaching: program.coaching || [], nutrition: n }), JSON.stringify(program.training || []),
    JSON.stringify(['Ernährungsziel', 'Schritte', 'Prognose']), nowIso())

  // The meal plan's ingredients become the week's shopping list, day by day, unchecked.
  let shopping = 0
  const mealDays = Array.isArray(program.mealPlan?.days) ? program.mealPlan.days : []
  if (mealDays.length) {
    const today = new Date().toISOString().slice(0, 10)
    const week = weekStartOf(today)
    run('DELETE FROM shopping_items WHERE uid = ? AND week_start = ? AND checked = 0', uid, week)
    for (const d of mealDays) {
      const day = addDaysTo(week, (Math.round(Number(d.weekday)) || 1) - 1)
      const totals = new Map()
      for (const m of d.meals || []) {
        for (const i of m.ingredients || []) {
          const key = `${i.name}|${i.unit}`
          const cur = totals.get(key) || { name: i.name, unit: i.unit, qty: 0 }
          cur.qty += Number(i.qty) || 0
          totals.set(key, cur)
        }
      }
      for (const i of totals.values()) {
        run(`INSERT INTO shopping_items (uid, week_start, day, name, amount, unit, checked, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?)`, uid, week, day, i.name, Math.round(i.qty * 10) / 10, i.unit, nowIso())
        shopping++
      }
    }
  }

  const applied = [
    Number(n.kcal) > 0 ? `Ernährung: ${Math.round(n.kcal)} kcal · ${Math.round(n.protein_g)} g Protein` : null,
    Number(n.stepsGoal) > 0 ? `Schritte: ${Math.round(n.stepsGoal)} / Tag` : null,
    shopping > 0 ? `${shopping} Zutaten auf der Einkaufsliste` : null,
    report ? 'Prognose in Statistik gespeichert' : null
  ].filter(Boolean)
  return {
    applied, training: program.training || [], firstTrainingWeekday: program.firstTrainingWeekday || 1,
    mealPlan: program.mealPlan || null
  }
}
