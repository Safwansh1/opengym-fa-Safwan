/* Health Hub configuration. Everything optional has a safe default so the container starts on a
 * plain `docker compose up` and says what is off in GET /health-hub/api/status, rather than
 * failing to boot. The values come from the same root .env the rest of the stack reads. */
const int = (v, fallback) => {
  const n = Number.parseInt(String(v ?? '').trim(), 10)
  return Number.isFinite(n) ? n : fallback
}
const bool = v => /^(1|true|yes|on)$/i.test(String(v ?? '').trim())

export const CONFIG = {
  port: int(process.env.PORT, 3101),
  dataDir: String(process.env.DATA_DIR || '/data').replace(/\/+$/, '') || '/data',
  apiUrl: String(process.env.OPENGYM_API_URL || 'http://api:3000').replace(/\/+$/, ''),
  origin: String(process.env.ORIGIN || '').replace(/\/+$/, ''),
  uid: String(process.env.HEALTH_HUB_UID || '').trim(),
  tz: String(process.env.HEALTH_TZ || 'Europe/Berlin').trim() || 'Europe/Berlin',
  syncMinutes: Math.max(0, int(process.env.HEALTH_SYNC_MINUTES, 15)),
  localDir: String(process.env.HEALTH_LOCAL_DIR || '').trim(),
  drive: {
    folderId: String(process.env.GDRIVE_FOLDER_ID || '').trim(),
    sharedDriveId: String(process.env.GDRIVE_SHARED_DRIVE_ID || '').trim(),
    accountFile: String(process.env.GDRIVE_SERVICE_ACCOUNT_FILE || '').trim(),
    accountJson: String(process.env.GDRIVE_SERVICE_ACCOUNT_JSON || '').trim()
  },
  uploadMaxBytes: Math.max(1, int(process.env.HEALTH_UPLOAD_MAX_MB, 32)) * 1024 * 1024,
  log: msg => console.log(new Date().toISOString(), '[health-hub]', msg),
  warn: msg => console.warn(new Date().toISOString(), '[health-hub]', msg)
}

export const driveConfigured = () => !!(CONFIG.drive.folderId && (CONFIG.drive.accountFile || CONFIG.drive.accountJson))
export const localConfigured = () => !!CONFIG.localDir
export const schedulerConfigured = () => !!CONFIG.uid && (driveConfigured() || localConfigured())
export const debug = bool(process.env.HEALTH_HUB_DEBUG)
