// Health Connect on the Android app (#200): turning it on, and keeping it in step with the log.
// What gets written is worked out in lib/health-connect.js; this file owns the native plugin
// (HealthConnectPlugin.java) and the phone's own record of what it wrote.
//
// It is a fact about this phone, not about the training log: kept in its own file in the app's
// data directory, never in S, so it does not sync to a server, ride in a backup, or switch on a
// second phone. Off until the user turns it on; nothing is asked of Health Connect before that.
//
// The iPhone app does the same with Apple Health (AppleHealthPlugin.swift): the same calls, the
// same records, the same file. There it also asks to read the heart rate and the body weight, for
// the Apple Watch app (its workout session shows the heart rate per set), and tells the watch
// whether it is on (setEnabled: the App Group's "healthEnabled", which the watch link passes on).
//
// Since v1.4.3 it can also read two things back (#544, #127), each behind a switch of its own and
// off by default: the heart rate during a finished workout (for any watch that saves to the hub,
// not just the Apple Watch), and weigh-ins other apps saved there. Only while the app is open, only
// the workouts of the last day and the weigh-ins since the last read (30 days the first time), so
// no background or history permission is asked for. What it decides is in lib/health-read.js.
//
// The web build never gets here (MOBILE is a build-time flag).
import { mergeHeartRate, mergeWeighIns, lacksHeartRate, mergeBodyComp } from './health-read.js'
import { buildIngestSamples, batchesOf, mergeIngestQueue } from './health-ingest.js'
import { mergeLocalSamples, pruneLocalSamples, replaceLocalStepsForDay } from './health-local.js'
import { mergeVitals } from './vitals.js'
import { mergeHealthActivities } from './activities.js'
import { isoOf } from './format.js'
import { MOBILE, nativePlatform, readJsonFile, writeJsonFile } from './mobile.js'
import { healthRecords, planSync, writtenIds, goneIds } from './health-connect.js'
import { isOn } from './modules.js'
import { exerciseNameFor } from './i18n-core.js'
import { EXIDX } from './exercises.js'
import { speedUnitOf } from './speed.js'

export const HEALTH_FILE = 'opengym-health.json'
// How many ids of records the store refused are remembered (syncOnce, `refused`).
export const REFUSED_MAX = 50
const OFF = { on: false, kcalAsked: false, written: {}, at: 0, error: null, readHr: false, readWeight: false, wHistory: false, wCursor: 0, seen: {}, hrTried: {}, readError: null, readBody: false, body: {}, bCursor: 0, readVitals: false, vitals: {}, readSport: false, sCursor: 0, ingestQueue: [], ingestCursor: 0, ingestAt: 0, ingestError: null, ingestRetryAt: 0, localSamples: {}, lastReadAt: 0, manualEntries: [] }

// Wrapped in an object, as in rest-alert.js: a Capacitor plugin proxy answers `then`, so a
// promise resolved with the bare proxy never settles.
let pluginP = null
const plugin = () => pluginP || (pluginP = (async () => {
  const platform = await nativePlatform()
  if (!platform) return null
  const { registerPlugin } = await import('@capacitor/core')
  return { HC: registerPlugin(platform === 'ios' ? 'AppleHealth' : 'HealthConnect'), platform }
})().catch(() => null))

// iPhone: the switch as the watch reads it. Android has no watch to tell.
async function mirrorOn(on) {
  const p = await plugin().catch(() => null)
  if (p?.platform === 'ios') await p.HC.setEnabled({ on: !!on }).catch(() => {})
}

// The file's content, read once and then kept here: a save while it is off (the usual case) must
// not cost a file read, and every change to it goes through saveHealth anyway.
let cached = null
export async function loadHealth() {
  if (cached) return cached
  const f = await readJsonFile(HEALTH_FILE)
  const map = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
  cached = f && typeof f === 'object' ? { ...OFF, ...f, written: map(f.written), seen: map(f.seen), hrTried: map(f.hrTried), body: map(f.body), vitals: map(f.vitals), localSamples: map(f.localSamples), manualEntries: Array.isArray(f.manualEntries) ? f.manualEntries : [], ingestQueue: Array.isArray(f.ingestQueue) ? f.ingestQueue : [] } : { ...OFF }
  return cached
}
/** A slice-save merged onto the current file state: writers that only own a few
 * keys (syncOnce, readOnce, the ingest passes) can no longer clobber a switch
 * flipped by enableRead while their native call was in flight — the lost-update
 * that flipped read switches straight back off. Full saves (toggles) pass no keys. */
export function mergeHealthPatch(prev, next, keys) {
  if (!prev || !keys) return next
  const out = { ...prev }
  for (const k of keys) if (k in next) out[k] = next[k]
  return out
}
const saveHealth = (h, patchKeys) => {
  const merged = patchKeys ? mergeHealthPatch(cached || {}, h, patchKeys) : h
  if (patchKeys) Object.assign(h, merged)
  cached = merged
  return writeJsonFile(HEALTH_FILE, merged)
}

