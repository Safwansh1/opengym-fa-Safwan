/* The phone's local Stay Fit/chronicle entries, pushed up (Phase 4, POST /sync-local).
 *
 * Identity is the client's clientId (migration 021 unique index per account); the
 * stamp is the client's updatedAt, last write wins per entry — an older push never
 * overwrites a newer row, and a tombstone (deletedAt) soft-deletes without losing
 * the stamp, so a stale copy pushed afterwards cannot resurrect the entry. A
 * tombstone for a server-created row arrives as clientId "srv-<id>" (the phone
 * deleted it offline) and resolves to that row. Applying the same batch twice is
 * a no-op the second time (every entry skipped), which is what makes the phone's
 * retry-after-unreachable safe. Invalid entries are rejected with a reason; the
 * valid rest of the batch lands. */
import { get, run, tx } from '../db.js'
import { parseMedicationInput } from '../health/planning.js'

export const SYNC_MAX_PER_KIND = 500

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack']
const iso = ms => new Date(ms).toISOString()
const stampOf = row => Date.parse(row?.updated_at || row?.created_at || '') || 0
const num = v => (Number.isFinite(Number(v)) ? Number(v) : NaN)
const str = (v, max) => String(v ?? '').trim().slice(0, max)

function resolveRow(table, uid, clientId) {
  const byClient = get(`SELECT * FROM ${table} WHERE uid = ? AND client_id = ?`, uid, clientId)
  if (byClient) return byClient
  const m = /^srv-(\d+)$/.exec(clientId)
  if (m) return get(`SELECT * FROM ${table} WHERE uid = ? AND id = ?`, uid, Number(m[1])) || null
  return null
}

function common(e) {
  const clientId = str(e?.clientId, 80)
  if (!clientId) throw new Error('clientId is required')
  const updatedAt = num(e.updatedAt)
  if (!Number.isFinite(updatedAt) || updatedAt <= 0) throw new Error('updatedAt is required')
  const deletedAt = e.deletedAt != null && Number.isFinite(Number(e.deletedAt)) && Number(e.deletedAt) > 0
    ? iso(Number(e.deletedAt)) : null
  return { clientId, updatedAt, deletedAt }
}

