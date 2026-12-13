/* Automatic calendar planning: when an imported Google, Apple or Outlook event fills the window a
 * session was meant to use, the session moves to the next free stretch. If the whole day is gone,
 * it moves to the next free day of the week. This file is pure: the plan and the imported events
 * go in, the moves come out, and the caller decides when to write them (a calendar import) and
 * when to notify.
 *
 * The same-day move already exists in lib/dayflow.js (calendarWindowFor). This module adds the
 * day-level answer and the record the notification and the plan use.
 */
import { effectiveRoutineIds } from './history.js'
import { routineWindow, planWindow, fmtHHMM } from './training-window.js'
import {
  addDaysIso, weekdayOf, normaliseSchedule, freeWindows, eventBlocksOn, findFreeSlot,
  calendarWindowFor,
} from './dayflow.js'
import { isoOf } from './format.js'

export const MOVE_WINDOW_DAYS = 14
export const MOVE_ID_BASE = 5400

/** The Sunday that ends the week `fromIso` belongs to (the same Sunday on a Sunday). */
export function weekEndIso(fromIso) {
  const wd = weekdayOf(fromIso)
  if (wd == null) return fromIso
  return addDaysIso(fromIso, wd === 0 ? 0 : 7 - wd)
}

const routinesFor = (S, iso, today) => {
  const ids = effectiveRoutineIds({ ...S, routines: S?.routines || [], week: S?.week || {}, dayPlan: S?.dayPlan || {} }, iso, today)
  return { ids, routines: ids.map(id => (S?.routines || []).find(r => r?.id === id)).filter(Boolean) }
}

const dailyWindow = (S, iso) => {
  const s = normaliseSchedule(S?.schedule)
  const weekday = weekdayOf(iso)
  // On a workday the free windows around work decide. On a day off the plan's own window is the
  // candidate, and only without one the early evening, exactly as nextFreeDay in lib/dayflow.js
  // falls back.
  if (s.employment === 'work' && s.workdays.includes(weekday)) return freeWindows(s, weekday)
  const own = planWindow(S, iso)
  return own ? [own] : [{ start: 17 * 60, end: 18 * 60 + 30 }]
}

/**
 * The first day after `fromIso` (up to `endIso`) that has a free stretch of `duration` minutes
 * and no session planned already. Null when the rest of the week has no room.
 */
export function nextFreeTrainingDay(S, fromIso, duration, endIso = weekEndIso(fromIso)) {
  const events = S?.calendar?.events || []
  for (let iso = addDaysIso(fromIso, 1); iso <= endIso; iso = addDaysIso(iso, 1)) {
    // A day that already carries a session is not a free day: the day override can hold only one
    // routine, and stacking two sessions is not what "next free day" means.
    if (effectiveRoutineIds({ ...S, routines: S?.routines || [], week: S?.week || {}, dayPlan: S?.dayPlan || {} }, iso, fromIso).length) continue
    const slot = findFreeSlot(dailyWindow(S, iso), eventBlocksOn(events, iso), duration)
    if (slot) return { iso, start: slot.start, end: slot.end }
  }
  return null
}

const namesOf = routines => routines.map(r => r.name).filter(Boolean)

/**
 * The calendar moves for the coming week. Each move has `kind`:
 *   'time'  the session stays today, at a later free window (already shown by windowForDay)
 *   'day'   the whole day is blocked, and the session moves to `to`
 * `from`/`to` are ISO dates, `start`/`end` minutes after midnight on the target day.
 */