/** { status: 'available' | 'update' | 'missing' | 'unsupported', granted, platform } */
export async function healthStatus() {
  if (!MOBILE) return { status: 'unsupported', granted: false, platform: null }
  try {
    const p = await plugin()
    if (!p) return { status: 'unsupported', granted: false, platform: null }
    return { ...(await p.HC.status()), platform: p.platform }
  } catch { return { status: 'unsupported', granted: false, platform: null } }
}

/** iPhone: asks Apple Health for the birth date the watch's Zones page needs (or opens Health once answered). */
export async function allowBirthDate() {
  const p = await plugin()
  if (p?.platform === 'ios') await p.HC.allowBirthDate()
}

/** Health Connect's own screen for what apps wrote, or its store page where it is missing. */
export async function openHealthConnect() {
  const p = await plugin()
  if (p) await p.HC.openSettings()
}

const nameOf = e => (EXIDX[e.id] ? exerciseNameFor(EXIDX[e.id]) : (e.n || e.id))

// One sync at a time. A change that comes in while one runs is not lost: the running one is
// followed by a single further pass with the newest state.
let running = null
let again = null
const listeners = new Set()
/** Called with the file's new content after every sync, for the Settings row. */
export function onHealthChange(cb) { listeners.add(cb); return () => listeners.delete(cb) }
const told = h => { listeners.forEach(cb => { try { cb(h) } catch { /* a closed screen */ } }) }

/**
 * Writes what changed since the last sync and removes what was deleted from openGym. A no-op
 * while it is off. Resolves with the file's content afterwards; `error` is 'permission' when
 * Health Connect refused (the user took the permission back), 'unavailable' when it is gone.
 */
export function syncHealth(S) {
  if (!MOBILE) return Promise.resolve(null)
  // Not read yet: initHealthSync reads it at launch and syncs then, which covers a save made
  // before that; the save path itself never waits on the file.
  if (!cached || !cached.on) return Promise.resolve(cached)
  // Settings → Modules: Health off pauses the sync. Nothing is disconnected; switched back on, the
  // next save writes everything that changed meanwhile (planSync compares with what was written).
  if (S && !isOn(S, 'health')) return Promise.resolve(cached)
  if (running) { again = S; return running }
  again = null
  running = (async () => {
    let h = await loadHealth()
    let next = S
    while (next) {
      if (h.on) h = await syncOnce(next, h)
      // A state that came in meanwhile, taken only now: cleared before a pass, it would lose a
      // change made while the pass was starting.
      next = again
      again = null
    }
    return h
  })().finally(() => { running = null })
  return running
}

// Whether the hub lets openGym write active energy (#724). Someone who turned Health on before
// v1.4.5 never saw that permission: asked once, while the app is on screen, then never again.
async function kcalAllowed(p, h) {
  const st = await p.HC.status().catch(() => null)
  if (st?.calories === true) return { kcal: true, h }
  const onScreen = typeof document === 'undefined' || document.visibilityState !== 'hidden'
  if (st?.calories !== false || !st.granted || h.kcalAsked || !onScreen) return { kcal: false, h }
  const res = await p.HC.requestPermissions({ read: [], write: ['calories'] }).catch(() => null)
  const out = { ...h, kcalAsked: true }
  await saveHealth(out, ['kcalAsked'])
  return { kcal: res?.calories === true, h: out }
}

async function syncOnce(S, h) {
  const p = await plugin()
  if (!p) return h
  const allowed = await kcalAllowed(p, h)
  h = allowed.h
  // Segments (the sets, #816) only for Health Connect. Adding them rewrites each workout once.
  const plan = planSync(healthRecords(S, { nameOf, speedUnit: speedUnitOf(S), kcal: allowed.kcal, segments: p.platform === 'android' }), h.written, goneIds(S))
  const nothing = !plan.sessions.length && !plan.weights.length && !plan.remove.sessions.length && !plan.remove.weights.length
  if (nothing) {
    if (!h.error) return h
    // Nothing to write, but the last attempt failed: clear it once Health Connect says yes again.
    const st = await p.HC.status().catch(() => null)
    if (!(st?.status === 'available' && st.granted)) return h
    const out = { ...h, error: null }
    await saveHealth(out, ['error'])
    told(out)
    return out
  }
  let out = { ...h }
  try {
    if (plan.sessions.length || plan.weights.length) {
      const res = await p.HC.write({ sessions: plan.sessions, weights: plan.weights })
      // Each record is written on its own (v1.4.5): one the store refused (`failed`) or the native
      // side found invalid (`skipped`) never fails the rest, and is kept as written like them, so
      // it is not tried again at every sync and every launch; it is once it changes in the log
      // (a new fingerprint). Remembered, the last few, for a bug report.
      const refused = [...(Array.isArray(res?.skipped) ? res.skipped : []), ...(Array.isArray(res?.failed) ? res.failed : [])]
        .filter(id => typeof id === 'string' && id)
      if (refused.length) out.refused = [...new Set([...(Array.isArray(h.refused) ? h.refused : []), ...refused])].slice(-REFUSED_MAX)
      // Written but not yet removed: kept as written, so a failed remove is tried again.
      const kept = Object.fromEntries(Object.entries(h.written).filter(([id]) => !plan.written[id]))
      out.written = { ...kept, ...plan.written }
    }
    let written = plan.written
    if (plan.remove.sessions.length || plan.remove.weights.length) {
      // Apple Health answers what it could not take out (`left`: one the watch saved that the
      // phone may not delete): kept as written, so the next sync tries again.
      const res = await p.HC.remove(plan.remove)
      const left = Array.isArray(res?.left) ? res.left : []
      if (left.length) written = { ...written, ...Object.fromEntries(left.filter(id => h.written[id]).map(id => [id, h.written[id]])) }
    }
    out = { ...out, written, at: Date.now(), error: null }
  } catch (e) {
    out.error = e?.code === 'permission' ? 'permission' : e?.code === 'unavailable' ? 'unavailable' : 'failed'
  }
  await saveHealth(out, ['written', 'refused', 'at', 'error'])
  told(out)
  return out
}

