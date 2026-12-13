/* The plan as an .ics feed, built inside the module container.
 *
 * This cannot import frontend/src/lib/calendar-export.js: the health-hub image is built from
 * modules/health_hub alone and has no frontend directory. The few rules it needs are repeated
 * here on purpose and kept small: fixed-week routines, the plan's training window, and the
 * work-day evening when a schedule is set. Imported calendar events that overlap move the
 * event to the end of the appointment, which is the same answer the app shows.
 *
 * Times are floating local times, as a calendar export should be. */

const pad = n => String(n).padStart(2, '0')
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

const minutesOf = (value, fallback) => {
  const m = HHMM.exec(String(value || ''))
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback
}
const timeText = minutes => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
const addDays = (iso, days) => {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + Number(days || 0))
  return d.toISOString().slice(0, 10)
}
const weekdayOf = iso => (DAY_RE.test(String(iso || '')) ? new Date(iso + 'T12:00:00').getDay() : null)

const escapeText = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const fold = line => {
  let out = line
  for (let i = 75; i < out.length; i += 74) out = out.slice(0, i) + '\r\n ' + out.slice(i)
  return out
}
const stamp = date => `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}00`

function scheduleOf(st) {
  const s = st?.schedule && typeof st.schedule === 'object' ? st.schedule : {}
  return {
    employment: s.employment === 'work' ? 'work' : 'none',
    home: minutesOf(s.home, 17 * 60),
    sleep: minutesOf(s.sleep, 23 * 60),
    workdays: Array.isArray(s.workdays)
      ? s.workdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6)
      : [1, 2, 3, 4, 5],
    activity: ['computer', 'mixed', 'physical'].includes(s.activity) ? s.activity : 'mixed'
  }
}

/** The plan-wide pair, valid only when both ends parse and end is after start. */
function baseWindow(st) {
  const w = st?.trainWindow
  if (w === null) return null
  const start = minutesOf(w?.start, 17 * 60 + 30)
  const end = minutesOf(w?.end, 19 * 60)
  return end > start ? { start, end } : { start: 17 * 60 + 30, end: 19 * 60 }
}

const roundUpHalf = n => Math.ceil(n / 30) * 30

/** The session window on one date, schedule first, calendar second. */
export function windowFor(st, iso) {
  const s = scheduleOf(st)
  const weekday = weekdayOf(iso)
  const dayWindow = s.employment === 'work' && weekday != null && s.workdays.includes(weekday)
    ? { start: roundUpHalf(Math.max(s.home, 0)), end: Math.min(24 * 60, roundUpHalf(Math.max(s.home, 0)) + 90) }
    : baseWindow(st)
  if (!dayWindow) return null
  const blocks = eventBlocksOn(st?.calendar?.events, iso)
  const hit = blocks.filter(b => b.start < dayWindow.end && b.end > dayWindow.start).sort((a, b) => b.end - a.end)[0]
  if (!hit) return dayWindow
  if (hit.allDay) return null
  const start = Math.min(hit.end, s.sleep - 30)
  if (start <= dayWindow.start || start >= s.sleep) return null
  return { start, end: Math.min(start + (dayWindow.end - dayWindow.start), s.sleep), conflict: true }
}

function eventBlocksOn(events, iso) {
  const out = []
  for (const e of Array.isArray(events) ? events : []) {
    if (!e?.start) continue
    if (e.allDay) {
      if (iso >= e.start && iso < (e.end || addDays(e.start, 1))) out.push({ start: 0, end: 1440, allDay: true })
      continue
    }
    const startMin = Number(e.startMin) || 0
    const endMin = Number.isFinite(Number(e.endMin)) ? Number(e.endMin) : Math.min(1440, startMin + 60)
    const endDate = e.end || e.start
    if (iso < e.start || iso > endDate) continue
    const from = iso === e.start ? startMin : 0
    const to = iso === endDate ? (endDate === e.start ? Math.max(endMin, startMin + 1) : Math.max(endMin, 1)) : 1440
    if (to > from) out.push({ start: from, end: Math.min(1440, to), allDay: false })
  }
  return out
}

/** The fixed-week routines on a date, honouring a one-day override. Rotation queues are not
 *  expanded here; the app's own export covers them. */
function routinesOn(st, iso) {
  const routines = Array.isArray(st?.routines) ? st.routines : []
  const byId = new Map(routines.filter(Boolean).map(r => [r.id, r]))
  const ov = st?.dayPlan?.[iso]
  if (ov === 'rest') return []
  if (ov && typeof ov === 'string' && byId.has(ov)) return [byId.get(ov)]
  const weekday = weekdayOf(iso)
  return [].concat(st?.week?.[weekday] || []).map(id => byId.get(id)).filter(Boolean)
}

export const FEED_DAYS = 120

/** The .ics text for the fixed-week plan from `from` for `days` days. */
export function planFeedIcs(st, { from, days = FEED_DAYS } = {}) {
  const start = DAY_RE.test(String(from || '')) ? from : new Date().toISOString().slice(0, 10)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//openGym//plan-feed//DE',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:openGym Trainingsplan'
  ]
  for (let i = 0; i < days; i++) {
    const iso = addDays(start, i)
    const routines = routinesOn(st, iso)
    if (!routines.length) continue
    const w = windowFor(st, iso)
    if (!w) continue
    const names = routines.map(r => r.name).filter(Boolean)
    const title = names.length ? names.join(' + ') : 'Training'
    const begin = new Date(iso + 'T00:00:00')
    const end = new Date(iso + 'T00:00:00')
    begin.setMinutes(w.start)
    end.setMinutes(w.end)
    lines.push(
      'BEGIN:VEVENT',
      fold(`UID:opengym-feed-${iso}-${routines.map(r => r.id).join('-')}@opengym.local`),
      fold(`DTSTAMP:${stamp(new Date())}`),
      fold(`DTSTART:${stamp(begin)}`),
      fold(`DTEND:${stamp(end)}`),
      fold(`SUMMARY:${escapeText(title)}`),
      fold(`DESCRIPTION:${escapeText(`openGym · ${title}${w.conflict ? ' · wegen Kalendertermin verschoben' : ''}`)}`),
      'TRANSP:OPAQUE',
      'END:VEVENT'
    )
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

/** Exposed for the route and its test: the time text for a window end. */
export { timeText }
