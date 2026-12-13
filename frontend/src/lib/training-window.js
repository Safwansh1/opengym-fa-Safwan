// The training window: when today’s plan is meant to happen, so Home can say
// “17:30–19:00 Uhr” and remind you inside it instead of only naming the routine.
//
// The window is a setting (`S.trainWindow = { start, end }`, HH:MM) and a routine may
// override it with its own `winStart` / `winEnd`. A day with several routines shows the
// union of them: the earliest start and the latest end. Nothing is stored per day; the
// “später trainieren” press is `S.trainSnooze = { [iso]: minutes }`, which only shifts
// the shown window and is kept out of the plan itself.
//
// All times are minutes after local midnight. Every helper is pure and takes the clock
// as an argument so a test never reads the real one.
import { effectiveRoutineIds } from './history.js'
import { calendarWindowFor, scheduledTrainingWindow } from './dayflow.js'

export const TRAIN_WINDOW_DEFAULT = { start: '17:30', end: '19:00' }
export const TRAIN_LATER_MINUTES = 120

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

/** “17:30” as minutes after midnight, or null when it is not a valid HH:MM. */
export function parseHHMM(value) {
  if (typeof value !== 'string') return null
  const m = HHMM.exec(value)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Minutes after midnight as “HH:MM”, wrapped into a 24 hour day. */
export function fmtHHMM(minutes) {
  const m = ((Math.round(Number(minutes) || 0) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** A routine’s own window, when it sets a usable pair, else null. */
export function routineWindow(routine) {
  const start = parseHHMM(routine?.winStart)
  const end = parseHHMM(routine?.winEnd)
  return start != null && end != null && end > start ? { start, end } : null
}

/**
 * The plan-wide window from `S.trainWindow`: the stored pair when it is usable, the
 * 17:30–19:00 default when nothing was picked, and null when it is explicitly off
 * (`S.trainWindow === null`).
 *
 * With `iso` the work day wins: on a workday with a job the window is the free time the
 * schedule leaves (lib/dayflow.js), so changing the work times moves every plan window with
 * them. A day off, or no job at all, keeps the stored window exactly as before.
 */
export function planWindow(S, iso = null) {
  if (S?.trainWindow === null) return null
  if (iso) {
    const scheduled = scheduledTrainingWindow(S?.schedule, iso)
    if (scheduled) return scheduled
  }
  const start = parseHHMM(S?.trainWindow?.start)
  const end = parseHHMM(S?.trainWindow?.end)
  return start != null && end != null && end > start
    ? { start, end }
    : { start: parseHHMM(TRAIN_WINDOW_DEFAULT.start), end: parseHHMM(TRAIN_WINDOW_DEFAULT.end) }
}

/** The snooze in minutes already added to `iso`, 0 when none. */
export function snoozeOf(S, iso) {
  const n = Number(S?.trainSnooze?.[iso])
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/**
 * The union of the routines’ windows, each falling back to `fallback`: earliest start,
 * latest end. Null when no routine has a window.
 */
export function routinesWindow(routines, fallback = null) {
  let start = null, end = null
  for (const r of routines || []) {
    const w = routineWindow(r) || fallback
    if (!w) continue
    start = start == null ? w.start : Math.min(start, w.start)
    end = end == null ? w.end : Math.max(end, w.end)
  }
  return start == null ? null : { start, end }
}

/**
 * The window for `iso`: the union of the routines planned that day (each routine’s own
 * window, else the plan-wide one), shifted by the day’s snooze. Null when the plan has
 * no window or the day has no routine.
 */
export function windowForDay(S, iso, today = iso) {
  const ids = effectiveRoutineIds(S, iso, today)
  const routines = ids.map(id => (S?.routines || []).find(r => r.id === id)).filter(Boolean)
  if (!routines.length) return null
  const merged = routinesWindow(routines, planWindow(S, iso))
  if (!merged) return null
  const withCalendar = calendarWindowFor(S?.schedule, S?.calendar?.events, iso, merged)
  const snooze = snoozeOf(S, iso)
  const out = { start: Math.min(withCalendar.start + snooze, 1439), end: Math.min(withCalendar.end + snooze, 1440), snooze }
  // A calendar event that moved the session (or swallowed the whole day) is only visible when
  // it happened, so the older callers keep the exact { start, end, snooze } shape they expect.
  if (withCalendar.conflict) {
    out.conflict = true
    if (withCalendar.movedFrom) out.movedFrom = withCalendar.movedFrom
    if (withCalendar.blocked) out.blocked = true
    if (withCalendar.suggested) out.suggested = withCalendar.suggested
  }
  return out
}

/** “17:30–19:00” for a window from windowForDay. */
export const windowLabel = w => w ? `${fmtHHMM(w.start)}–${fmtHHMM(w.end)}` : ''

/** A Date’s local time as minutes after midnight. */
export const clockMinutes = (now = new Date()) => now.getHours() * 60 + now.getMinutes()

/**
 * Where the clock stands against the window: 'before', 'open' or 'after'. Null when the
 * day has no window. `end` is exclusive, so 19:00 already reads as after.
 */
export function windowPhase(w, now = new Date()) {
  if (!w) return null
  const nowMin = clockMinutes(now)
  if (nowMin < w.start) return 'before'
  if (nowMin < w.end) return 'open'
  return 'after'
}

/** A `trainSnooze` map with `minutes` more added to `iso`. */
export function snoozeDay(S, iso, minutes = TRAIN_LATER_MINUTES) {
  const map = S?.trainSnooze && typeof S.trainSnooze === 'object' ? S.trainSnooze : {}
  return { ...map, [iso]: Math.min(snoozeOf(S, iso) + minutes, 720) }
}

/** `trainSnooze` without the days that are no longer today (and the day list kept small). */
export function pruneSnooze(S, today) {
  const map = S?.trainSnooze
  if (!map || typeof map !== 'object') return null
  const kept = Object.entries(map).filter(([iso]) => iso === today).map(([iso, n]) => [iso, n])
  return kept.length ? Object.fromEntries(kept) : null
}