/**
 * Turning it on: asks for the two write permissions, then writes the whole log once. Resolves
 * with { ok, reason } — reason 'denied' when the user did not grant both, or the status when
 * Health Connect is not there to ask.
 */
export async function enableHealth(S) {
  const p = await plugin()
  if (!p) return { ok: false, reason: 'unsupported' }
  const st = await p.HC.status().catch(() => ({ status: 'unsupported' }))
  if (st.status !== 'available') return { ok: false, reason: st.status }
  const granted = st.granted || (await p.HC.requestPermissions().catch(() => ({ granted: false }))).granted
  if (!granted) return { ok: false, reason: 'denied' }
  const h = await loadHealth()
  // The default ask includes active energy (optional: refusing it keeps the rest on).
  await saveHealth({ ...h, on: true, error: null, kcalAsked: true })
  await mirrorOn(true)
  const after = await syncHealth(S)
  return { ok: !after?.error, reason: after?.error || null, health: after }
}

/**
 * Turning it off stops the writing. With `removeWritten`, what openGym wrote is taken out of
 * Health Connect too; without it, it stays there as the user's own data. Rejects when the
 * removal fails, and then stays on, so nothing is left behind that the phone forgot it wrote.
 */
export async function disableHealth({ removeWritten = false } = {}) {
  if (running) await running.catch(() => {})
  const h = await loadHealth()
  if (removeWritten) {
    const ids = writtenIds(h.written)
    if (ids.sessions.length || ids.weights.length) {
      const p = await plugin()
      if (!p) throw new Error('unavailable')
      await p.HC.remove(ids)
    }
  }
  const out = { ...h, on: false, error: null, written: removeWritten ? {} : h.written }
  await saveHealth(out)
  await mirrorOn(false)
  told(out)
  return out
}

/* ---------------------------------------------------------- server ingest (Health Hub MVP) --

 * Steps, heart rate and sleep out of Health Connect, pushed to the server's Health Hub
 * (POST /health-hub/api/ingest, modules/health_hub/src/sync/ingest.js) beside the file paths,
 * which stay as they are. Android only for now; the samples are built in lib/health-ingest.js.
 * Gated by the existing reads (vitals and/or heart rate): those switches already asked for the
 * steps, sleep and heart-rate permissions, and the plugin only reads what was granted.
 *
 * A sync reads a window (the last 24 hours the first time, then from the cursor minus a small
 * margin, at most 7 days back), buffers what it built in this phone's file by idempotency key,
 * then sends the buffer in batches. The buffer is saved before the first send and only shrinks
 * once the server has answered, so a batch the server already took but whose answer never made
 * it back is simply sent again and deduped server-side. The cursor advances only when the
 * buffer is empty; a 429 sets ingestRetryAt from the server's Retry-After and automatic syncs
 * wait it out (a manual Sync now tries once anyway). No background job: app open, foreground
 * return and the manual button are the triggers. */

// The first ingest goes this far back; later ones from the cursor, at most this far.
export const INGEST_FIRST_MS = 24 * 3600e3
export const INGEST_BACK_MS = 7 * 24 * 3600e3
const INGEST_MARGIN_MS = 5 * 60e3

let ingestRunning = null

/** One ingest pass: read the window, buffer, flush. `manual` (the Sync now buttons) also tries
 * while a rate-limit wait is still running. Never runs twice at once. */
export function syncHealthIngest(getState, { manual = false, now = Date.now() } = {}) {
  if (!MOBILE || !cached || !(cached.readVitals || cached.readHr || cached.readWeight)) return Promise.resolve(cached)
  if (getState && !isOn(getState(), 'health')) return Promise.resolve(cached)
  if (ingestRunning) return ingestRunning
  ingestRunning = ingestOnce(getState, manual, now).finally(() => { ingestRunning = null })
  return ingestRunning
}

/**
 * Reads Health Connect straight into the local sample store — no server involved —
 * and returns it. This is the Health tab's first move on open and on "Sync now":
 * whatever the server last knew, the phone's own newest readings win locally.
 * (The push side still rides syncHealthIngest's queue/worker paths.)
 */
