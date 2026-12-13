// Daily flow: the work day, the commute, the imported calendar, and the free time they leave
// for training, steps and small mobility impulses.
//
// Everything here is pure and works in minutes after local midnight, like lib/training-window.js.
// The schedule lives in `S.schedule` (synced with the profile), the imported calendar in
// `S.calendar` (also synced, parsed from .ics by the same helpers used in the settings page and
// by the Health Hub). Nothing is sent anywhere: an .ics URL is only fetched when the person asks.
//
// The three jobs of this file:
//   1. turn a schedule into free windows and a sensible training window (work mode only, so the
//      old 17:30 default and the whole-day freedom stay exactly as they were for everyone else),
//   2. decide whether a calendar event blocks a window and where the next free slot is,
//   3. turn the job and the last weeks of steps into a step goal and the optional home impulses.

export const SCHEDULE_DEFAULT = {
  employment: 'none', // 'none' | 'work'
  wake: '07:00',
  sleep: '23:00',
  leave: '07:30',
  workStart: '08:00',
  workEnd: '16:30',
  home: '17:00',
  lunchFrom: '12:00',
  lunchTo: '12:30',
  workdays: [1, 2, 3, 4, 5],
  activity: 'mixed', // 'computer' | 'mixed' | 'physical'
  impulses: false // optional morning, midday and evening mobility tasks
}

export const ACTIVITY_TYPES = ['computer', 'mixed', 'physical']
export const TRAINING_SLOT_MINUTES = 90 // the smallest gap the slot finder prefers
export const STEP_GOAL_MIN = 8500
export const STEP_GOAL_MAX = 10000

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

