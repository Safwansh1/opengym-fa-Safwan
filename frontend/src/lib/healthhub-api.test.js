// The Health Hub fetch base (lib/healthhub-api.js): paired from the phone the requests go
// to the paired server with its bearer; unpaired/web they stay relative with cookies.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { setRemoteAuth } from './api.js'
import { healthHubUrl, healthHubGet, healthHubSend } from './healthhub-api.js'

afterEach(() => setRemoteAuth('', null))

describe('healthHubUrl', () => {
  it('uses the paired base when paired', () => {
    setRemoteAuth('https://server.example/', 'tok-1')
    expect(healthHubUrl('overview?from=a&to=b')).toBe('https://server.example/health-hub/api/overview?from=a&to=b')
  })

  it('stays relative when unpaired (web / server.url mode)', () => {
    expect(healthHubUrl('status', '/gym')).toBe('/gym/health-hub/api/status')
    expect(healthHubUrl('status')).toBe('/health-hub/api/status')
  })
})

describe('healthHubGet/Send', () => {
  it('sends bearer + omit credentials when paired, cookies when not', async () => {
    const seen = []
    const fetchImpl = async (url, init) => {
      seen.push([url, init])
      return { ok: true, status: 200, json: async () => ({ ok: true }) }
    }
    setRemoteAuth('https://server.example', 'tok-1')
    await healthHubGet('status', { fetchImpl })
    expect(seen[0][0]).toBe('https://server.example/health-hub/api/status')
    expect(seen[0][1].headers.Authorization).toBe('Bearer tok-1')
    expect(seen[0][1].credentials).toBe('omit')

    setRemoteAuth('', null)
    await healthHubGet('status', { fetchImpl, apiBase: '/gym' })
    expect(seen[1][0]).toBe('/gym/health-hub/api/status')
    expect(seen[1][1].credentials).toBe('include')

    await healthHubSend('goals', 'PUT', { x: 1 }, { fetchImpl })
    expect(seen[2][1].method).toBe('PUT')
    expect(seen[2][1].body).toBe(JSON.stringify({ x: 1 }))
  })

  it('aborts after the timeout so a hung server cannot block the screen', async () => {
    const fetchImpl = (url, init) => new Promise((_, reject) => {
      init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    })
    await expect(healthHubGet('status', { fetchImpl, timeoutMs: 20 })).rejects.toMatchObject({ code: 'offline' })
    await expect(healthHubGet('status', { fetchImpl, timeoutMs: 20 })).rejects.not.toThrow(/aborted/i)
  })

  it('turns immediate network failures into the clean offline error, never raw fetch text', async () => {
    for (const err of [
      new TypeError('Failed to fetch'),
      Object.assign(new Error('NetworkError when attempting to fetch resource'), { name: 'TypeError' }),
      new Error('Load failed')
    ]) {
      const fetchImpl = async () => { throw err }
      const caught = await healthHubGet('status', { fetchImpl }).catch(e => e)
      expect(caught.code).toBe('offline')
      expect(caught.message).not.toMatch(/failed to fetch|networkerror|load failed/i)
    }
  })

  it('throws the server error message on a failed answer', async () => {
    const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({ error: 'not signed in' }) })
    await expect(healthHubGet('status', { fetchImpl })).rejects.toThrow('not signed in')
  })
})