function upsertMeal(uid, e) {
  const c = common(e)
  const day = str(e.day, 10)
  if (!DAY_RE.test(day)) throw new Error('day must be YYYY-MM-DD')
  const name = str(e.name, 120)
  if (!name) throw new Error('meal name is required')
  const kcal = num(e.kcal)
  if (!Number.isFinite(kcal) || kcal < 0) throw new Error('kcal must be a number')
  const slot = str(e.slot, 20) || 'lunch'
  if (!SLOTS.includes(slot)) throw new Error('unknown slot')
  const nums = {
    protein_g: num(e.protein_g) || 0, carbs_g: num(e.carbs_g) || 0,
    fat_g: num(e.fat_g) || 0, fiber_g: num(e.fiber_g) || 0
  }
  const row = resolveRow('meals', uid, c.clientId)
  if (row && c.updatedAt <= stampOf(row)) return { id: row.id, skipped: true }
  if (row) {
    run(`UPDATE meals SET day = ?, slot = ?, name = ?, kcal = ?, protein_g = ?, carbs_g = ?, fat_g = ?,
        fiber_g = ?, client_id = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
    day, slot, name, kcal, nums.protein_g, nums.carbs_g, nums.fat_g, nums.fiber_g,
      c.clientId, iso(c.updatedAt), c.deletedAt, row.id)
    return { id: row.id }
  }
  const res = run(`INSERT INTO meals (uid, day, slot, name, kcal, protein_g, carbs_g, fat_g, source,
      fiber_g, client_id, updated_at, deleted_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'local-sync', ?, ?, ?, ?, ?)`,
  uid, day, slot, name, kcal, nums.protein_g, nums.carbs_g, nums.fat_g, nums.fiber_g,
    c.clientId, iso(c.updatedAt), c.deletedAt, iso(c.updatedAt))
  return { id: Number(res.lastInsertRowid) }
}

function upsertMedication(uid, e) {
  const c = common(e)
  const v = parseMedicationInput(e)
  const row = resolveRow('medications', uid, c.clientId)
  if (row && c.updatedAt <= stampOf(row)) return { id: row.id, skipped: true }
  if (row) {
    run(`UPDATE medications SET name = ?, kind = ?, dose = ?, schedule = ?, frequency = ?, start_day = ?,
        end_day = ?, notes = ?, active = ?, client_id = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
    v.name, v.kind, v.dose, v.schedule, v.frequency, v.startDay, v.endDay, v.notes, v.active,
      c.clientId, iso(c.updatedAt), c.deletedAt, row.id)
    return { id: row.id }
  }
  const res = run(`INSERT INTO medications (uid, name, kind, dose, schedule, frequency, start_day,
      end_day, notes, active, client_id, updated_at, deleted_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, v.name, v.kind, v.dose, v.schedule, v.frequency, v.startDay, v.endDay, v.notes, v.active,
    c.clientId, iso(c.updatedAt), c.deletedAt, iso(c.updatedAt))
  return { id: Number(res.lastInsertRowid) }
}

function upsertIllness(uid, e) {
  const c = common(e)
  const day = str(e.day, 10)
  if (!DAY_RE.test(day)) throw new Error('day must be YYYY-MM-DD')
  const symptoms = (Array.isArray(e.symptoms) ? e.symptoms : [])
    .map(s => str(s, 60)).filter(Boolean).slice(0, 20)
  let row = resolveRow('illness_days', uid, c.clientId)
  if (!row) row = get('SELECT * FROM illness_days WHERE uid = ? AND day = ?', uid, day) || null
  if (row && c.updatedAt <= stampOf(row)) return { id: row.id, skipped: true }
  const painRaw = e.pain == null || e.pain === '' ? null : Math.round(Number(e.pain))
  const durRaw = Math.round(Number(e.durationDays ?? e.duration_days))
  const fields = {
    symptoms: JSON.stringify(symptoms),
    cause: str(e.cause, 500), meds: str(e.meds, 500), notes: str(e.notes, 500),
    kind: str(e.kind, 60),
    pain: painRaw != null && painRaw >= 1 && painRaw <= 10 ? painRaw : null,
    durationDays: Number.isFinite(durRaw) && durRaw >= 1 ? Math.min(365, durRaw) : 1
  }
  if (row) {
    run(`UPDATE illness_days SET symptoms = ?, cause = ?, meds = ?, notes = ?, kind = ?, pain = ?,
        duration_days = ?, client_id = ?, updated_at = ?, deleted_at = ? WHERE id = ?`,
    fields.symptoms, fields.cause, fields.meds, fields.notes, fields.kind, fields.pain,
      fields.durationDays, c.clientId, iso(c.updatedAt), c.deletedAt, row.id)
    return { id: row.id }
  }
  const res = run(`INSERT INTO illness_days (uid, day, symptoms, cause, meds, notes, kind, pain,
      duration_days, client_id, updated_at, deleted_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, day, fields.symptoms, fields.cause, fields.meds, fields.notes, fields.kind, fields.pain,
    fields.durationDays, c.clientId, iso(c.updatedAt), c.deletedAt, iso(c.updatedAt))
  return { id: Number(res.lastInsertRowid) }
}

const KINDS = [
  ['meals', upsertMeal],
  ['medications', upsertMedication],
  ['illnessDays', upsertIllness]
]

/** Applies one pushed batch for an account. Returns per-kind counts and the server
 * ids by clientId (so the phone can adopt them for future deletes/updates). */
export function applyLocalSync(uid, payload = {}) {
  const out = { serverIds: { meals: {}, medications: {}, illnessDays: {} } }
  tx(() => {
    for (const [kind, fn] of KINDS) {
      const list = Array.isArray(payload?.[kind]) ? payload[kind] : []
      const counts = { received: list.length, upserted: 0, skipped: 0, rejected: [] }
      list.forEach((e, index) => {
        try {
          const r = fn(uid, e || {})
          const clientId = str(e?.clientId, 80)
          if (clientId) out.serverIds[kind][clientId] = r.id
          if (r.skipped) counts.skipped++
          else counts.upserted++
        } catch (err) {
          counts.rejected.push({ index, clientId: str(e?.clientId, 80) || null, error: String(err.message || err) })
        }
      })
      out[kind] = counts
    }
  })
  return out
}
