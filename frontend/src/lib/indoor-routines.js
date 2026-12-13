/* The daily morning and evening routines: short, indoor, and without any equipment.
 *
 * They are not weekdays in the plan. They happen every day, and the plan shows them as their own
 * group ("Routine · Indoor") beside the gym work. A user may add more indoor routines; those are
 * ordinary routines with kind 'indoor', so they keep their exercises, notes and history.
 *
 * The two built-in routines are virtual until something starts them: `indoorSlots` reads their
 * default times (or the times the person set), and `addIndoorRoutine` puts the real routine into
 * the store the first time it is opened. Nothing is written just by looking at the plan.
 *
 * Everything here is pure; the notification builder takes its clock as an argument.
 */
import { parseHHMM, fmtHHMM } from './training-window.js'
import { isoOf } from './format.js'
import { effectiveRoutineIds } from './history.js'

export const INDOOR_KIND = 'indoor'
export const INDOOR_SLOT_IDS = ['morning', 'evening']
export const INDOOR_ID = { morning: 'indoor-morning', evening: 'indoor-evening' }

/* German labels on purpose: the routine copy is read on the German screens, and keeping it in one
 * table means the plan, the Los sheet and the notification say the same words. */
export const INDOOR_DEFAULTS = {
  morning: {
    id: INDOOR_ID.morning,
    slot: 'morning',
    title: '☀️ Morgen-Routine',
    short: 'Morgen-Frische',
    emoji: 'sunrise',
    start: '07:15',
    end: '07:25',
    focus: 'Auffrischung & Muskel-Aktivierung',
    intro: '5 bis 10 Min. vor der Arbeit oder rund ums Duschen. Armkreisen, Brustöffner, Katze-Kuh-Wirbelsäulenmobilisation, Hüftöffner und sanfte Kniebeugen.',
    ex: [
      { id: '3905', mode: 'time', sec: 45 },
      { id: '2945', mode: 'time', sec: 45 },
      { id: '4580', mode: 'time', sec: 60 },
      { id: '1943', mode: 'time', sec: 60 },
      { id: '4714', mode: 'time', sec: 45 },
      { id: '1364', mode: 'time', sec: 45 },
      { id: '8052', mode: 'time', sec: 45 },
      { id: '4633', mode: 'time', sec: 60 },
    ],
  },
  evening: {
    id: INDOOR_ID.evening,
    slot: 'evening',
    title: '🌙 Abend-Routine',
    short: 'Abend-Rücken & gerade Haltung',
    emoji: 'moon',
    start: '22:15',
    end: '22:30',
    focus: 'Gerader Rücken, Haltungs- & Muskel-Entspannung',
    intro: '10 bis 15 Min. vor dem Schlafen für eine sportliche, aufrechte Haltung. Wall Angels an der Wand, Rückenstrecker auf der Matte, Schulterblatt-Aktivierung, Nackendehnung und Child’s Pose.',
    ex: [
      { id: '2945', mode: 'time', sec: 45 },
      { id: '3436', sets: 3, reps: 10 },
      { id: '1241', sets: 3, reps: 8 },
      { id: '2471', sets: 2, reps: 12 },
      { id: '8052', mode: 'time', sec: 45 },
      { id: '6765', mode: 'time', sec: 45 },
      { id: '0945', mode: 'time', sec: 60 },
      { id: '1364', mode: 'time', sec: 45 },
    ],
  },
}

export const indoorNotifyOn = S => S?.indoorNotify !== false
export const INDOOR_WINDOW_DAYS = 14
export const INDOOR_ID_BASE = 5200
// Each routine gets its own twenty ids, and the window is fourteen days, so morning and evening
// can never collide even with a custom routine in between.
const ID_PER_ROUTINE = 20

/** Whether a routine belongs to the indoor group (the built-ins set it too). */
export const isIndoorRoutine = r => !!r && (r.kind === INDOOR_KIND || r.place === INDOOR_KIND || r.atHome === true)

const validTime = value => parseHHMM(value) != null

const windowOf = (object, fallback) => ({
  start: validTime(object?.start) ? object.start : fallback.start,
  end: validTime(object?.end) ? object.end : fallback.end,
})

/** Minutes between two HH:MM times, at least one. */
export function minutesBetween(start, end) {
  const a = parseHHMM(start), b = parseHHMM(end)
  if (a == null || b == null) return 0
  return Math.max(1, b - a)
}

/**
 * The two built-in routines as the plan shows them, with the times the person set and the real
 * routine when it has already been started once. Always two entries, always morning then evening.
 */
export function indoorSlots(S) {
  const routines = Array.isArray(S?.routines) ? S.routines : []
  return INDOOR_SLOT_IDS.map(slot => {
    const base = INDOOR_DEFAULTS[slot]
    const routine = routines.find(r => r?.id === base.id) || null
    const stored = routine && routine.winStart && routine.winEnd
      ? { start: routine.winStart, end: routine.winEnd }
      : windowOf(S?.indoorTimes?.[slot], base)
    const start = validTime(stored.start) ? stored.start : base.start
    const end = validTime(stored.end) && (parseHHMM(stored.end) > parseHHMM(start)) ? stored.end : base.end
    return { ...base, start, end, minutes: minutesBetween(start, end), routine, exists: !!routine }
  })
}

