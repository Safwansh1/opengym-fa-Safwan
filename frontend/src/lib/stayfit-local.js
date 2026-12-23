// The phone's own Stay Fit + chronicle (local-first, Step P2b): meals, medications and
// illness days kept in opengym-stayfit.json on this device, each entry with a stable
// clientId, an updatedAt and an optional deletedAt tombstone. The server stays the
// source when reachable; offline this store is what the screens read and write, and
// Phase 4 pushes it up idempotently (clientId + LWW merge here mirrors that rule).
// Pure data logic only — persistence (readJsonFile/writeJsonFile) lives in the screens.

export const STAYFIT_LOCAL_FILE = 'opengym-stayfit.json'
export const MED_FREQUENCIES = ['daily', 'weekly', 'monthly', 'as_needed', '1x', '2x', '3x', '6x']
export const MED_KINDS = ['supplement', 'standard', 'important', 'once']

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86400000
const KINDS = ['meals', 'medications', 'illnessDays']

const newId = () => {
  try { return globalThis.crypto?.randomUUID?.() || '' } catch { return '' }
}
const fallbackId = now => `local-${now}-${Math.random().toString(36).slice(2, 10)}`
const str = (v, max) => String(v ?? '').trim().slice(0, max)
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0)
const bad = msg => { throw new Error(msg) }
const dayOk = (v, label) => {
  const s = String(v || '').trim()
  if (s && !DAY_RE.test(s)) bad(`${label} must be YYYY-MM-DD`)
  return s
}

export function emptyStayFitLocal() {
  return { meals: [], medications: [], illnessDays: [] }
}

/** A store-shaped copy of whatever was persisted (invalid entries dropped). */
export function cleanStayFitLocal(input) {
  const out = emptyStayFitLocal()
  if (!input || typeof input !== 'object') return out
  for (const kind of KINDS) {
    if (!Array.isArray(input[kind])) continue
    out[kind] = input[kind].filter(e => e && typeof e === 'object' && typeof e.clientId === 'string' && e.clientId)
  }
  return out
}

const upsert = (store, kind, entry) => {
  const s = cleanStayFitLocal(store)
  const i = s[kind].findIndex(e => e.clientId === entry.clientId)
  if (i >= 0) s[kind][i] = entry
  else s[kind].push(entry)
  return s
}

export function upsertMeal(store, input = {}, { now = Date.now(), idFn = null } = {}) {
  const day = dayOk(input.day, 'day')
  if (!DAY_RE.test(day)) bad('day must be YYYY-MM-DD')
  const name = str(input.name, 120)
  if (!name) bad('meal name is required')
  const kcal = num(input.kcal)
  if (!(kcal >= 0)) bad('kcal must be a number')
  const clientId = str(input.clientId, 80) || (idFn ? idFn() : newId()) || fallbackId(now)
  const clean = cleanStayFitLocal(store)
  const prev = clean.meals.find(m => m.clientId === clientId)
  return upsert(clean, 'meals', {
    clientId,
    day,
    slot: str(input.slot, 20) || prev?.slot || 'lunch',
    name,
    kcal,
    protein_g: num(input.protein_g ?? prev?.protein_g),
    carbs_g: num(input.carbs_g ?? prev?.carbs_g),
    fat_g: num(input.fat_g ?? prev?.fat_g),
    fiber_g: num(input.fiber_g ?? prev?.fiber_g),
    serverId: input.serverId ?? prev?.serverId ?? null,
    pushedAt: null,
    updatedAt: now,
    deletedAt: null
  })
}

export function upsertMedication(store, input = {}, { now = Date.now(), idFn = null } = {}) {
  const name = str(input.name, 100)
  if (!name) bad('medication name is required')
  const frequency = str(input.frequency, 20) || 'daily'
  if (!MED_FREQUENCIES.includes(frequency)) bad('unknown frequency')
  const startDay = dayOk(input.startDay ?? input.start_day, 'start day')
  const endDay = dayOk(input.endDay ?? input.end_day, 'end day')
  if (startDay && endDay && endDay < startDay) bad('end day is before start day')
  const clientId = str(input.clientId, 80) || (idFn ? idFn() : newId()) || fallbackId(now)
  const prev = cleanStayFitLocal(store).medications.find(m => m.clientId === clientId)
  return upsert(store, 'medications', {
    clientId,
    name,
    kind: MED_KINDS.includes(input.kind) ? input.kind : '',
    dose: str(input.dose, 60),
    schedule: str(input.schedule, 80),
    frequency,
    startDay,
    endDay,
    notes: str(input.notes, 500),
    active: input.active === false || input.active === 0 ? false : true,
    serverId: input.serverId ?? prev?.serverId ?? null,
    pushedAt: null,
    updatedAt: now,
    deletedAt: null
  })
}

