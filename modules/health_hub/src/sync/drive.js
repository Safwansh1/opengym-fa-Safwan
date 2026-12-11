/* Google Drive, read only, without the googleapis package: a service-account JWT signed with
 * node:crypto, traded for an access token, then plain Drive v3 calls over fetch. Share the folder
 * with the service account's address (Viewer is enough) and set GDRIVE_FOLDER_ID.
 *
 * A Drive file is tracked by its remote id. When its modifiedTime or its md5Checksum changes,
 * the file is downloaded and parsed again and its samples are replaced (see importer.js), so a
 * corrected or extended export updates the day instead of being ignored as "already seen".
 * Unchanged files are skipped without a download. New or changed files go through the same
 * parser and sha256/content dedupe as the local folder, so the two sources can run side by side
 * without producing duplicates. */
import fs from 'node:fs'
import { createSign } from 'node:crypto'
import { CONFIG, driveConfigured } from '../config.js'
import { HEALTH_EXTENSIONS, extensionOf, parseFile } from '../parsers/index.js'
import { sha256 } from '../util/hash.js'
import { sourceId, importParsed, finishFile, findRemoteFile, remoteUnchanged, registerRemoteFile, touchRemoteFile } from './importer.js'

const MAX_FILE = 64 * 1024 * 1024
const MAX_FILES = 3000
const MAX_DEPTH = 8
const FOLDER_MIME = 'application/vnd.google-apps.folder'

let tokenCache = null

function account() {
  if (CONFIG.drive.accountJson) return JSON.parse(CONFIG.drive.accountJson)
  if (CONFIG.drive.accountFile) return JSON.parse(fs.readFileSync(CONFIG.drive.accountFile, 'utf8'))
  throw new Error('no service-account credentials configured')
}

const b64url = buf => Buffer.from(buf).toString('base64')
  .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')

async function accessToken() {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token
  const acct = account()
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({
    iss: acct.client_email,
    scope: 'https://www.googleapis.com/auth/drive.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }))
  const signer = createSign('RSA-SHA256')
  signer.update(head + '.' + claim)
  const jwt = head + '.' + claim + '.' + b64url(signer.sign(acct.private_key))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    })
  })
  if (!res.ok) throw new Error(`drive token ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const body = await res.json()
  tokenCache = { token: body.access_token, exp: Date.now() + (Number(body.expires_in) || 3600) * 1000 }
  return tokenCache.token
}

async function listFolder(token, folderId) {
  const out = []
  let pageToken = null
  do {
    const params = new URLSearchParams({
      q: `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, md5Checksum)',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true'
    })
    if (CONFIG.drive.sharedDriveId) {
      params.set('corpora', 'drive')
      params.set('driveId', CONFIG.drive.sharedDriveId)
    }
    if (pageToken) params.set('pageToken', pageToken)
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
    if (!res.ok) throw new Error(`drive list ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const body = await res.json()
    out.push(...(body.files || []))
    pageToken = body.nextPageToken || null
  } while (pageToken)
  return out
}

async function download(token, id) {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`drive download ${res.status}`)
  return Buffer.from(await res.arrayBuffer())
}

async function collect(token, folderId, depth = 0, out = []) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return out
  const items = await listFolder(token, folderId)
  for (const item of items) {
    if (out.length >= MAX_FILES) break
    if (item.mimeType === FOLDER_MIME) { await collect(token, item.id, depth + 1, out); continue }
    if (HEALTH_EXTENSIONS.has(extensionOf(item.name))) out.push(item)
  }
  return out
}

export async function syncDrive(uid) {
  if (!driveConfigured()) return { skipped: true, files: 0, newFiles: 0, rows: 0 }
  const sid = sourceId('drive')
  const token = await accessToken()
  const items = await collect(token, CONFIG.drive.folderId)
  let files = 0, newFiles = 0, rows = 0
  for (const item of items) {
    files++
    const modified = item.modifiedTime || null
    const md5 = item.md5Checksum || null
    const known = findRemoteFile(sid, item.id)
    // Same version already imported (modifiedTime and md5 both unchanged): no download.
    // A changed stamp on either field falls through and the file is read again.
    if (remoteUnchanged(known, modified, md5)) continue
    let buffer
    try { buffer = await download(token, item.id) } catch (err) {
      const reg = registerRemoteFile({
        sourceId: sid, name: item.name, remoteId: item.id, ext: extensionOf(item.name),
        size: Number(item.size) || null, hash: `remote:${item.id}:${modified || ''}`,
        md5Checksum: md5, modifiedAt: modified
      })
      if (reg.id) finishFile(reg.id, 'error', { error: String(err.message || err).slice(0, 500) })
      continue
    }
    if (buffer.length <= 0 || buffer.length > MAX_FILE) continue
    const hash = sha256(buffer)
    // The stamps moved but the bytes did not (a re-upload of the same export, or the
    // first sync after md5 tracking was added): keep the imported samples, refresh
    // the tracked stamps so the next sync can skip the download.
    if (known && known.status === 'imported' && known.sha256 === hash) {
      touchRemoteFile(known.id, {
        name: item.name, ext: extensionOf(item.name), size: buffer.length,
        md5Checksum: md5, modifiedAt: modified
      })
      continue
    }
    const reg = registerRemoteFile({
      sourceId: sid, name: item.name, remoteId: item.id, ext: extensionOf(item.name),
      size: buffer.length, hash, md5Checksum: md5, modifiedAt: modified
    })
    if (reg.duplicate) continue
    newFiles++
    const parsed = await parseFile({
      name: item.name, buffer, tz: CONFIG.tz,
      modifiedAt: modified ? Date.parse(modified) : null
    })
    if (parsed.kind === 'unknown' || (!parsed.samples?.length && !parsed.workouts?.length)) {
      finishFile(reg.id, 'unknown', { preview: parsed.preview || null })
      continue
    }
    try {
      const out = importParsed({ uid, parsed, source: 'drive', fileId: reg.id, fileName: item.name })
      rows += out.samples + out.workouts
      finishFile(reg.id, 'imported', { importedAt: new Date().toISOString() })
    } catch (err) {
      finishFile(reg.id, 'error', { error: String(err.message || err).slice(0, 500) })
    }
  }
  return { files, newFiles, rows }
}
