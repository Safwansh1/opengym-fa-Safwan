/* The phone widgets' switches (Konto -> Handy-Widgets): which of the three
 * home-screen widgets are on, the heatmap range (week = 7 days, month = 30 days,
 * never a year) and the two optional extra health tiles. One row per account;
 * the browser mirrors the same values to localStorage so the panel opens with
 * the last choice even before the server answers. */
import { get, run, nowIso } from './db.js'

const shape = r => r ? {
  trainings: !!r.trainings,
  stayFit: !!r.stayfit,
  health: !!r.health,
  range: r.range === 'month' ? 'month' : 'week',
  extraWeight: !!r.extra_weight,
  extraStress: !!r.extra_stress,
  updatedAt: r.updated_at
} : null

const DEFAULTS = { trainings: true, stayFit: true, health: true, range: 'week', extraWeight: false, extraStress: false }

export function getWidgetSettings(uid) {
  const row = get('SELECT * FROM widget_settings WHERE uid = ?', uid)
  return row ? shape(row) : { ...DEFAULTS, updatedAt: null }
}

export function saveWidgetSettings(uid, body = {}) {
  const cur = getWidgetSettings(uid)
  const next = {
    trainings: body.trainings === undefined ? cur.trainings : !!body.trainings,
    stayFit: body.stayFit === undefined ? cur.stayFit : !!body.stayFit,
    health: body.health === undefined ? cur.health : !!body.health,
    range: body.range === 'month' || body.range === 'week' ? body.range : cur.range,
    extraWeight: body.extraWeight === undefined ? cur.extraWeight : !!body.extraWeight,
    extraStress: body.extraStress === undefined ? cur.extraStress : !!body.extraStress
  }
  run(`INSERT INTO widget_settings (uid, trainings, stayfit, health, range, extra_weight, extra_stress, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (uid) DO UPDATE SET trainings = excluded.trainings, stayfit = excluded.stayfit,
         health = excluded.health, range = excluded.range, extra_weight = excluded.extra_weight,
         extra_stress = excluded.extra_stress, updated_at = excluded.updated_at`,
  uid, next.trainings ? 1 : 0, next.stayFit ? 1 : 0, next.health ? 1 : 0, next.range,
  next.extraWeight ? 1 : 0, next.extraStress ? 1 : 0, nowIso())
  return getWidgetSettings(uid)
}
