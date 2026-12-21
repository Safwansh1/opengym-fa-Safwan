import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'

// The paired app calls the Health Hub cross-origin (bundled assets -> Tailscale server):
// CORS must answer for the app origins only, and a Bearer request is exempt from the
// cookie CSRF origin check. A cookie session from a foreign origin stays refused.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-cors-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.ORIGIN = 'https://gym.example.test'

const { csrfOk } = await import('../src/auth.js')
const { handle } = await import('../src/routes.js')
const { db } = await import('../src/db.js')

test('csrfOk exempts Bearer requests, never cookie-shaped foreign posts', () => {
  const post = (headers) => ({ method: 'POST', headers })
  assert.equal(csrfOk(post({ origin: 'https://localhost', 'sec-fetch-site': 'cross-site' })), false)
  assert.equal(csrfOk(post({ origin: 'https://localhost', 'sec-fetch-site': 'cross-site', authorization: 'Bearer paired-token' })), true)
  assert.equal(csrfOk(post({ origin: 'https://gym.example.test', 'sec-fetch-site': 'same-origin' })), true)
  assert.equal(csrfOk({ method: 'GET', headers: { origin: 'https://localhost' } }), true)
  assert.equal(csrfOk({ method: 'OPTIONS', headers: {} }), true)
})

const realFetch = globalThis.fetch
globalThis.fetch = async url => {
  if (String(url).endsWith('/api/me')) {
    return { ok: true, status: 200, json: async () => ({ user: { id: 'u1', name: 'Test' } }) }
  }
  throw new Error('unexpected fetch ' + url)
}

const call = async ({ method = 'GET', path = '/health-hub/api/overview', headers = {} }) => {
  const req = Readable.from([])
  req.method = method
  req.headers = headers
  const res = {
    status: null, headers: {}, text: '',
    setHeader(k, v) { this.headers[k] = v },
    writeHead(code, hdrs) { this.status = code; Object.assign(this.headers, hdrs || {}) },
    end(chunk) { if (chunk) this.text += chunk }
  }
  await handle(req, res, new URL('https://gym.example.test' + path))
  return res
}

test('preflight from the app origin answers 204 with CORS headers, foreign origins get none', async () => {
  const pre = await call({
    method: 'OPTIONS',
    headers: {
      origin: 'https://localhost',
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization,content-type',
      'access-control-request-private-network': 'true'
    }
  })
  assert.equal(pre.status, 204)
  assert.equal(pre.headers['Access-Control-Allow-Origin'], 'https://localhost')
  assert.equal(pre.headers['Access-Control-Allow-Private-Network'], 'true')
  assert.match(pre.headers['Access-Control-Allow-Headers'], /Authorization/)

  const foreign = await call({
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example', 'access-control-request-method': 'GET' }
  })
  assert.equal(foreign.status, 204)
  assert.equal(foreign.headers['Access-Control-Allow-Origin'], undefined)
})

test('a paired GET from the app origin carries CORS headers and reaches the session check', async () => {
  const res = await call({
    path: '/health-hub/api/status',
    headers: { origin: 'https://localhost', authorization: 'Bearer paired-token' }
  })
  assert.equal(res.status, 200)
  assert.equal(res.headers['Access-Control-Allow-Origin'], 'https://localhost')
  const body = JSON.parse(res.text)
  assert.equal(body.account, 'u1')
})

test.after(() => { globalThis.fetch = realFetch; db.close() })
