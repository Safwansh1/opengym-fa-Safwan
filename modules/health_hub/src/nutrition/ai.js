/* The optional AI layer. It talks to the provider the account configured, server-side, so the
 * key never reaches the browser. The request builders and parsers are pure and exported, which
 * lets the tests cover every provider shape without a network call. A missing key is a clear
 * 409 for the UI, never a crash. */

/* A whole 7-day program with 21 meals needs longer than a short coach answer. 25 s is the
 * ceiling for the planner call; the model gets the time to finish the week without the request
 * being cut off halfway. Other AI calls keep the generous default. */
export const AI_TIMEOUT_MS = 25_000
const DEFAULT_AI_TIMEOUT_MS = 90_000

export const DEFAULT_MODELS = {
  gemini: 'gemini-3.8-flash',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-3-5-haiku-latest',
  custom: 'gpt-4o-mini'
}

/* Models to try when the provider says the chosen one is gone: Google retires Gemini models
 * often ("This model models/gemini-2.0-flash is no longer available"). The first entry is the
 * default; the rest are fallbacks, in order. */
export const MODEL_FALLBACKS = {
  gemini: ['gemini-3.8-flash', 'gemini-2.5-flash'],
  openai: ['gpt-4o-mini'],
  anthropic: ['claude-3-5-haiku-latest'],
  custom: []
}

const modelGone = (status, message) => status === 404
  || /no longer available|not found|invalid model|model.*(does not exist|not supported)/i.test(String(message || ''))

const bad = (msg, status = 400) => {
  const err = new Error(msg)
  err.status = status
  return err
}

export const maskKey = key => {
  const s = String(key || '')
  return s ? `${s.slice(0, 3)}…${s.slice(-3)}` : ''
}

export function stripCodeFence(text) {
  const s = String(text || '').trim()
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(s)
  return m ? m[1].trim() : s
}

/** The first JSON object/array in a model answer. Models wrap JSON in prose often enough that a
 * plain JSON.parse is not enough. */
export function parseAiJson(text) {
  const clean = stripCodeFence(text)
  try { return JSON.parse(clean) } catch {}
  const start = clean.search(/[[{]/)
  if (start < 0) return null
  const open = clean[start]
  const close = open === '{' ? '}' : ']'
  const end = clean.lastIndexOf(close)
  if (end <= start) return null
  try { return JSON.parse(clean.slice(start, end + 1)) } catch { return null }
}

export function extractText(provider, json) {
  if (provider === 'gemini') {
    return (json?.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('\n').trim()
  }
  if (provider === 'anthropic') {
    return (json?.content || []).map(p => p.text || '').join('\n').trim()
  }
  const content = json?.choices?.[0]?.message?.content
  if (Array.isArray(content)) return content.map(c => c.text || '').join('\n').trim()
  return String(content || '').trim()
}

/** Build the exact HTTP request for a provider. Kept pure for the tests. */
export function providerRequest(settings, { system = '', text = '', image = null, json = true, model: modelOverride = '' } = {}) {
  const provider = settings.provider || 'gemini'
  const model = String(modelOverride || settings.model || '').trim() || DEFAULT_MODELS[provider] || DEFAULT_MODELS.gemini
  const key = String(settings.apiKey || '')
  if (!key) throw bad('Für den KI-Coach fehlt noch ein API-Schlüssel.', 409)
  if (!text && !image) throw bad('Keine Anfrage.')

  if (provider === 'gemini') {
    const parts = []
    if (text) parts.push({ text })
    if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.base64 } })
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
      headers: { 'content-type': 'application/json' },
      body: {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [{ role: 'user', parts }],
        ...(json ? { generationConfig: { responseMimeType: 'application/json' } } : {})
      }
    }
  }

  if (provider === 'anthropic') {
    const content = []
    if (text) content.push({ type: 'text', text })
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.base64 } })
    return {
      url: 'https://api.anthropic.com/v1/messages',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: {
        model, max_tokens: 2000, ...(system ? { system } : {}),
        messages: [{ role: 'user', content }]
      }
    }
  }

  const base = provider === 'custom'
    ? String(settings.baseUrl || '').replace(/\/+$/, '')
    : 'https://api.openai.com/v1'
  if (!base) throw bad('Für einen eigenen Anbieter fehlt die Basis-URL.', 400)
  const content = image
    ? [
        ...(text ? [{ type: 'text', text }] : []),
        { type: 'image_url', image_url: { url: `data:${image.mime};base64,${image.base64}` } }
      ]
    : text
  return {
    url: `${base}/chat/completions`,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: {
      model,
      messages: [
        ...(system ? [{ role: 'system', content: system }] : []),
        { role: 'user', content }
      ],
      ...(json && !image ? { response_format: { type: 'json_object' } } : {})
    }
  }
}