export function autoMovesForWeek(S, fromIso = isoOf(new Date()), endIso = weekEndIso(fromIso)) {
  if (!fromIso) return []
  const events = S?.calendar?.events || []
  const moves = []
  const claimed = new Set()
  for (let iso = fromIso; iso <= endIso; iso = addDaysIso(iso, 1)) {
    const { ids, routines } = routinesFor(S, iso, fromIso)
    if (!ids.length || !routines.length) continue
    const base = routines && routines.length
      ? routines.reduce((w, r) => {
        const own = routineWindow(r) || planWindow(S, iso)
        if (!own) return w
        return w
          ? { start: Math.min(w.start, own.start), end: Math.max(w.end, own.end) }
          : { start: own.start, end: own.end }
      }, null)
      : null
    if (!base) continue
    const result = calendarWindowFor(S?.schedule, events, iso, base)
    if (!result?.conflict) continue
    if (!result.blocked) {
      moves.push({
        kind: 'time', from: iso, to: iso, routineIds: ids, names: namesOf(routines),
        start: result.start, end: result.end, movedFrom: result.movedFrom || base,
      })
      continue
    }
    // The day is gone. Look at the rest of the week, skipping days another session already owns
    // and days this pass has claimed for another move.
    const duration = Math.max(30, (result.end || base.end) - (result.start || base.start))
    let target = nextFreeTrainingDay(S, iso, duration, endIso)
    while (target && claimed.has(target.iso)) target = nextFreeTrainingDay(S, target.iso, duration, endIso)
    if (!target) continue
    claimed.add(target.iso)
    moves.push({
      kind: 'day', from: iso, to: target.iso, routineIds: ids, names: namesOf(routines),
      start: target.start, end: target.end, movedFrom: base,
    })
  }
  return moves
}

/** The sentence the plan, the toast and the notification use for a move (German, no em dash). */
export function moveNote(move) {
  if (!move) return ''
  const names = move.names?.length ? move.names.join(' + ') : 'Training'
  const from = weekdayShort(move.from)
  const to = weekdayShort(move.to)
  if (move.kind === 'time') {
    return `📅 Kalender belegt ${from}. ${names} automatisch auf ${fmtHHMM(move.start)} Uhr verschoben.`
  }
  return `📅 Kalender belegt ${from} ganztägig. ${names} automatisch auf ${to}, ${fmtHHMM(move.start)} Uhr verschoben.`
}

const weekdayShort = iso => {
  const wd = weekdayOf(iso)
  return ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][wd] ?? iso
}

/** The moves the plan can actually store (one routine per day, and the target still free). */
export function applyAutoMoves(s, moves, today = isoOf(new Date())) {
  if (!Array.isArray(moves) || !moves.length) return []
  if (!s.dayPlan || typeof s.dayPlan !== 'object') s.dayPlan = {}
  const applied = []
  for (const move of moves) {
    if (move.kind !== 'day' || (move.routineIds || []).length !== 1) continue
    const id = move.routineIds[0]
    if ((s.dayPlan[move.from] && s.dayPlan[move.from] !== 'rest') || (s.dayPlan[move.to] && s.dayPlan[move.to] !== 'rest')) continue
    if (move.to <= today) continue
    s.dayPlan[move.from] = 'rest'
    s.dayPlan[move.to] = id
    applied.push({ ...move, appliedAt: new Date().toISOString() })
  }
  if (applied.length) {
    const old = Array.isArray(s.calendar?.moves) ? s.calendar.moves : []
    s.calendar = { events: s.calendar?.events || [], ...(s.calendar || {}), moves: [...old, ...applied].slice(-40) }
  }
  return applied
}

/** The upcoming move notifications for the phone: one on the original day, at 07:00. */
export function buildMoveNotifications(S, now = new Date()) {
  const moves = Array.isArray(S?.calendar?.moves) ? S.calendar.moves : []
  if (!moves.length) return []
  const today = isoOf(now)
  return moves
    .filter(m => m?.kind === 'day' && m.from >= today && m.to > m.from)
    .slice(0, MOVE_WINDOW_DAYS)
    .map((m, i) => {
      const at = new Date(m.from + 'T07:00:00')
      if (at <= now) return null
      return {
        id: MOVE_ID_BASE + i,
        title: '📅 Training automatisch verschoben',
        body: moveNote(m),
        schedule: { at, allowWhileIdle: true },
      }
    })
    .filter(Boolean)
}

/** A concise “what changed” line for a list of moves; empty when nothing moved. */
export function movesSummary(moves) {
  if (!moves?.length) return ''
  const days = moves.map(m => weekdayShort(m.from)).join(', ')
  return `${moves.length} Training${moves.length === 1 ? '' : 's'} wegen Kalender belegt (${days}) verschoben.`
}
