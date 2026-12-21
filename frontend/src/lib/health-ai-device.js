// The Health Hub's AI features (health analysis, nutrition coach) straight from this
// phone with the user's own key — no laptop needed. The device configuration and the
// key are the Coach's BYOK ones (coach-device.js / coach-secrets.js: provider, model
// and the key in secure storage, never in S or a backup). The provider adapters and
// the guarded fetch are the Coach's own (coach-local.js, imported lazily so this
// stays out of the main bundle until actually used).
//
// Privacy gate, stricter than the server's: the payload is stripped of every key
// naming symptoms, illness, medication or chronicle data — at any depth — before it
// is serialized into the prompt. What remains is the anonymised aggregate payload
// (lib/anonymized-stats.js allowlist) or the coach's dietary preferences.
import { loadCoachDevice } from './coach-device.js'
import { getApiKey } from './coach-secrets.js'
import { HTTP_PROVIDERS } from '../../../api/coach/core/providers.js'

const SENSITIVE_RE = /symptom|illness|medication|chronic/i

/** The payload with every sensitive key removed (recursively, input untouched). */
export function stripSensitiveKeys(payload) {
  if (Array.isArray(payload)) return payload.map(stripSensitiveKeys)
  if (!payload || typeof payload !== 'object') return payload
  const out = {}
  for (const [k, v] of Object.entries(payload)) {
    if (SENSITIVE_RE.test(k)) continue
    out[k] = stripSensitiveKeys(v)
  }
  return out
}

/** JSON out of a model answer: fences and surrounding prose tolerated. */
export function parseJsonText(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('Die KI hat kein brauchbares JSON geantwortet.')
  return JSON.parse(raw.slice(start, end + 1))
}

const strList = (v, max = 8) => (Array.isArray(v) ? v.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean).slice(0, max) : [])

/** The server's analysis shape (health-ai.js shapeAnalysis, trimmed to what the screen reads). */
export function normalizeAnalysis(raw = {}) {
  const o = raw && typeof raw === 'object' ? raw : {}
  return {
    summary: String(o.summary || '').slice(0, 2000),
    findings: (Array.isArray(o.findings) ? o.findings : []).slice(0, 10).map(f => ({
      area: String(f?.area || '').slice(0, 60),
      observation: String(f?.observation || '').slice(0, 800),
      possibleCauses: strList(f?.possibleCauses),
      riskFactors: strList(f?.riskFactors),
      recommendation: String(f?.recommendation || '').slice(0, 800)
    })).filter(f => f.observation || f.recommendation),
    prevention: strList(o.prevention, 12),
    plan: o.plan && typeof o.plan === 'object' ? o.plan : {},
    disclaimer: String(o.disclaimer || 'Ersetzt keine ärztliche Diagnose – bei anhaltenden Beschwerden bitte Arzt konsultieren').slice(0, 500)
  }
}

const noKeyError = () => Object.assign(
  new Error('Kein eigener API-Schlüssel auf diesem Handy hinterlegt (Einstellungen → Coach).'),
  { code: 'no-device-key' })

/**
 * One device-side AI call. `payload` is stripped of sensitive keys here, once, so no
 * caller can forget the gate. Resolves with the model's raw text; rejects with
 * {code:'no-device-key'} when this phone has no BYOK setup (the UI's hint case) or
 * {code:'device-ai-failed'} on a provider failure. `deps` exists for tests.
 */
export async function runDeviceHealthAi({ system, instruction, payload, schema = null, maxTokens = 16000 } = {},
  deps = {}) {
  const d = deps.device || await loadCoachDevice()
  const key = deps.key !== undefined ? deps.key : await getApiKey().catch(() => null)
  if (!d || d.mode !== 'byok' || !d.provider || !key) throw noKeyError()
  const mod = deps.adapters && deps.fetch ? null : await import('./coach-local.js')
  const adapter = (deps.adapters || mod.ADAPTERS)?.[d.provider]
  if (!adapter) throw noKeyError()
  const guardedFetch = deps.fetch || mod.guardedFetch
  const timeoutMs = deps.timeoutMs || mod.timeoutFor(d.provider)
  const cfg = { provider: d.provider, providerOptions: d.baseUrl ? { [d.provider]: { baseUrl: d.baseUrl } } : {} }
  const env = { [HTTP_PROVIDERS[d.provider].apiKeyEnv]: key }
  const prompt = `${instruction}\n\nDaten (JSON):\n${JSON.stringify(stripSensitiveKeys(payload || {}))}`
  const r = await adapter.invoke({
    cfg, prompt, system: system || null, schema, env,
    model: d.model || null, timeoutMs, maxTokens, fetch: guardedFetch
  })
  if (!r || r.code !== 0 || !r.text) {
    throw Object.assign(new Error(String(r?.stderr || 'Die KI hat nicht geantwortet.').slice(0, 300)),
      { code: 'device-ai-failed' })
  }
  return r.text
}