export async function refreshLocalSamples(getState) {
  if (!MOBILE) return {}
  const h0 = await loadHealth().catch(() => null)
  if (ingestRunning) {
    await Promise.race([ingestRunning.catch(() => {}), new Promise(r => setTimeout(r, 2500))])
  } else if (h0 && (h0.readVitals || h0.readHr || h0.readWeight)
    && (!getState || isOn(getState(), 'health'))) {
    // manual=true: a pending push rate-limit must never block the local read.
    try { const { h } = await ingestReadPhase(getState, true, Date.now()); return h?.localSamples || {} } catch { /* fall through */ }
  }
  const h = await loadHealth().catch(() => null)
  return h?.localSamples || {}
}

// Fresh steps replace the stored ones for their day (never merge into the old
// double-counted set from before the primary-origin filter).
function mergeFreshSteps(base, incoming) {
  let out = base || {}
  const days = new Set()
  for (const s of incoming || []) {
    if (s?.metric !== 'steps') continue
    const t = Date.parse(s.start_at || '')
    if (Number.isFinite(t)) days.add(isoOf(new Date(t)))
  }
  for (const d of days) {
    out = replaceLocalStepsForDay(out, d, (incoming || []).filter(s => s.metric === 'steps'
      && isoOf(new Date(Date.parse(s.start_at || ''))) === d))
  }
  return mergeLocalSamples(out, incoming)
}

/* The foreground auto-refresh (60 s): while the app is open, Health Connect is
 * re-read into the local store every minute so the Health tab never goes stale
 * waiting for a manual tap. Paused the moment the app leaves the foreground
 * (battery), restarted on return, and a tick that finds the previous read still
 * running is skipped rather than piled up. */
export const FOREGROUND_REFRESH_MS = 60000
let fgTimer = null
let fgRunning = false
async function fgTick(getState) {
  if (fgRunning) return
  fgRunning = true
  try { await refreshLocalSamples(getState) } catch { /* the next tick retries */ }
  finally { fgRunning = false }
}
export function startForegroundRefresh(getState) {
  stopForegroundRefresh()
  fgTimer = setInterval(() => { fgTick(getState).catch(() => {}) }, FOREGROUND_REFRESH_MS)
}
export function stopForegroundRefresh() {
  if (fgTimer) { clearInterval(fgTimer); fgTimer = null }
}

// The read half of an ingest pass: bridge import + Health Connect read, merged into
// the queue and the local store and saved — before any network is touched, so the
// local display store is current within moments even with the server unreachable.
async function ingestReadPhase(getState, manual, now) {
  const p = await plugin()
  if (!p || p.platform !== 'android' || typeof p.HC.readIngest !== 'function') {
    return { h: cached, p, blocked: false, error: null, to: now, skip: true }
  }
  let h = { ...(await loadHealth()) }
  if (!manual && h.ingestRetryAt > now) return { h, p, blocked: false, error: null, to: now, skip: true }
  const to = now
  // Never start after today's local midnight: a cursor that jumped ahead (an early
  // empty pass, a completed flush) must not lose the rest of today — the whole
  // current day is re-read every pass and deduped by key downstream.
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0)
  const cursorFrom = h.ingestCursor > 0
    ? Math.max(h.ingestCursor - INGEST_MARGIN_MS, now - INGEST_BACK_MS)
    : now - INGEST_FIRST_MS
  const from = Math.min(cursorFrom, dayStart.getTime())
  let blocked = false
  let error = null
  // Samples the background worker wrote to its bridge file since the last foreground
  // pass: into the local display store only (pushing stays with the queue/worker paths,
  // and the same keys dedupe there). The plugin clears the bridge file as it reads it.
  try {
    if (typeof p.HC.readWorkerSamples === 'function') {
      const wr = await p.HC.readWorkerSamples().catch(() => null)
      const ws = Array.isArray(wr?.samples) ? wr.samples : []
      if (ws.length) h.localSamples = pruneLocalSamples(mergeFreshSteps(h.localSamples, ws), { now })
    }
  } catch { /* the bridge is best-effort; the read below still runs */ }
  try {
    const res = await p.HC.readIngest({ from, to })
    const built = buildIngestSamples(res || {})
    h.ingestQueue = mergeIngestQueue(h.ingestQueue, built)
    h.localSamples = pruneLocalSamples(mergeFreshSteps(h.localSamples, built), { now })
  } catch (e) {
    error = e?.code === 'permission' ? 'permission' : e?.code === 'unavailable' ? 'unavailable' : 'failed'
    blocked = true
  }
  // The diagnosis line reads these from the file: when the last read ran, and how
  // it ended — a plugin failure must be visible, not swallowed by a catch.
  h.lastReadAt = now
  h.ingestError = error
  await saveHealth(h, ['localSamples', 'ingestQueue', 'lastReadAt', 'ingestError'])
  return { h, p, blocked, error, to, skip: false }
}

/* Manual vital entries ("+ Wert eintragen"): saved on this phone first — into the
 * push queue below and straight into the local sample store the Health tab renders
 * from — and pushed to the server's /manual only when it answers. The server
 * upserts by (metric, timestamp), so a re-push after a crash disappears into the
 * same row instead of duplicating. */
