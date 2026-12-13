/* Turning the generated program into real openGym routines. The AI (or the rules) names
 * exercises the way the catalogue does; this maps them to catalogue ids, builds routine
 * objects shaped like any other (lib/starter.js) and writes them into the week plan, so the
 * new sessions show up on Start's "Today in your plan" and in Los immediately. */
import { EXDB, searchExercises } from './exercises.js'
import { defaultConfig } from './history.js'
import { uid } from './format.js'

/** The catalogue id for a generated exercise name: an exact name first, then the search's best
 * hit. null when nothing matches, so an invented exercise is skipped rather than guessed. */
export function exerciseIdFor(name) {
  const q = String(name || '').trim().toLowerCase()
  if (!q) return null
  const exact = EXDB.find(e => e.n.toLowerCase() === q)
  if (exact) return exact.id
  // The search is fuzzy on purpose, so an invented name could still hit something. Keep the
  // best hit only when it shares a real word with the request.
  const words = q.split(/[^a-z0-9äöüß]+/).filter(w => w.length >= 3)
  const hit = searchExercises(EXDB, q)[0]
  if (!hit || !words.some(w => hit.n.toLowerCase().includes(w))) return null
  return hit.id
}

/** One generated day as a routine. Unknown or repeated exercises are dropped; a day with
 * nothing usable is null. */
export function routineFromDay(day) {
  const seen = new Set()
  const ex = []
  for (const item of Array.isArray(day?.exercises) ? day.exercises : []) {
    const id = exerciseIdFor(item?.name)
    if (!id || seen.has(id)) continue
    seen.add(id)
    const timed = item.unit === 's'
    const base = defaultConfig(id, timed ? 'time' : undefined)
    const sets = Math.max(1, Math.min(10, Math.round(Number(item.sets) || 3)))
    if (timed) ex.push({ ...base, id, sets, sec: Math.max(5, Math.round(Number(item.reps) || 30)), weight: 0 })
    else ex.push({ ...base, id, sets, reps: Math.max(1, Math.round(Number(item.reps) || 10)), weight: Math.max(0, Number(item.startWeightKg) || 0) })
  }
  if (!ex.length) return null
  return { id: uid(), name: String(day?.name || 'KI-Training').slice(0, 60), emoji: '✨', ex }
}

/** Writes the generated days into `S.routines` and `S.week` (Monday = 1). A weekday the program
 * uses is replanned to that routine; other weekdays keep what they had. Returns what changed. */
export function applyProgramToState(S, training = []) {
  if (!S) return []
  if (!Array.isArray(S.routines)) S.routines = []
  if (!S.week || typeof S.week !== 'object') S.week = {}
  const added = []
  for (const day of Array.isArray(training) ? training : []) {
    const weekday = Math.round(Number(day?.weekday))
    if (!(weekday >= 1 && weekday <= 7)) continue
    const routine = routineFromDay(day)
    if (!routine) continue
    S.routines.push(routine)
    S.week[weekday] = [routine.id]
    added.push({ routine, weekday })
  }
  return added
}