export async function callProvider(settings, options, fetchImpl = globalThis.fetch) {
  const provider = settings.provider || 'gemini'
  // The configured model first, then the fallbacks: a retired Gemini model answers 404 and
  // the next one is tried instead of failing the whole request.
  const candidates = [...new Set([
    String(settings.model || '').trim() || DEFAULT_MODELS[provider],
    ...(MODEL_FALLBACKS[provider] || [])
  ].filter(Boolean))]
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_AI_TIMEOUT_MS
  let last = null
  for (const model of candidates) {
    const req = providerRequest(settings, { ...options, model })
    let res
    try {
      res = await fetchImpl(req.url, {
        method: 'POST', headers: req.headers, body: JSON.stringify(req.body),
        signal: AbortSignal.timeout(timeoutMs)
      })
    } catch (err) {
      throw bad(`Der Anbieter war nicht erreichbar (${err?.message || 'Netzwerkfehler'}).`, 502)
    }
    const json = await res.json().catch(() => null)
    if (res.ok) return { text: extractText(provider, json), raw: json, model }
    const message = json?.error?.message || json?.error || `HTTP ${res.status}`
    last = { status: res.status, message: String(message).slice(0, 300) }
    if (!modelGone(res.status, message)) break
  }
  throw bad(`Der Anbieter hat abgelehnt: ${last?.message || 'unbekannt'}. Prüfe das Modell in den KI-Einstellungen.`,
    last?.status === 401 || last?.status === 403 ? 409 : 502)
}

const GOAL_LABEL = { cut: 'Abnehmen', bulk: 'Muskelaufbau', recomposition: 'Rekomposition', wellbeing: 'Wohlbefinden' }

export function coachPrompt({ profile = {}, settings = {}, summary = {}, prompt = '', days = 7 } = {}) {
  const target = summary?.target || {}
  const prefs = settings?.preferredProteins?.length ? settings.preferredProteins.join(', ') : 'keine Vorgabe'
  const exclusions = settings?.exclusions?.length ? settings.exclusions.join(', ') : 'keine'
  return [
    'Erstelle einen koordinierten Ernährungs- und Trainingsplan.',
    `Ziel: ${GOAL_LABEL[settings?.goalMode] || settings?.goalMode || 'Rekomposition'}.`,
    `Zeitraum: ${Math.max(1, Math.min(14, Number(days) || 7))} Tage.`,
    `Tagesziel: ${target.kcal ?? 'unbekannt'} kcal, Protein ${target.protein_g ?? '?'} g, Kohlenhydrate ${target.carbs_g ?? '?'} g, Fett ${target.fat_g ?? '?'} g.`,
    `Ausschlüsse und Allergien (strikt einhalten): ${exclusions}.`,
    `Bevorzugte Proteinquellen: ${prefs}.`,
    `Profil: ${profile.sex || 'unbekannt'}, ${profile.birthYear ? new Date().getFullYear() - profile.birthYear : '?'} Jahre, ${profile.heightCm ?? '?'} cm, ${summary?.energy?.weightKg ?? '?'} kg.`,
    summary?.trainingBonus ? `Heute bereits ${summary.trainingBonus} kcal Trainingsbonus erarbeitet; plane genug Protein und Kohlenhydrate um das Training herum.` : '',
    'Antworte ausschließlich mit JSON in dieser Form:',
    '{"summary":"kurze Einordnung","days":[{"day":"YYYY-MM-DD oder Tag 1","meals":[{"slot":"breakfast|lunch|dinner|snack","name":"...","kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0}],"training":"..."}],"shopping":[{"name":"...","amount":0,"unit":"g|ml|Stück"}],"notes":["..."]}',
    prompt ? `Zusätzlicher Wunsch des Nutzers: ${String(prompt).slice(0, 1500)}` : ''
  ].filter(Boolean).join('\n')
}

