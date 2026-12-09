/* The module's own database. SQLite comes with Node (node:sqlite), so the container has no
 * native build step and no extra dependency. Migrations are numbered .sql files applied in
 * order; PRAGMA user_version records how far we are, so a restart is a no-op. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { CONFIG } from './config.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MIGRATIONS = path.join(HERE, 'migrations')

fs.mkdirSync(CONFIG.dataDir, { recursive: true })
export const dbFile = path.join(CONFIG.dataDir, 'health.sqlite')

export const db = new DatabaseSync(dbFile)

// WAL keeps a read (the UI) from waiting behind an import. busy_timeout lets the scheduler and a
// manual sync settle instead of throwing "database is locked".
db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA busy_timeout = 5000')
db.exec('PRAGMA foreign_keys = ON')

function migrate() {
  const files = fs.readdirSync(MIGRATIONS)
    .filter(f => /^\d+_.+\.sql$/.test(f))
    .sort((a, b) => Number(a.split('_')[0]) - Number(b.split('_')[0]))
  const row = db.prepare('PRAGMA user_version').get()
  let current = Number(row?.user_version || 0)
  for (const file of files) {
    const version = Number(file.split('_')[0])
    if (version <= current) continue
    const sql = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8')
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(sql)
      db.exec(`PRAGMA user_version = ${version}`)
      db.exec('COMMIT')
      current = version
      CONFIG.log(`migration ${file} applied`)
    } catch (err) {
      db.exec('ROLLBACK')
      throw new Error(`migration ${file} failed: ${err.message}`)
    }
  }
}

migrate()

export const nowIso = () => new Date().toISOString()

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export const all = (sql, ...args) => db.prepare(sql).all(...args)
export const get = (sql, ...args) => db.prepare(sql).get(...args)
export const run = (sql, ...args) => db.prepare(sql).run(...args)

/** A safe SQLite integer/number or null. */
export const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