/** “17:30” as minutes after midnight, or null. Same rule as lib/training-window.js. */
export function parseScheduleTime(value) {
  if (typeof value !== 'string') return null
  const m = HHMM.exec(value)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Minutes after midnight as “HH:MM”, wrapped into one day. */
export function scheduleTime(minutes) {
  const m = ((Math.round(Number(minutes) || 0) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

const timeOf = (value, fallback) => {
  const n = parseScheduleTime(value)
  return n == null ? fallback : n
}

const clampDay = n => Math.max(0, Math.min(1440, Math.round(n)))

/** getDay() of a YYYY-MM-DD, 0 = Sunday. */
export function weekdayOf(iso) {
  if (!DAY_RE.test(String(iso || ''))) return null
  return new Date(iso + 'T12:00:00').getDay()
}

/** The next date, a pure ISO-day walk. */
export function addDaysIso(iso, days) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + Number(days || 0))
  return d.toISOString().slice(0, 10)
}

/** A complete, validated schedule. Anything missing or unusable falls back to the default. */
export function normaliseSchedule(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const employment = s.employment === 'work' ? 'work' : 'none'
  const activity = ACTIVITY_TYPES.includes(s.activity) ? s.activity : SCHEDULE_DEFAULT.activity
  const workdays = Array.isArray(s.workdays)
    ? [...new Set(s.workdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
    : [...SCHEDULE_DEFAULT.workdays]
  const read = (key, fallback) => scheduleTime(timeOf(s[key], parseScheduleTime(fallback)))
  return {
    employment,
    wake: read('wake', SCHEDULE_DEFAULT.wake),
    sleep: read('sleep', SCHEDULE_DEFAULT.sleep),
    leave: read('leave', SCHEDULE_DEFAULT.leave),
    workStart: read('workStart', SCHEDULE_DEFAULT.workStart),
    workEnd: read('workEnd', SCHEDULE_DEFAULT.workEnd),
    home: read('home', SCHEDULE_DEFAULT.home),
    lunchFrom: read('lunchFrom', SCHEDULE_DEFAULT.lunchFrom),
    lunchTo: read('lunchTo', SCHEDULE_DEFAULT.lunchTo),
    workdays: workdays.length ? workdays : [...SCHEDULE_DEFAULT.workdays],
    activity,
    impulses: s.impulses === true
  }
}

/** Whether the given weekday is a workday in this schedule. */
export function isWorkday(schedule, weekday) {
  if (normaliseSchedule(schedule).employment !== 'work') return false
  return normaliseSchedule(schedule).workdays.includes(weekday)
}

const minOf = (schedule, key) => parseScheduleTime(normaliseSchedule(schedule)[key]) ?? 0

/**
 * The blocks the job fills on one weekday, in minutes: the commute there and back, the work
 * itself and the lunch break. Empty on a day off and without a job.
 */
export function workBlocks(schedule, weekday) {
  const s = normaliseSchedule(schedule)
  if (s.employment !== 'work' || !s.workdays.includes(weekday)) return []
  const leave = minOf(s, 'leave')
  const workStart = minOf(s, 'workStart')
  const workEnd = minOf(s, 'workEnd')
  const home = minOf(s, 'home')
  const lunchFrom = minOf(s, 'lunchFrom')
  const lunchTo = minOf(s, 'lunchTo')
  const out = []
  const push = (start, end, kind) => { if (end > start) out.push({ start, end, kind }) }
  push(leave, workStart, 'commute')
  push(workStart, workEnd, 'work')
  if (lunchFrom >= workStart && lunchTo > lunchFrom && lunchTo <= workEnd) push(lunchFrom, lunchTo, 'lunch')
  push(workEnd, home, 'commute')
  return out.sort((a, b) => a.start - b.start)
}

/** Sorted, merged intervals. */
export function mergeIntervals(intervals) {
  const list = (intervals || [])
    .map(i => ({ ...i, start: Math.max(0, Number(i.start) || 0), end: Math.min(1440, Number(i.end) || 0) }))
    .filter(i => i.end > i.start)
    .sort((a, b) => a.start - b.start)
  const out = []
  for (const i of list) {
    const last = out[out.length - 1]
    if (last && i.start <= last.end) last.end = Math.max(last.end, i.end)
    else out.push({ ...i })
  }
  return out
}

/** The gaps between `busy` inside [from, to]. */
export function gapsIn(from, to, busy) {
  const start = Math.max(0, Number(from) || 0)
  const end = Math.min(1440, Number(to) || 0)
  if (end <= start) return []
  const blocks = mergeIntervals((busy || []).filter(b => b.end > start && b.start < end))
  const out = []
  let cursor = start
  for (const b of blocks) {
    if (b.start > cursor) out.push({ start: cursor, end: Math.min(b.start, end) })
    cursor = Math.max(cursor, b.end)
  }
  if (cursor < end) out.push({ start: cursor, end })
  return out.filter(w => w.end - w.start >= 10)
}

/**
 * The free windows of one weekday: the whole waking day without a job, and the time around
 * work and the commute when there is one. The sleep window is never free time.
 */
export function freeWindows(schedule, weekday) {
  const s = normaliseSchedule(schedule)
  const wake = timeOf(s.wake, 420)
  const sleep = timeOf(s.sleep, 1380)
  const end = sleep > wake ? sleep : 1440
  if (s.employment !== 'work' || !s.workdays.includes(weekday)) return [{ start: wake, end }]
  return gapsIn(wake, end, workBlocks(s, weekday))
}

const fits = (w, duration) => w.end - w.start >= Math.min(duration, 30)

/**
 * The free window a session of `duration` minutes should use. The evening after work wins,
 * then the morning before leaving, then the longest remaining gap. Null without a job.
 */
export function preferredFreeWindow(schedule, weekday, duration = TRAINING_SLOT_MINUTES) {
  const s = normaliseSchedule(schedule)
  if (s.employment !== 'work' || !s.workdays.includes(weekday)) return null
  const windows = freeWindows(s, weekday)
  if (!windows.length) return null
  const evening = windows.filter(w => w.start >= 12 * 60 && fits(w, duration))
  const morning = windows.filter(w => w.start < 12 * 60 && fits(w, duration))
  const pool = evening.length ? evening : morning.length ? morning : windows
  return pool.reduce((best, w) => (w.end - w.start > best.end - best.start ? w : best), pool[0])
}

const roundHalfHour = n => Math.round(n / 30) * 30

/**
 * The training window the work day suggests: the start of the best free window, rounded to the
 * half hour, and `duration` minutes of it (never past the window). Null on a day off, because
 * the plan's own window is the right answer there.
 */
export function scheduledTrainingWindow(schedule, iso, duration = TRAINING_SLOT_MINUTES) {
  const s = normaliseSchedule(schedule)
  if (s.employment !== 'work') return null
  const weekday = weekdayOf(iso)
  if (weekday == null || !s.workdays.includes(weekday)) return null
  const w = preferredFreeWindow(s, weekday, duration)
  if (!w) return null
  let start = roundHalfHour(w.start)
  if (start < w.start) start += 30
  const end = Math.min(w.end, start + duration)
  if (end - start < 30) return null
  return { start, end }
}

/* ------------------------------------------------------------------ calendar */

const pad = n => String(n).padStart(2, '0')
const icsDay = d => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`

/** RFC 5545 folds long lines; undo that before reading property lines. */
export function unfoldIcs(text) {
  const raw = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const lines = []
  for (const line of raw) {
    if (/^[ \t]/.test(line) && lines.length) lines[lines.length - 1] += line.slice(1)
    else lines.push(line)
  }
  return lines
}

const valueOf = line => {
  const i = line.indexOf(':')
  return i < 0 ? { head: line, value: '' } : { head: line.slice(0, i), value: line.slice(i + 1) }
}

const looksAllDay = (head, value) => /VALUE=DATE(?!-TIME)/i.test(head) || /^\d{8}$/.test(String(value || '').trim())

function localPartsOf(date) {
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    minutes: date.getHours() * 60 + date.getMinutes()
  }
}

/** An .ics date or date-time as { date: 'YYYY-MM-DD', minutes, allDay }. */
export function parseIcsMoment(head, value) {
  const v = String(value || '').trim()
  if (looksAllDay(head, v)) {
    const m = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v)
    return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, minutes: 0, allDay: true } : null
  }
  const m = /^(\d{4})-?(\d{2})-?(\d{2})T(\d{2})[:\-]?(\d{2})(?:[:\-]?(\d{2}))?(Z)?$/.exec(v)
  if (!m) return null
  const [, y, mo, d, h, mi, , z] = m
  if (z) {
    const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)))
    return { ...localPartsOf(date), allDay: false }
  }
  return { date: `${y}-${mo}-${d}`, minutes: Number(h) * 60 + Number(mi), allDay: false }
}

const dayDiff = (a, b) => Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 86400000)

const BYDAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 }

/** A simple RRULE (DAILY or WEEKLY, with COUNT, UNTIL or BYDAY) as occurrence dates. */
function occurrencesOf(rrule, startDate) {
  const freq = (/FREQ=(\w+)/i.exec(rrule) || [])[1]?.toUpperCase()
  if (!freq) return [startDate]
  const count = Number((/COUNT=(\d+)/i.exec(rrule) || [])[1]) || 0
  const untilMatch = /UNTIL=(\d{4})-?(\d{2})-?(\d{2})/i.exec(rrule)
  const until = untilMatch ? `${untilMatch[1]}-${untilMatch[2]}-${untilMatch[3]}` : null
  const byday = ((/BYDAY=([^;]+)/i.exec(rrule) || [])[1] || '')
    .split(',').map(x => BYDAY[x.trim().slice(-2).toUpperCase()]).filter(n => Number.isInteger(n))
  if (!['DAILY', 'WEEKLY'].includes(freq)) return [startDate]
  const out = []
  const cap = count > 0 ? Math.min(count, 120) : 120
  for (let i = 0, day = startDate; i < 400 && out.length < cap; i++, day = addDaysIso(day, 1)) {
    if (until && day > until) break
    if (freq === 'WEEKLY') {
      if (byday.length ? !byday.includes(weekdayOf(day)) : dayDiff(day, startDate) % 7 !== 0) continue
    }
    out.push(day)
    if (!until && !count && out.length >= 120) break
  }
  return out.length ? out : [startDate]
}

/**
 * The VEVENTs of an .ics text as our own small shape:
 *   timed    { id, summary, start, startMin, end, endMin, allDay: false }
 *   all day  { id, summary, start, end, allDay: true }   (end is exclusive)
 * Times without a Z stay floating local times, which is how a calendar exports them. A missing
 * DTEND is one hour (timed) or one day (all day). Recurring events expand to at most 120 dates.
 */
export function parseIcs(text) {
  const lines = unfoldIcs(text)
  const events = []
  let cur = null
  let inEvent = false
  for (const line of lines) {
    const upper = line.toUpperCase()
    if (upper === 'BEGIN:VEVENT') { cur = { exdates: [] }; inEvent = true; continue }
    if (upper === 'END:VEVENT') {
      inEvent = false
      if (!cur) continue
      const summary = String(cur.summary || '').trim() || 'Termin'
      const uid = String(cur.uid || '').trim() || `${cur.start || ''}-${summary}`
      const baseStart = cur.start
      const baseEnd = cur.end || null
      const baseEvent = {
        id: uid, summary,
        start: baseStart?.date || null, startMin: baseStart?.minutes || 0,
        end: baseEnd?.date || baseStart?.date || null, endMin: baseEnd?.minutes ?? null,
        allDay: !!(cur.start?.allDay || cur.allDay)
      }
      if (!baseEvent.start) { cur = null; continue }
      const dates = cur.rrule ? occurrencesOf(cur.rrule, baseEvent.start) : [baseEvent.start]
      for (const date of dates) {
        if (cur.exdates.includes(date)) continue
        if (baseEvent.allDay) {
          const span = baseEvent.end && baseEvent.end > baseEvent.start ? dayDiff(baseEvent.end, baseEvent.start) : 1
          events.push({ ...baseEvent, id: `${uid}:${date}`, start: date, end: addDaysIso(date, Math.max(1, span)) })
        } else {
          const night = baseEvent.end && baseEvent.end > baseEvent.start ? dayDiff(baseEvent.end, baseEvent.start) : 0
          const endDate = addDaysIso(date, night)
          const endMin = baseEvent.endMin ?? Math.min(1439, baseEvent.startMin + 60)
          events.push({ ...baseEvent, id: `${uid}:${date}`, start: date, end: endDate, startMin: baseEvent.startMin, endMin })
        }
      }
      cur = null
      continue
    }
    if (!inEvent || !cur) continue
    const { head, value } = valueOf(line)
    const key = head.split(';')[0].trim().toUpperCase()
    if (key === 'SUMMARY') cur.summary = value
    else if (key === 'UID') cur.uid = value
    else if (key === 'DTSTART') cur.start = parseIcsMoment(head, value)
    else if (key === 'DTEND') cur.end = parseIcsMoment(head, value)
    else if (key === 'RRULE') cur.rrule = value
    else if (key === 'EXDATE') {
      for (const part of String(value).split(',')) {
        const m = parseIcsMoment(head, part)
        if (m) cur.exdates.push(m.date)
      }
    }
  }
  return events
}

/** The calendar blocks that touch one day: all-day events cover the whole day. */
export function eventBlocksOn(events, iso) {
  const out = []
  for (const e of Array.isArray(events) ? events : []) {
    if (!e || !e.start) continue
    if (e.allDay) {
      if (iso >= e.start && iso < (e.end || addDaysIso(e.start, 1))) out.push({ start: 0, end: 1440, allDay: true, summary: e.summary })
      continue
    }
    const startMin = Number(e.startMin) || 0
    const endMin = Number.isFinite(Number(e.endMin)) ? Number(e.endMin) : Math.min(1440, startMin + 60)
    const endDate = e.end || e.start
    if (iso < e.start || iso > endDate) continue
    const from = iso === e.start ? startMin : 0
    const to = iso === endDate ? (endDate === e.start ? Math.max(endMin, startMin + 1) : Math.max(endMin, 1)) : 1440
    if (to > from) out.push({ start: from, end: Math.min(1440, to), allDay: false, summary: e.summary })
  }
  return out
}

/* ------------------------------------------------------------- free slots */

/**
 * The first stretch of `duration` minutes inside `windows` that no block covers, at or after
 * `after`. Null when there is none left that day.
 */
export function findFreeSlot(windows, blocks, duration, after = 0) {
  const need = Math.max(15, Number(duration) || TRAINING_SLOT_MINUTES)
  const busy = mergeIntervals(blocks || [])
  const starts = (windows || []).map(w => Math.max(w.start, Number(after) || 0)).sort((a, b) => a - b)
  for (const windowStart of starts) {
    const window = (windows || []).find(w => windowStart >= w.start && windowStart < w.end)
    if (!window) continue
    let cursor = windowStart
    for (const b of busy) {
      if (b.end <= cursor) continue
      if (b.start >= window.end) break
      if (b.start - cursor >= need) return { start: cursor, end: cursor + need }
      cursor = Math.max(cursor, b.end)
    }
    if (window.end - cursor >= need) return { start: cursor, end: Math.min(window.end, cursor + need) }
  }
  return null
}

/**
 * The same-day window with a calendar conflict resolved: unchanged when nothing overlaps,
 * moved to the next free slot when one is left, and `blocked` with a `suggested` day when the
 * whole day is taken (an all-day event, or a day packed with appointments).
 */
export function calendarWindowFor(schedule, events, iso, base, duration = null) {
  if (!base) return base
  const blocks = eventBlocksOn(events, iso)
  const overlapping = blocks.filter(b => b.start < base.end && b.end > base.start)
  if (!overlapping.length) return base
  const length = Math.max(30, Number(duration) || (base.end - base.start))
  const windows = freeWindows(schedule, weekdayOf(iso))
  const slot = findFreeSlot(windows, blocks, length, base.start)
  if (slot) return { start: slot.start, end: slot.end, conflict: true, movedFrom: { start: base.start, end: base.end } }
  const suggested = nextFreeDay(schedule, events, iso, length)
  return { ...base, conflict: true, blocked: true, suggested }
}

/** German weekday short name, for the note and the Health Hub. */
export const DAYFLOW_DAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']

/**
 * The visible note a calendar conflict earns, or '' when nothing moved. Same-day moves name the
 * new time; a swallowed day names the next free weekday and its time.
 */
export function calendarNote(window, iso = null) {
  if (!window || !window.conflict) return ''
  const day = iso ? weekdayOf(iso) : null
  if (window.blocked) {
    const suggestion = window.suggested
    if (!suggestion) return '📅 Der Kalender belegt diesen Tag.'
    const wd = weekdayOf(suggestion.iso)
    return `📅 Kalender belegt den Tag. Nächster freier Termin: ${DAYFLOW_DAY_SHORT[wd] ?? ''}., ${scheduleTime(suggestion.start)} Uhr`
  }
  if (window.movedFrom) {
    const prefix = day == null ? '' : `${DAYFLOW_DAY_SHORT[day]}., `
    return `📅 Training wegen Kalendertermin automatisch auf ${prefix}${scheduleTime(window.start)} Uhr verschoben`
  }
  return ''
}

/**
 * The next day with a free slot of `duration` minutes, looking forward from the day after
 * `fromIso` (at most `days` days). On a workday the work day's free windows decide; on a day
 * off the 17:00–18:30 evening is the candidate.
 */
export function nextFreeDay(schedule, events, fromIso, duration = TRAINING_SLOT_MINUTES, days = 14) {
  const s = normaliseSchedule(schedule)
  for (let i = 1; i <= days; i++) {
    const iso = addDaysIso(fromIso, i)
    const weekday = weekdayOf(iso)
    const windows = s.employment === 'work' && s.workdays.includes(weekday)
      ? freeWindows(s, weekday)
      : [{ start: 17 * 60, end: 18 * 60 + 30 }]
    const slot = findFreeSlot(windows, eventBlocksOn(events, iso), duration, windows[0]?.start || 0)
    if (slot) return { iso, start: slot.start, end: slot.end }
  }
  return null
}

/* --------------------------------------------------------------- step goal */

/**
 * The daily step goal for the job. A sitting job with a low average gets the top of the
 * 8,500–10,000 band, a physical one the bottom; the goal never leaves the band.
 */
export function stepGoalFor({ activity = 'mixed', avgSteps = 0 } = {}) {
  const act = ACTIVITY_TYPES.includes(activity) ? activity : 'mixed'
  const avg = Number(avgSteps) > 0 ? Number(avgSteps) : 0
  let goal
  if (act === 'physical') goal = 8500
  else if (act === 'mixed') goal = avg && avg < 7000 ? 9000 : 8500
  else goal = avg < 5000 ? 10000 : avg < 7000 ? 9500 : avg < 8500 ? 9000 : 8500
  return Math.max(STEP_GOAL_MIN, Math.min(STEP_GOAL_MAX, Math.round(goal / 100) * 100))
}

/* ---------------------------------------------------------------- impulses */

/**
 * The optional home impulses: a short morning activation after waking, an office/midday break
 * on workdays only, and a back and neck reset before sleep. Each one is data; the UI turns it
 * into a task when the person asks for it. Skipping one never touches the training streak.
 */
export function mobilityImpulses(schedule, weekday) {
  const s = normaliseSchedule(schedule)
  const wake = timeOf(s.wake, 420)
  const sleep = timeOf(s.sleep, 1380)
  const out = []
  const morningStart = clampDay(wake + 5)
  out.push({ id: 'morning', day: 'daily', start: morningStart, end: clampDay(morningStart + 8), minutes: 8 })
  if (s.employment === 'work' && s.workdays.includes(weekday)) {
    const midday = clampDay(timeOf(s.lunchFrom, 720))
    out.push({ id: 'midday', day: 'workdays', start: midday, end: clampDay(midday + 8), minutes: 8 })
  }
  const eveningEnd = clampDay(Math.max(wake + 60, sleep - 3))
  const eveningStart = clampDay(Math.min(eveningEnd - 5, sleep - 15))
  out.push({ id: 'evening', day: 'daily', start: eveningStart, end: eveningEnd, minutes: Math.max(5, eveningEnd - eveningStart) })
  return out
}