export const COACH_SYSTEM = 'Du bist ein nüchterner Ernährungs- und Trainingscoach. Du hältst Allergien und Ausschlüsse strikt ein, empfiehlst keine verbotenen Lebensmittel und erfindest keine Nährwerte. Antworte auf Deutsch und nur mit gültigem JSON.'

export async function generateCoachPlan({ ai, settings, profile, summary, prompt, days = 7, fetchImpl = globalThis.fetch }) {
  const text = coachPrompt({ profile, settings, summary, prompt, days })
  const out = await callProvider(ai, { system: COACH_SYSTEM, text, json: true }, fetchImpl)
  const parsed = parseAiJson(out.text)
  return { text: out.text, plan: parsed, request: text }
}

export function photoPrompt({ slot = '', note = '' } = {}) {
  return [
    'Schätze dieses Essensfoto.',
    slot ? `Mahlzeit: ${slot}.` : '',
    note ? `Hinweis: ${String(note).slice(0, 300)}.` : '',
    'Antworte ausschließlich mit JSON:',
    '{"dish":"Name","kcal":0,"protein_g":0,"carbs_g":0,"fat_g":0,"confidence":"hoch|mittel|niedrig","items":[{"name":"...","kcal":0}],"notes":"..."}'
  ].filter(Boolean).join('\n')
}

export const PHOTO_SYSTEM = 'Du schätzt Nährwerte aus einem Foto. Du bist vorsichtig, nennst eine Portion und erfindest keine Genauigkeit. Antworte auf Deutsch und nur mit gültigem JSON.'

export async function analyzeMealPhoto({ ai, image, slot, note, fetchImpl = globalThis.fetch }) {
  if (!image?.base64) throw bad('Kein Foto erhalten.')
  const out = await callProvider(ai, {
    system: PHOTO_SYSTEM, text: photoPrompt({ slot, note }), image, json: true
  }, fetchImpl)
  const parsed = parseAiJson(out.text)
  if (!parsed) throw bad('Die KI-Antwort war kein lesbares JSON. Bitte erneut versuchen.', 502)
  const kcal = Number(parsed.kcal)
  if (!(kcal > 0)) throw bad('Die KI konnte keine Kalorien schätzen. Bitte präzisiere das Foto.', 422)
  return {
    estimate: {
      dish: String(parsed.dish || 'Mahlzeit').slice(0, 160),
      kcal: Math.round(kcal),
      protein_g: Math.max(0, Math.round(Number(parsed.protein_g) || 0)),
      carbs_g: Math.max(0, Math.round(Number(parsed.carbs_g) || 0)),
      fat_g: Math.max(0, Math.round(Number(parsed.fat_g) || 0)),
      confidence: ['hoch', 'mittel', 'niedrig'].includes(parsed.confidence) ? parsed.confidence : 'niedrig',
      items: Array.isArray(parsed.items) ? parsed.items.slice(0, 20) : [],
      notes: String(parsed.notes || '').slice(0, 500)
    },
    text: out.text
  }
}
