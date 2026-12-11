/* Time helpers. Health exports mix three kinds of timestamp: real instants (ISO with Z or an
 * offset), local wall-clock strings (no offset), and bare dates for a daily total. Everything is
 * stored as an ISO instant in UTC; the local `day` is derived with the configured timezone. That
 * makes the dedupe keys stable across a DST change and across the laptop and the phone. */

const dtfCache = new Map()
function dtf(tz) {
  let f = dtfCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
    })
    dtfCache.set(tz, f)
  }
  return f
}

function parts(ms, tz) {
  const out = {}
  for (const p of dtf(tz).formatToParts(new Date(ms))) out[p.type] = p.value
  return out
}

/** The local calendar day of an instant, YYYY-MM-DD. */
export function dayIn(ms, tz) {
  const p = parts(ms, tz)
  return `${p.year}-${p.month}-${p.day}`
}

/** Midnight of a local day, as an ISO instant. */
export function dayStartIso(day, tz) {
  const [y, m, d] = String(day).split('-').map(Number)
  return new Date(zonedTimeToUtc(y, m, d, 0, 0, 0, tz)).toISOString()
}

/** A wall-clock time in `tz` to a real instant. Two passes settle the DST edges. */
export function zonedTimeToUtc(y, mo, d, h = 0, mi = 0, s = 0, tz = 'UTC') {
  const target = Date.UTC(y, mo - 1, d, h, mi, s)
  let ms = target
  for (let i = 0; i < 2; i++) {
    const p = parts(ms, tz)
    const asLocal = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day),
      Number(p.hour) % 24, Number(p.minute), Number(p.second))
    ms = target - (asLocal - ms)
  }
  return ms
}

const ISO_TAIL = /(?:Z|[+-]\d{2}:?\d{2})$/i

/** Parse a timestamp. Returns epoch ms or null. */
export function parseDate(value, tz = 'UTC') {
  if (value == null) return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? value : value > 1e9 ? value * 1000 : null
  }
  let s = String(value).trim()
  if (!s) return null
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s)
    return s.length >= 13 ? n : n * 1000
  }
  if (ISO_TAIL.test(s)) {
    const ms = Date.parse(s.replace(' ', 'T'))
    return Number.isFinite(ms) ? ms : null
  }
  // 2026-12-09, 2026-12-09 07:30, 2026/12/09 07:30:15
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(s)
  if (m) {
    return zonedTimeToUtc(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), tz)
  }
  // 09.12.2026 07:30 (German) or 12/09/2026 07:30 (US); a day above 12 settles it, otherwise US.
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s)
  if (m) {
    const a = +m[1], b = +m[2]
    // A dotted date is European (day first); a slash is ambiguous and only an impossible month
    // settles it, otherwise the US reading is kept.
    const dayFirst = m[0].includes('.') ? true : (a > 12 && b <= 12)
    const day = dayFirst ? a : b
    const month = dayFirst ? b : a
    return zonedTimeToUtc(+m[3], month, day, +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), tz)
  }
  // 07:30 or 07:30:15 on a date column of its own: noon is the least wrong anchor.
  m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s)
  if (m) {
    const today = dayIn(Date.now(), tz).split('-').map(Number)
    return zonedTimeToUtc(today[0], today[1], today[2], +m[1], +m[2], +(m[3] || 0), tz)
  }
  const fallback = Date.parse(s)
  return Number.isFinite(fallback) ? fallback : null
}

/** "1:02:03" or "12:34" (mm:ss) or a plain number of `unit`. */
export function parseDurationSec(value, unit = 'auto') {
  if (value == null) return null
  const s = String(value).trim()
  if (!s) return null
  const clock = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s)
  if (clock) {
    return clock[3] != null
      ? +clock[1] * 3600 + +clock[2] * 60 + +clock[3]
      : +clock[1] * 60 + +clock[2]
  }
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n)) return null
  if (unit === 'min') return Math.round(n * 60)
  if (unit === 'hour' || unit === 'h') return Math.round(n * 3600)
  if (unit === 'sec' || unit === 's') return Math.round(n)
  // No hint: a value under 24 is more likely minutes for a workout export, above it seconds.
  return n < 24 ? Math.round(n * 60) : Math.round(n)
}

/** Sleep duration in minutes. Accepts "7:32", "7h 32m", 7.5 (hours) or 452 (minutes). */
export function parseSleepMinutes(value, headerHint = '') {
  if (value == null) return null
  const s = String(value).trim()
  if (!s) return null
  const hms = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(s)
  if (hms) {
    return hms[3] != null ? +hms[1] * 60 + +hms[2] : +hms[1] * 60 + +hms[2]
  }
  const hm = /^(\d+)\s*h(?:\s*(\d+)\s*m)?$/i.exec(s)
  if (hm) return +hm[1] * 60 + +(hm[2] || 0)
  // German spellings: "7 Std. 25 Min.", "1 Stunde 30 Minuten".
  if (/\d\s*(?:std|stunde|min\b|minute)/i.test(s)) {
    const hPart = /(\d+(?:[.,]\d+)?)\s*(?:std\.?|stunden?|h)\b/i.exec(s)
    const mPart = /(\d+(?:[.,]\d+)?)\s*(?:min\.?|minuten?|m)\b/i.exec(s)
    if (hPart || mPart) {
      const hours = hPart ? Number(hPart[1].replace(',', '.')) : 0
      const mins = mPart ? Number(mPart[1].replace(',', '.')) : 0
      return Math.round(hours * 60 + mins)
    }
  }
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n)) return null
  if (/hour|stunde|\bh\b/i.test(headerHint) || n <= 24) return Math.round(n * 60)
  if (/sec|sek/i.test(headerHint)) return Math.round(n / 60)
  return Math.round(n)
}

export const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const iso = ms => new Date(ms).toISOString()