export function upsertIllnessDay(store, input = {}, { now = Date.now(), idFn = null } = {}) {
  const day = dayOk(input.day, 'day')
  if (!DAY_RE.test(day)) bad('day must be YYYY-MM-DD')
  const clean = cleanStayFitLocal(store)
  // One entry per day locally too: an existing day keeps its clientId.
  const prev = clean.illnessDays.find(d => d.day === day && !d.deletedAt)
  const clientId = str(input.clientId, 80) || prev?.clientId || (idFn ? idFn() : newId()) || fallbackId(now)
  const symptoms = (Array.isArray(input.symptoms) ? input.symptoms : [])
    .map(s => str(s, 60)).filter(Boolean).slice(0, 20)
  const painRaw = input.pain == null || input.pain === '' ? null : Math.round(Number(input.pain))
  const durRaw = Math.round(Number(input.durationDays ?? input.duration_days))
  return upsert(clean, 'illnessDays', {
    clientId,
    day,
    symptoms,
    kind: str(input.kind, 60),
    pain: painRaw != null && painRaw >= 1 && painRaw <= 10 ? painRaw : null,
    durationDays: Number.isFinite(durRaw) && durRaw >= 1 ? Math.min(365, durRaw) : 1,
    cause: str(input.cause, 500),
    meds: str(input.meds, 500),
    notes: str(input.notes, 500),
    serverId: input.serverId ?? prev?.serverId ?? null,
    pushedAt: null,
    updatedAt: now,
    deletedAt: null
  })
}

/** Marks an entry deleted at `now` (creating a minimal tombstone for unknown ids,
 * e.g. a server entry deleted while offline under a `srv-<id>` clientId). */
export function tombstoneEntry(store, kind, clientId, now = Date.now(), patch = {}) {
  if (!KINDS.includes(kind)) bad('unknown kind')
  const s = cleanStayFitLocal(store)
  const i = s[kind].findIndex(e => e.clientId === clientId)
  if (i >= 0) {
    s[kind][i] = { ...s[kind][i], ...patch, pushedAt: null, updatedAt: Math.max(now, Number(s[kind][i].updatedAt) || 0), deletedAt: now }
  } else {
    s[kind].push({ clientId, ...patch, pushedAt: null, updatedAt: now, deletedAt: now })
  }
  return s
}

const winner = (a, b) => {
  if (!a) return b
  if (!b) return a
  if ((b.updatedAt || 0) !== (a.updatedAt || 0)) return (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a
  return b.deletedAt ? b : a
}

/** Last-write-wins merge per clientId across all three kinds (tombstones included). */
export function mergeStayFitLocal(a, b) {
  const out = emptyStayFitLocal()
  for (const kind of KINDS) {
    const byId = new Map()
    for (const e of [...cleanStayFitLocal(a)[kind], ...cleanStayFitLocal(b)[kind]]) {
      byId.set(e.clientId, winner(byId.get(e.clientId), e))
    }
    out[kind] = [...byId.values()]
  }
  return out
}

/** Drops tombstones older than the window (live entries never pruned here). */
export function pruneStayFitLocal(store, { now = Date.now(), tombstoneDays = 90 } = {}) {
  const s = cleanStayFitLocal(store)
  const cutoff = now - tombstoneDays * DAY_MS
  for (const kind of KINDS) {
    s[kind] = s[kind].filter(e => !(e.deletedAt && Number(e.deletedAt) < cutoff))
  }
  return s
}

const alive = e => !e.deletedAt

export function mealsForDay(store, day) {
  return cleanStayFitLocal(store).meals
    .filter(m => alive(m) && m.day === day)
    .sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0))
}

export function mealTotalsForDay(store, day) {
  const meals = mealsForDay(store, day)
  const sum = k => meals.reduce((a, m) => a + num(m[k]), 0)
  return {
    kcal: Math.round(sum('kcal')),
    protein_g: Math.round(sum('protein_g') * 10) / 10,
    carbs_g: Math.round(sum('carbs_g') * 10) / 10,
    fat_g: Math.round(sum('fat_g') * 10) / 10,
    fiber_g: Math.round(sum('fiber_g') * 10) / 10,
    meals: meals.length
  }
}

export function activeMedications(store, day) {
  return cleanStayFitLocal(store).medications
    .filter(m => alive(m) && m.active !== false
      && (!m.startDay || m.startDay <= day) && (!m.endDay || m.endDay >= day))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
}

export function illnessInRange(store, from, to) {
  return cleanStayFitLocal(store).illnessDays
    .filter(d => alive(d) && d.day >= from && d.day <= to)
    .sort((a, b) => b.day.localeCompare(a.day))
}

