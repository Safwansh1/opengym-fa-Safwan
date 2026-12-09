/* Health Hub's own process. It serves only /health-hub/api/*; the user interface is a route in
 * the openGym SPA, so this container has no page to serve and no public port. The database is
 * opened and migrated on import (db.js), then the scheduler starts. */
import http from 'node:http'
import { CONFIG } from './config.js'
import { db } from './db.js'
import { handle } from './routes.js'
import { startScheduler } from './sync/scheduler.js'

const server = http.createServer((req, res) => {
  let url
  try { url = new URL(req.url, 'http://health-hub.local') } catch {
    res.writeHead(400).end()
    return
  }
  handle(req, res, url).catch(err => {
    CONFIG.warn(`unhandled: ${err.stack || err.message}`)
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'internal error' }))
  })
})

server.listen(CONFIG.port, () => {
  CONFIG.log(`listening on :${CONFIG.port}, data in ${CONFIG.dataDir}`)
  startScheduler()
})

const stop = signal => () => {
  CONFIG.log(`${signal}, closing`)
  server.close(() => { try { db.close() } catch {} process.exit(0) })
  setTimeout(() => process.exit(0), 5000).unref()
}
process.on('SIGTERM', stop('SIGTERM'))
process.on('SIGINT', stop('SIGINT'))
