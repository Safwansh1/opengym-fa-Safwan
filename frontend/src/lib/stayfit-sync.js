// Pushes the phone's local Stay Fit/chronicle entries to the server (Phase 4):
// one POST /health-hub/api/sync-local with everything not yet confirmed, then the
// server ids and confirmed stamps are written back into the local file. The server
// applies per clientId last-write-wins, so re-running this at every foreground sync
// and every Sync now is safe — a second run with nothing new sends nothing.
import { readJsonFile, writeJsonFile } from './mobile.js'
import { healthHubSend } from './healthhub-api.js'
import {
  STAYFIT_LOCAL_FILE, cleanStayFitLocal, pruneStayFitLocal,
  buildSyncPayload, applySyncResponse
} from './stayfit-local.js'

export async function pushStayFitLocal({ now = Date.now() } = {}) {
  let store
  try { store = cleanStayFitLocal(await readJsonFile(STAYFIT_LOCAL_FILE)) }
  catch { return { skipped: true } }
  const payload = buildSyncPayload(store)
  if (!payload.meals.length && !payload.medications.length && !payload.illnessDays.length) {
    return { skipped: true }
  }
  const res = await healthHubSend('sync-local', 'POST', payload)
  const next = pruneStayFitLocal(applySyncResponse(store, res), { now })
  try { await writeJsonFile(STAYFIT_LOCAL_FILE, next) } catch { /* the next push re-sends */ }
  return { pushed: true, response: res }
}