/** A custom routine the person marked indoor (not one of the built-in two). */
export function customIndoorRoutines(S) {
  const builtIn = new Set(INDOOR_SLOT_IDS.map(s => INDOOR_ID[s]))
  return (Array.isArray(S?.routines) ? S.routines : []).filter(r => isIndoorRoutine(r) && !builtIn.has(r?.id))
}

/** Everything the indoor group shows, built-in slots first and the custom routines after them. */
export function indoorGroup(S) {
  return [
    ...indoorSlots(S).map(slot => ({
      id: slot.id, slot: slot.slot, title: slot.title, short: slot.short, focus: slot.focus,
      start: slot.start, end: slot.end, minutes: slot.minutes, emoji: slot.emoji,
      routineId: slot.id, builtIn: true, exists: slot.exists, intro: slot.intro,
    })),
    ...customIndoorRoutines(S).map(r => ({
      id: r.id, slot: null, title: r.name, short: r.name, focus: 'Indoor · ohne Geräte',
      start: r.winStart || '', end: r.winEnd || '',
      minutes: r.winStart && r.winEnd ? minutesBetween(r.winStart, r.winEnd) : 0,
      emoji: r.emoji || 'house', routineId: r.id, builtIn: false, exists: true,
    })),
  ]
}

/** The routine object to push the first time a built-in slot is started. Null when it exists. */
export function indoorRoutineFor(S, slotId) {
  const slot = indoorSlots(S).find(s => s.slot === slotId)
  if (!slot || slot.exists) return null
  return {
    id: slot.id,
    name: slot.title,
    emoji: slot.emoji,
    kind: INDOOR_KIND,
    atHome: true,
    timeOfDay: slotId,
    winStart: slot.start,
    winEnd: slot.end,
    ex: slot.ex.map(row => ({ ...row })),
  }
}

/** Puts the built-in routine into a store draft the first time, keeping it out of the ways after. */
export function addIndoorRoutine(s, slotId) {
  if (!Array.isArray(s?.routines)) s.routines = []
  const routine = indoorRoutineFor(s, slotId)
  if (!routine) return false
  s.routines.push(routine)
  return true
}

/** The indoor group for the Los sheet: built-in slots and custom routines on their own side. */
export function losGroups(S, today = isoOf(new Date())) {
  const indoor = indoorGroup(S)
  const routines = Array.isArray(S?.routines) ? S.routines : []
  const ids = effectiveRoutineIds({ ...S, routines, week: S?.week || {}, dayPlan: S?.dayPlan || {} }, today, today)
  const training = ids
    .map(id => routines.find(r => r?.id === id))
    .filter(r => r && !isIndoorRoutine(r))
    .map(r => ({
      id: r.id, title: r.name, emoji: r.emoji || 'dumbbell',
      subtitle: `${(r.ex || []).length} Übungen · Fitnessstudio / Outdoor`,
      routineIds: [r.id],
    }))
  return { indoor, training }
}

/** Stable notification ids for the current routines, used to cancel last week's schedule. The
 *  maximum is cancelled every time: a routine removed since the last sync left its own ids behind. */
export function indoorNotificationIds() {
  const ids = []
  for (let index = 0; index < 5; index++) {
    for (let offset = 0; offset < INDOOR_WINDOW_DAYS; offset++) {
      ids.push(INDOOR_ID_BASE + index * ID_PER_ROUTINE + offset)
    }
  }
  return ids
}

/**
 * Local notifications for the next INDOOR_WINDOW_DAYS: one for each indoor routine that has a
 * start time, at that time, none for a time already gone today. A routine without a time is
 * skipped rather than guessed.
 */
export function buildIndoorNotifications(S, now = new Date()) {
  if (!indoorNotifyOn(S)) return []
  const group = indoorGroup(S).filter(slot => slot.start).slice(0, 5)
  if (!group.length) return []
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12)
  const out = []
  group.forEach((slot, index) => {
    const [hour, minute] = slot.start.split(':').map(Number)
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return
    for (let offset = 0; offset < INDOOR_WINDOW_DAYS; offset++) {
      const day = new Date(base)
      day.setDate(base.getDate() + offset)
      const at = new Date(day)
      at.setHours(hour, minute, 0, 0)
      if (at <= now) continue
      out.push({
        id: INDOOR_ID_BASE + index * ID_PER_ROUTINE + offset,
        title: slot.title,
        body: slot.minutes > 0
          ? `${fmtHHMM(parseHHMM(slot.start))} bis ${fmtHHMM(parseHHMM(slot.end))} Uhr · ${slot.minutes} Min. ${slot.focus}`
          : `${fmtHHMM(parseHHMM(slot.start))} Uhr · ${slot.focus}`,
        schedule: { at, allowWhileIdle: true },
      })
    }
  })
  return out.sort((a, b) => a.schedule.at - b.schedule.at)
}

