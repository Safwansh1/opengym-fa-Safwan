// A plan as an .ics file (RFC 5545), so Apple Calendar, Outlook and Google Calendar can take
// every planned session with its training window in one import. Nothing is sent anywhere: the
// file is built from the same plan Home reads (effectiveRoutineIds + lib/training-window.js) and
// downloaded by the page.
//
// Times are floating local times (no TZID, no Z): a plan is a wall-clock thing — 17:30 at home is
// 17:30 wherever the calendar is opened — and a floating event needs no VTIMEZONE block.
//
// Google has no URL that imports a whole file, so `googleCalendarImportUrl` opens its import
// page and the page points at the downloaded file.
import { effectiveRoutineIds } from './history.js'
import { windowForDay } from './training-window.js'
import { isoOf, todayISO } from './format.js'

export const GOOGLE_CALENDAR_IMPORT_URL = 'https://calendar.google.com/calendar/r/settings/import'
export const ICS_DAYS = 120
export const ICS_FILE_NAME = 'opengym-plan.ics'

const pad = n => String(n).padStart(2, '0')
const stamp = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`
// RFC 5545 text: backslash, semicolon, comma and newlines are escaped.
const esc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
// A line longer than 75 octets is folded with a leading space.
const fold = line => {
  let out = line
  for (let i = 75; i < out.length; i += 74) out = out.slice(0, i) + '\r\n ' + out.slice(i)
  return out
}

const norm = S => ({
  ...S,
  routines: Array.isArray(S?.routines) ? S.routines.filter(Boolean) : [],
  week: S?.week || {}, dayPlan: S?.dayPlan || {},
  workouts: Array.isArray(S?.workouts) ? S.workouts.filter(Boolean) : [],
})

/**
 * The .ics text for the plan from `from` (inclusive) for `days` days. Each planned day becomes
 * one event, named after its routine(s), at the day's training window. Unflagged sessions are
 * left out, as they are on Home.
 */
export function planIcs(S, { from = todayISO(), days = ICS_DAYS } = {}) {
  const state = norm(S)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//openGym//plan//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ]
  const start = new Date(from + 'T00:00:00')
  for (let i = 0; i < days; i++) {
    const day = new Date(start)
    day.setDate(start.getDate() + i)
    const iso = isoOf(day)
    const ids = effectiveRoutineIds(state, iso, iso)
    if (!ids.length) continue
    const w = windowForDay(state, iso, iso)
    if (!w) continue
    const names = ids.map(id => state.routines.find(r => r.id === id)?.name).filter(Boolean)
    const title = names.length ? names.join(' + ') : 'Training'
    const begin = new Date(day.getTime() + w.start * 60000)
    const end = new Date(day.getTime() + Math.min(w.end, 1439) * 60000)
    lines.push(
      'BEGIN:VEVENT',
      fold(`UID:opengym-${iso}-${ids.join('-')}@opengym.local`),
      fold(`DTSTAMP:${stamp(new Date())}`),
      fold(`DTSTART:${stamp(begin)}`),
      fold(`DTEND:${stamp(end)}`),
      fold(`SUMMARY:${esc(title)}`),
      fold(`DESCRIPTION:${esc(`openGym · ${title}`)}`),
      'TRANSP:OPAQUE',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

/** Hands an .ics text to the browser as a download. No-op outside a browser. */
export function downloadIcs(text, name = ICS_FILE_NAME) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false
  const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
  return true
}

/** Download the plan and return its text (for the toast and tests). */
export function exportPlanIcs(S, options) {
  const text = planIcs(S, options)
  downloadIcs(text)
  return text
}
