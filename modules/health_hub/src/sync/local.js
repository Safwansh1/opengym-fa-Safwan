/* The local-folder source. Point HEALTH_LOCAL_DIR at the folder Google Drive's desktop client
 * fills (or any folder you drop exports into) and the same parser and dedupe run as for Drive.
 * In the container that path is a mount; on a laptop it can be the real directory. */
import fs from 'node:fs'
import path from 'node:path'
import { CONFIG } from '../config.js'
import { HEALTH_EXTENSIONS, extensionOf, parseFile } from '../parsers/index.js'
import { sha256 } from '../util/hash.js'
import { registerFile, sourceId, importParsed, finishFile } from './importer.js'

const MAX_FILE = 64 * 1024 * 1024

function walk(dir, out = []) {
  let entries
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { walk(p, out); continue }
    if (!e.isFile()) continue
    if (HEALTH_EXTENSIONS.has(extensionOf(e.name))) out.push(p)
  }
  return out
}

export async function syncLocal(uid, run = {}) {
  if (!CONFIG.localDir) return { skipped: true, files: 0, newFiles: 0, rows: 0 }
  const sid = sourceId('local')
  let files = 0, newFiles = 0, rows = 0
  for (const file of walk(CONFIG.localDir)) {
    let stat
    try { stat = fs.statSync(file) } catch { continue }
    if (stat.size <= 0 || stat.size > MAX_FILE) continue
    files++
    let buffer
    try { buffer = fs.readFileSync(file) } catch { continue }
    const hash = sha256(buffer)
    const reg = registerFile({
      sourceId: sid, name: path.basename(file), path: file, ext: extensionOf(file),
      size: stat.size, hash, modifiedAt: new Date(stat.mtimeMs).toISOString()
    })
    if (reg.duplicate) continue
    newFiles++
    const parsed = await parseFile({
      name: path.basename(file), buffer, tz: CONFIG.tz, modifiedAt: stat.mtimeMs
    })
    if (parsed.kind === 'unknown' || (!parsed.samples?.length && !parsed.workouts?.length)) {
      finishFile(reg.id, 'unknown', { preview: parsed.preview || null, error: parsed.warnings?.join('; ') || null })
      continue
    }
    try {
      const out = importParsed({ uid, parsed, source: 'local', fileId: reg.id, fileName: path.basename(file) })
      rows += out.samples + out.workouts
      finishFile(reg.id, 'imported', { importedAt: new Date().toISOString(), error: null })
    } catch (err) {
      finishFile(reg.id, 'error', { error: String(err.message || err).slice(0, 500) })
    }
  }
  return { files, newFiles, rows }
}
