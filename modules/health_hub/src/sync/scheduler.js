/* The background sync. One run at a time: a manual "Sync now" and the timer share a lock, so a
 * slow Drive listing is never doubled. Each run is a row in sync_runs, which the UI shows. The
 * timer starts after a short delay so a fresh container is answering before it works. */
import { CONFIG, schedulerConfigured } from '../config.js'
import { get, run, nowIso } from '../db.js'
import { ensureSources, sourceId, rebuildDays } from './importer.js'
import { dayIn, addDays } from '../util/time.js'
import { syncLocal } from './local.js'
import { syncDrive } from './drive.js'
import { ensureCurrentMealPlan } from '../nutrition/program.js'

let running = null

async function execute(uid, trigger) {
  ensureSources()
  const res = run(
    'INSERT INTO sync_runs (started_at, trigger, status) VALUES (?, ?, ?)',
    nowIso(), trigger, 'running')
  const runId = Number(res.lastInsertRowid)
  let seen = 0, fresh = 0, rows = 0
  const errors = []
  try {
    if (CONFIG.localDir) {
      const out = await syncLocal(uid)
      seen += out.files || 0; fresh += out.newFiles || 0; rows += out.rows || 0
    }
    try {
      const out = await syncDrive(uid)
      seen += out.files || 0; fresh += out.newFiles || 0; rows += out.rows || 0
    } catch (err) {
      errors.push(`drive: ${String(err.message || err).slice(0, 300)}`)
    }
    const status = errors.length ? (fresh || rows ? 'partial' : 'error') : 'ok'
    run(`UPDATE sync_runs SET finished_at = ?, status = ?, files_seen = ?, files_new = ?,
         rows_written = ?, error = ? WHERE id = ?`,
    nowIso(), status, seen, fresh, rows, errors.length ? errors.join(' | ') : null, runId)
    for (const kind of ['local', 'drive']) {
      const id = sourceId(kind)
      if (id) run('UPDATE sources SET last_sync_at = ? WHERE id = ?', nowIso(), id)
    }
    return { id: runId, status, filesSeen: seen, filesNew: fresh, rowsWritten: rows, error: errors.join(' | ') || null }
  } catch (err) {
    run(`UPDATE sync_runs SET finished_at = ?, status = 'error', files_seen = ?, files_new = ?,
         rows_written = ?, error = ? WHERE id = ?`,
    nowIso(), seen, fresh, rows, String(err.message || err).slice(0, 500), runId)
    throw err
  }
}

/** The configured background interval in milliseconds (30 minutes unless HEALTH_SYNC_MINUTES says otherwise). */
export const syncIntervalMs = () => Math.max(0, CONFIG.syncMinutes) * 60_000

/** Run once. Concurrent callers wait for the run already in flight. */
export async function runSync(uid, trigger = 'manual') {
  if (!uid) throw new Error('no account is configured for the sync')
  if (running) return running
  running = execute(uid, trigger).finally(() => { running = null })
  return running
}

/** Once an hour, not once a minute: the meal plan only changes when the calendar week does. */
function startMealPlanTurnover() {
  if (!CONFIG.uid) return
  const tick = () => {
    try {
      const out = ensureCurrentMealPlan(CONFIG.uid)
      if (out?.rotated) CONFIG.log(`meal plan: new menu for ${out.mealPlan?.week}`)
    } catch (err) { CONFIG.warn(`meal plan turnover failed: ${err.message}`) }
  }
  setTimeout(tick, 35_000).unref?.()
  setInterval(tick, 60 * 60_000).unref?.()
}

export function startScheduler() {
  ensureSources()
  startMealPlanTurnover()
  // Repair already-materialised days under today's rules (a dedupe change must
  // fix the stored totals, not only future imports). Cheap: seven daily rows.
  if (CONFIG.uid) {
    try {
      const today = dayIn(Date.now(), CONFIG.tz)
      rebuildDays(CONFIG.uid, Array.from({ length: 7 }, (_, i) => addDays(today, -i)))
    } catch (err) { CONFIG.warn(`daily rebuild on boot failed: ${err.message}`) }
  }
  if (CONFIG.syncMinutes <= 0) {
    CONFIG.log('scheduler off (HEALTH_SYNC_MINUTES=0)')
    return
  }
  if (!schedulerConfigured()) {
    CONFIG.log('scheduler idle: set HEALTH_HUB_UID and a source (HEALTH_LOCAL_DIR or GDRIVE_FOLDER_ID + credentials)')
    return
  }
  const tick = () => {
    runSync(CONFIG.uid, 'schedule')
      .then(r => CONFIG.log(`scheduled sync #${r.id}: ${r.status}, ${r.rowsWritten} row(s)`))
      .catch(err => CONFIG.warn(`scheduled sync failed: ${err.message}`))
  }
  setTimeout(tick, 20_000).unref?.()
  const timer = setInterval(tick, CONFIG.syncMinutes * 60_000)
  timer.unref?.()
  CONFIG.log(`scheduler every ${CONFIG.syncMinutes} min`)
}

export const lastRun = () => get('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1') || null