const MANUAL_UNITS = {
  weight: 'kg', kcal_in: 'kcal', bp: 'mmHg', skin_temp: 'C', stress: 'score',
  glucose: 'mmol/L', respiration: '/min', water: 'ml', resting_hr: 'bpm', heart_rate: 'bpm'
}

export async function saveManualEntry({ metric, value, value2 = null, at }) {
  const h = await loadHealth()
  const clientId = 'manual-' + (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`)
  const entry = { clientId, metric, value, value2, at, updatedAt: Date.now(), pushedAt: null }
  const samples = []
  const push = (m, v) => samples.push({
    metric: m, start_at: at, end_at: at, value: v, unit: MANUAL_UNITS[m] || '',
    value_kind: 'delta', source: 'manual', idempotency_key: `${clientId}:${m}`
  })
  if (metric === 'bp') { push('bp_sys', value); push('bp_dia', value2) }
  else push(metric, value)
  const next = {
    ...h,
    manualEntries: [...(h.manualEntries || []), entry],
    localSamples: pruneLocalSamples(mergeLocalSamples(h.localSamples, samples))
  }
  await saveHealth(next)
  told(next)
  return entry
}

export async function pushManualEntries({ fetchImpl = undefined } = {}) {
  const h = await loadHealth().catch(() => null)
  const pending = (h?.manualEntries || []).filter(e => !e.pushedAt)
  if (!pending.length) return { pushed: 0 }
  let healthHubSend
  try {
    ;({ healthHubSend } = await import('./healthhub-api.js'))
  } catch { return { pushed: 0, failed: true } }
  const marks = new Map()
  let pushed = 0
  for (const e of pending) {
    try {
      await healthHubSend('manual', 'POST',
        { metric: e.metric, value: e.value, ...(e.value2 != null ? { value2: e.value2 } : {}), at: e.at },
        fetchImpl ? { fetchImpl } : {})
    } catch { break }
    marks.set(e.clientId, Date.now())
    pushed++
  }
  if (marks.size) {
    const cur = await loadHealth().catch(() => null)
    if (cur) {
      const next = {
        ...cur,
        manualEntries: (cur.manualEntries || []).map(x => marks.has(x.clientId) ? { ...x, pushedAt: marks.get(x.clientId) } : x)
      }
      await saveHealth(next, ['manualEntries'])
      told(next)
    }
  }
  return { pushed, ...(pushed < pending.length ? { failed: true } : {}) }
}

async function ingestOnce(getState, manual, now) {
  const phase = await ingestReadPhase(getState, manual, now)
  if (phase.skip || !phase.p) return phase.h
  let { blocked, error } = phase
  const { h, p, to } = phase
  // Hand the background worker (15-min WorkManager) its server — only from a real pairing
  // (remoteAuth: base + bearer/Access headers). Without one (local mode, or the sideload
  // cookie session) the worker stays unconfigured: posting against the page origin would
  // retry forever, and the foreground flush below is the path that works there.
  let apiMod = null
  try {
    apiMod = await import('./api.js')
    const ra = apiMod.remoteAuth?.()
    if (ra?.base && typeof p.HC.configureBackgroundSync === 'function') {
      await p.HC.configureBackgroundSync({ base: ra.base, headers: ra.headers || {}, enabled: !!(h.readVitals || h.readHr || h.readWeight) }).catch(() => {})
    }
  } catch { /* worker configuration is best-effort */ }
  let queue = Array.isArray(h.ingestQueue) ? h.ingestQueue : []
  if (queue.length) {
    const { api } = apiMod || await import('./api.js')
    for (const batch of batchesOf(queue)) {
      try {
        const res = await api('/health-hub/api/ingest', { method: 'POST', body: JSON.stringify({ samples: batch }) })
        queue = queue.slice(batch.length)
        // Rejected samples come off the buffer too (counted, not retried): a sample the server
        // refuses as implausible would otherwise block the cursor forever. They should not
        // happen (the builder checks the same bounds), so keep the count for a bug report.
        if (res?.rejected?.length) { h.ingestDropped = (h.ingestDropped || 0) + res.rejected.length; error = 'rejected' }
      } catch (e) {
        if (e?.status === 429) {
          const waitSec = Number(e.data?.retryAfter) > 0 ? Number(e.data.retryAfter) : 60
          h.ingestRetryAt = Date.now() + waitSec * 1000
          error = 'rate-limited'
        } else if (e?.status === 401 || e?.status === 403) error = 'auth'
        else error = 'failed'
        blocked = true
        break
      }
    }
    h.ingestQueue = queue
  }
  h.ingestError = error
  if (!queue.length && !blocked) {
    h.ingestCursor = to
    h.ingestAt = Date.now()
    h.ingestRetryAt = 0
  }
  await saveHealth(h, ['ingestQueue', 'localSamples', 'ingestCursor', 'ingestAt', 'ingestError', 'ingestRetryAt', 'ingestDropped'])
  told(h)
  return h
}

// Back in the foreground: a change synced from another device while the phone was away, or a
// permission the user granted again in Health Connect's own settings, is picked up then.
let started = false
export function initHealthSync(getState, apply = null) {
  if (!MOBILE || started) return
  started = true
  applyRef = apply
  // The local Stay Fit/chronicle's own push (Phase 4) rides the same moments as the
  // ingest foreground flush: launch and return to the foreground.
  const pushLocal = () => {
    import('./stayfit-sync.js').then(m => m.pushStayFitLocal()).catch(() => {})
    pushManualEntries().catch(() => {})
  }
  import('@capacitor/app').then(({ App }) => {
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) { stopForegroundRefresh(); return }
      syncHealth(getState()).catch(() => {})
      readHealth(getState, { force: true }).catch(() => {})
      syncHealthIngest(getState).catch(() => {})
      pushLocal()
      startForegroundRefresh(getState)
    })
  }).catch(() => {})
  // Once at launch, for a workout finished just before the app was closed. Reading the file here
  // also settles whether it is on, which the saves wait for (syncHealth).
  setTimeout(() => loadHealth().then(h => {
    mirrorOn(h.on)
    readHealth(getState, { force: true }).catch(() => {})
    syncHealthIngest(getState).catch(() => {})
    pushLocal()
    startForegroundRefresh(getState)
    return syncHealth(getState())
  }).catch(() => {}), 3000)
}

/* ------------------------------------------------------------------ reading back (v1.4.3) -- */

// How long after a workout its heart rate is still looked for: Garmin and Fitbit hand theirs to
// the hub when the watch next syncs, which can be hours later.
export const HR_WINDOW_MS = 24 * 3600e3
// Between two reads of the same thing, at most this often while the app is in use, and this often
// when it comes back to the foreground.
const READ_EVERY_MS = 10 * 60e3
const RESUME_EVERY_MS = 2 * 60e3
// The first read of weigh-ins goes this far back (what Health Connect gives without the history
// permission); later ones from the newest seen, minus a margin for a scale that syncs late.
export const WEIGHT_FIRST_MS = 30 * 24 * 3600e3
// With Health Connect's history permission (Android, idea from #801) the first read goes back a
// year instead, so a scale's weigh-ins from before openGym arrive too. Asked for with the weight;
// refused, the read simply stays at 30 days.
export const WEIGHT_HISTORY_MS = 365 * 24 * 3600e3
const WEIGHT_MARGIN_MS = 2 * 24 * 3600e3
const SEEN_KEEP_MS = 60 * 24 * 3600e3

const srcOf = platform => (platform === 'ios' ? 'ah' : 'hc')

// The store's update, given at launch (initHealthSync): a read result goes into the log the way any
// other change does, so it is saved, stamped and synced.
let applyRef = null
let readRunning = null
let lastWeightRead = 0
let lastBodyRead = 0
let lastVitalsRead = 0
let lastSportRead = 0

// The hub's names for what the body-composition switch reads; Apple Health has the first two.
export const BODY_READS = ['bodyFat', 'leanMass', 'boneMass', 'bodyWater', 'bmr']
// Vitals (v1.4.5, lib/vitals.js): sleep, resting heart rate, heart rate variability and steps, one
// switch for the four, each its own permission in the store's dialog. SpO2 and skin temperature
// ride along in the ask for the server ingest only (readIngest/the worker); locally not read.
export const VITAL_READS = ['sleep', 'restingHeartRate', 'hrv', 'steps', 'oxygenSaturation', 'skinTemperature']
// Sport (v1.4.5, gm-hooks, lib/activities.js): other apps' workouts (a run from Strava or the watch,
// a padel match) as activities. One permission: the store's exercise sessions / workouts.
export const SPORT_READS = ['exercise']
const readKey = kind => (kind === 'hr' ? 'readHr' : kind === 'body' ? 'readBody' : kind === 'vitals' ? 'readVitals' : kind === 'sport' ? 'readSport' : 'readWeight')
const anyRead = h => !!(h && (h.readHr || h.readWeight || h.readBody || h.readVitals || h.readSport))

/**
 * Turns one of the reads on (`kind`: 'hr' | 'weight' | 'body' | 'vitals' | 'sport'): asks for that read permission
 * only, then reads once. Resolves with { ok, reason }; reason 'denied' when it was not granted.
 */
export async function enableRead(kind, getState, { apply = null, readTimeoutMs = 15000 } = {}) {
  const p = await plugin()
  if (!p) return { ok: false, reason: 'unsupported' }
  // A failing status() probe must not block enabling: the permission request below
  // is the authority, and its answer gets re-checked against status() afterwards.
  const st = await p.HC.status().catch(() => null)
  if (st && st.status !== 'available') return { ok: false, reason: st.status }
  const perm = kind === 'hr' ? 'heartRate' : kind === 'body' ? 'body' : kind === 'vitals' ? 'vitals' : kind === 'sport' ? 'exercise' : 'weight'
  // The history permission only where Health Connect has it (status says so); Apple Health has none.
  const history = kind === 'weight' && p.platform !== 'ios' && st?.history === true
  const read = kind === 'body' ? BODY_READS : kind === 'vitals' ? VITAL_READS : kind === 'sport' ? SPORT_READS : history ? [perm, 'history'] : [perm]
  const res = await p.HC.requestPermissions({ read, write: [] }).catch(() => null)
  // Apple Health never says whether reading was allowed (that it was refused is itself private):
  // `read` is then missing, and a refusal just reads nothing. Body composition: any one of them.
  let ok = res && (res.read ? res.read[perm] !== false : true)
  if (!ok) {
    // The contract answer can be empty/refused while Health Connect already holds the
    // grant (granted earlier in HC's own settings, or an Android 16 answer quirk) —
    // the status check is the ground truth, so ask it before calling this denied.
    const st2 = await p.HC.status().catch(() => null)
    if (st2?.read?.[perm] === true) ok = true
    else {
      // Never silent: a switch that flips straight back off must say why — in the log
      // (native side logs asker/result too) and in the file the diagnosis line reads.
      console.warn('[health-sync] permission request denied', kind, JSON.stringify({ res: res || null, status: st2?.read || null }))
      try {
        const h0 = await loadHealth()
        await saveHealth({ ...h0, readError: `permission denied: ${kind}` }, ['readError'])
      } catch { /* the log line above still stands */ }
      return { ok: false, reason: 'denied' }
    }
  }
  const h = await loadHealth()
  const out = { ...h, [readKey(kind)]: true, readError: null }
  if (kind === 'weight') out.wHistory = history && res.read?.history === true
  await saveHealth(out)
  told(out)
  // The follow-up read + ingest kick must never wedge the switch: bound them, the
  // read continues in the background and the next pass picks its results up.
  const postRead = (async () => {
    if (getState) await readHealth(getState, { force: true, apply }).catch(() => {})
    // Turning vitals/heart-rate reading on is the moment the server ingest becomes possible:
    // the launch pass already ran with the switches off, so kick one now instead of waiting
    // for the next app start (the live-test gap: values showed locally, nothing was sent).
    if (getState && (kind === 'vitals' || kind === 'hr' || kind === 'weight')) {
      await syncHealthIngest(getState).catch(() => {})
    }
  })()
  if (readTimeoutMs > 0) {
    await Promise.race([postRead, new Promise(r => setTimeout(r, readTimeoutMs))])
  } else {
    await postRead
  }
  return { ok: true, reason: null, health: cached }
}

/** Turns a read off. What it already brought in stays in the log, as the user's data. */
export async function disableRead(kind) {
  if (readRunning) await readRunning.catch(() => {})
  const h = await loadHealth()
  const out = kind === 'hr' ? { ...h, readHr: false, hrTried: {} } : { ...h, [readKey(kind)]: false }
  if (!anyRead(out)) out.readError = null
  await saveHealth(out)
  told(out)
  // Nothing reads any more: stop the background worker too (it would only re-read empty windows).
  if (!anyRead(out)) {
    try {
      const p = await plugin()
      if (p?.platform === 'android' && typeof p.HC.configureBackgroundSync === 'function') {
        await p.HC.configureBackgroundSync({ base: '', headers: {}, enabled: false }).catch(() => {})
      }
    } catch { /* best-effort */ }
  }
  return out
}

/**
 * One read pass: the heart rate of every workout finished in the last day that still lacks some,
 * and the weigh-ins since the last read. A no-op while both switches are off; never runs twice at
 * once; reads the same thing at most every ten minutes (two after coming back to the foreground,
 * `force`). The log changes only when something new came in.
 */
export function readHealth(getState, { force = false, now = Date.now(), apply = null } = {}) {
  if (!MOBILE || !cached || !anyRead(cached)) return Promise.resolve(cached)
  if (!isOn(getState?.(), 'health')) return Promise.resolve(cached)   // paused with the Health module
  if (readRunning) return readRunning
  readRunning = readOnce(getState, force, now, apply || applyRef).finally(() => { readRunning = null })
  return readRunning
}

async function readOnce(getState, force, now, applyFn) {
  const p = await plugin()
  if (!p) return cached
  const src = srcOf(p.platform)
  const every = force ? RESUME_EVERY_MS : READ_EVERY_MS
  let h = { ...(await loadHealth()) }
  let error = null
  // `decide` runs on a copy first: an update that changes nothing would still stamp and push.
  const apply = (decide, fn = decide) => {
    const probe = JSON.parse(JSON.stringify(getState() || {}))
    if (!decide(probe)) return false
    if (applyFn) applyFn(s => { fn(s) })
    return true
  }
  const fail = e => { error = e?.code === 'permission' ? 'permission' : e?.code === 'unavailable' ? 'unavailable' : 'failed' }

  if (h.readHr) {
    const S = getState()
    const tried = {}
    for (const [wid, at] of Object.entries(h.hrTried || {})) if (now - Number(at) < HR_WINDOW_MS * 2) tried[wid] = at
    for (const w of S?.workouts || []) {
      const end = Number(w?.end), start = Number(w?.start)
      if (!w?.id || !(start > 0) || !(end > start) || now - end > HR_WINDOW_MS || end > now) continue
      if (!lacksHeartRate(w) && w.hr?.src !== src) continue
      if (tried[w.id] && now - Number(tried[w.id]) < every) continue
      try {
        const res = await p.HC.readHeartRate({ from: start, to: end + 5 * 60e3 })
        tried[w.id] = now
        const samples = Array.isArray(res?.samples) ? res.samples : []
        if (samples.length) apply(s => mergeHeartRate(s, w.id, samples, src, now))
      } catch (e) { fail(e); break }
    }
    h.hrTried = tried
  }

  if (h.readWeight && (force ? now - lastWeightRead >= RESUME_EVERY_MS : now - lastWeightRead >= READ_EVERY_MS)) {
    const sinceFor = back => (h.wCursor > 0 ? Math.max(h.wCursor - WEIGHT_MARGIN_MS, now - back) : now - back)
    try {
      let res
      try {
        res = await p.HC.readWeights({ since: sinceFor(h.wHistory ? WEIGHT_HISTORY_MS : WEIGHT_FIRST_MS) })
      } catch (e) {
        // The history permission taken back in Health Connect's settings: the 30 days still read.
        if (!(h.wHistory && e?.code === 'permission')) throw e
        h.wHistory = false
        res = await p.HC.readWeights({ since: sinceFor(WEIGHT_FIRST_MS) })
      }
      lastWeightRead = now
      const records = Array.isArray(res?.records) ? res.records : []
      // The memo is filled in on the copy that decides; the store's update replays the same merge.
      const seen = { ...(h.seen || {}) }
      const before = { ...seen }
      if (records.length) apply(probe => mergeWeighIns(probe, records, { src, seen }).length > 0,
        s => { mergeWeighIns(s, records, { src, seen: { ...before } }) })
      for (const [d, v] of Object.entries(seen)) if (now - Number(v?.t) > SEEN_KEEP_MS) delete seen[d]
      h.seen = seen
      const newest = records.reduce((m, r) => Math.max(m, Number(r?.t) || 0), 0)
      if (newest > h.wCursor) h.wCursor = newest
    } catch (e) { fail(e) }
  }

  // Body composition: as the hub has it, into this phone's file only (lib/health-read.js). From the
  // newest reading seen, with the same margin as weigh-ins; the first read as far back as they go.
  if (h.readBody && (force ? now - lastBodyRead >= RESUME_EVERY_MS : now - lastBodyRead >= READ_EVERY_MS)) {
    try {
      const since = h.bCursor > 0 ? Math.max(h.bCursor - WEIGHT_MARGIN_MS, now - WEIGHT_HISTORY_MS) : now - (h.wHistory ? WEIGHT_HISTORY_MS : WEIGHT_FIRST_MS)
      const res = await p.HC.readBody({ since })
      lastBodyRead = now
      const records = Array.isArray(res?.records) ? res.records : []
      const body = mergeBodyComp(h.body, records)
      if (body) h.body = body
      const newest = records.reduce((m, r) => Math.max(m, Number(r?.t) || 0), 0)
      if (newest > h.bCursor) h.bCursor = newest
    } catch (e) { if (!error) fail(e) }
  }

  // Vitals: the last two days again (today's steps are still growing, last night's sleep may have
  // synced late from a watch), the month before the first time. Into this phone's file only.
  if (h.readVitals && (force ? now - lastVitalsRead >= RESUME_EVERY_MS : now - lastVitalsRead >= READ_EVERY_MS)) {
    try {
      const known = Object.keys(h.vitals?.days || {}).length > 0
      const from = isoOf(new Date(now - (known ? 2 : 30) * 24 * 3600e3))
      const res = await p.HC.readVitals({ from })
      lastVitalsRead = now
      h.vitals = mergeVitals(h.vitals, res || {}, { from, today: isoOf(new Date(now)) })
    } catch (e) { if (!error) fail(e) }
  }

  // Sport: other apps' workouts since the newest seen (minus a margin for a watch that syncs late),
  // the last 30 days the first time. Into the log as activities (lib/activities.js), so they sync,
  // count for the streak when asked and show in the calendar; openGym's own are skipped there.
  if (h.readSport && (force ? now - lastSportRead >= RESUME_EVERY_MS : now - lastSportRead >= READ_EVERY_MS)) {
    try {
      const since = h.sCursor > 0 ? Math.max(h.sCursor - WEIGHT_MARGIN_MS, now - WEIGHT_FIRST_MS) : now - WEIGHT_FIRST_MS
      const res = await p.HC.readWorkouts({ since })
      lastSportRead = now
      const records = Array.isArray(res?.records) ? res.records : []
      if (records.length) apply(probe => mergeHealthActivities(probe, records, { src, now }).length > 0,
        s => { mergeHealthActivities(s, records, { src, now }) })
      const newest = records.reduce((m, r) => Math.max(m, Number(r?.start) || 0), 0)
      if (newest > h.sCursor) h.sCursor = newest
    } catch (e) { if (!error) fail(e) }
  }

  h.readError = error
  await saveHealth(h, ['readError', 'seen', 'hrTried', 'wCursor', 'wHistory', 'body', 'bCursor', 'vitals', 'sCursor'])
  told(h)
  return h
}