/** Totals for builder lines (per-100 nutrient fields on each line's food). */
export function mealTotalsFromLines(lines = []) {
  const sum = k => (Array.isArray(lines) ? lines : []).reduce((a, l) => {
    const per100 = num(l?.food?.[k])
    return a + (num(l?.qty) / 100) * per100
  }, 0)
  const r1 = v => Math.round(v * 10) / 10
  return {
    kcal: Math.round(sum('kcal100')),
    protein_g: r1(sum('protein100')),
    carbs_g: r1(sum('carbs100')),
    fat_g: r1(sum('fat100')),
    fiber_g: r1(sum('fiber100'))
  }
}

const addDaysISO = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** The doctor-summary shape (server doctorSummary) computed from local data only:
 * local illness/meds plus the day rows buildLocalOverview produced. */
export function doctorSummaryFromLocal(store, dailyRows = [], days = 30, today) {
  const n = Number(days)
  if (![7, 14, 30].includes(n)) bad('days must be 7, 14 or 30')
  if (!DAY_RE.test(String(today || ''))) bad('today must be YYYY-MM-DD')
  const from = addDaysISO(today, -(n - 1))
  const rows = (Array.isArray(dailyRows) ? dailyRows : []).filter(r => r.day >= from && r.day <= today)
  const avgOf = col => {
    const vs = rows.filter(r => r[col] != null).map(r => Number(r[col])).filter(Number.isFinite)
    return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length * 10) / 10 : null
  }
  return {
    days: n,
    from,
    to: today,
    illness: illnessInRange(store, from, today)
      .map(d => ({ day: d.day, symptoms: d.symptoms || [], cause: d.cause || '', meds: d.meds || '', notes: d.notes || '' })),
    medications: activeMedications(store, today).map(m => ({
      name: m.name, dose: m.dose || '', schedule: m.schedule || '', frequency: m.frequency || 'daily',
      start_day: m.startDay || '', end_day: m.endDay || '', notes: m.notes || ''
    })),
    vitals: {
      sleepAvgMin: avgOf('sleep_min'),
      restingHrAvg: avgOf('resting_hr'),
      hrAvg: avgOf('hr_avg'),
      spo2Avg: avgOf('spo2_avg'),
      stepsAvg: avgOf('steps'),
      daysWithData: rows.filter(r => r.sleep_min != null || r.steps != null || r.hr_avg != null).length
    }
  }
}

/* ---------------------------------------------------------- Phase-4 push -- */

// An entry is pending when the server has not confirmed its current stamp yet
// (never pushed, or edited/deleted after the last confirmed push).
const pending = e => e.pushedAt == null || (Number(e.updatedAt) || 0) > Number(e.pushedAt || 0)

export function pendingSyncEntries(store) {
  const s = cleanStayFitLocal(store)
  return {
    meals: s.meals.filter(pending),
    medications: s.medications.filter(pending),
    illnessDays: s.illnessDays.filter(pending)
  }
}

/** The /sync-local body: pending entries in the server's field shapes. */
export function buildSyncPayload(store) {
  const p = pendingSyncEntries(store)
  return {
    meals: p.meals.map(m => ({
      clientId: m.clientId, day: m.day, slot: m.slot, name: m.name, kcal: m.kcal,
      protein_g: m.protein_g, carbs_g: m.carbs_g, fat_g: m.fat_g, fiber_g: m.fiber_g,
      updatedAt: m.updatedAt, deletedAt: m.deletedAt || null
    })),
    medications: p.medications.map(m => ({
      clientId: m.clientId, name: m.name, dose: m.dose, schedule: m.schedule,
      frequency: m.frequency, startDay: m.startDay, endDay: m.endDay, notes: m.notes,
      active: m.active !== false, updatedAt: m.updatedAt, deletedAt: m.deletedAt || null
    })),
    illnessDays: p.illnessDays.map(d => ({
      clientId: d.clientId, day: d.day, symptoms: d.symptoms || [], cause: d.cause || '',
      meds: d.meds || '', notes: d.notes || '', updatedAt: d.updatedAt, deletedAt: d.deletedAt || null
    }))
  }
}

/** After a successful push: record the server ids and mark the pushed stamps confirmed. */
export function applySyncResponse(store, response) {
  const s = cleanStayFitLocal(store)
  for (const kind of KINDS) {
    const ids = response?.serverIds?.[kind] || {}
    for (const e of s[kind]) {
      const sid = ids[e.clientId]
      if (sid != null) {
        e.serverId = sid
        e.pushedAt = Number(e.updatedAt) || 0
      }
    }
  }
  return s
}
