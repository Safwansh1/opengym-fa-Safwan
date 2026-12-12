/* The AI health analysis. The model only ever sees the anonymised payload the browser built
 * (frontend/src/lib/anonymized-stats.js): aggregate numbers, age group, sex, BMI band, symptom
 * counts. This module adds the prompt, parses the answer into a stable shape, stores the
 * report and applies the plan it proposes to what the Health Hub owns (nutrition targets,
 * sleep goal, breathing and training tasks). It never writes the core plan or core state. */
import { all, get, run, nowIso } from '../db.js'
import { callProvider, parseAiJson } from './ai.js'
import { saveSettings } from './store.js'
import { createTask } from '../health/planning.js'

const bad = (msg, status = 400) => {
  const err = new Error(msg)
  err.status = status
  return err
}

/* The only keys the model may receive. The browser already builds the payload from scratch,
 * but the server checks it again: a stray name or id is dropped, never forwarded. */
export const ALLOWED_KEYS = [
  'alterGruppe', 'geschlecht', 'bmiBereich', 'avgSleepHours', 'sleepGoalHours', 'restingHrTrend',
  'avgRestingHr', 'hrvTrend', 'avgHrv', 'bpAvg', 'tempDelta', 'spo2Min', 'symptomCounts',
  'illnessDays', 'workoutLoad', 'calorieBalance', 'avgStress', 'breathingMinutes', 'tasksPct'
]
const NUMERIC_KEYS = new Set(['avgSleepHours', 'sleepGoalHours', 'avgRestingHr', 'avgHrv', 'tempDelta', 'spo2Min', 'illnessDays', 'workoutLoad', 'calorieBalance', 'avgStress', 'breathingMinutes', 'tasksPct'])

export function cleanPayload(raw = {}) {
  const out = {}
  for (const key of ALLOWED_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue
    const value = raw[key]
    if (value == null) continue
    if (NUMERIC_KEYS.has(key)) {
      // A German decimal comma survives: the browser sends numbers, a hand-written payload may not.
      const n = Number(String(value).replace(',', '.'))
      if (Number.isFinite(n)) out[key] = Math.round(n * 10) / 10
    } else if (key === 'symptomCounts') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        out.symptomCounts = Object.fromEntries(Object.entries(value).slice(0, 20)
          .map(([k, v]) => [String(k).slice(0, 60), Math.max(0, Math.round(Number(v) || 0))]))
      }
    } else if (key === 'bpAvg') {
      const m = /^(\d{2,3})\s*\/\s*(\d{2,3})$/.exec(String(value))
      if (m) out.bpAvg = `${m[1]}/${m[2]}`
    } else {
      out[key] = String(value).slice(0, 40)
    }
  }
  return out
}

export const HEALTH_SYSTEM = 'Du bist ein vorsichtiger Gesundheits- und Trainingsanalyst. Du arbeitest nur mit aggregierten, anonymisierten Kennzahlen. Du stellst keine Diagnosen, sondern nennst mögliche Zusammenhänge, Risikofaktoren und Prävention. Antworte auf Deutsch und nur mit gültigem JSON.'

export function healthPrompt(payload = {}) {
  return [
    'Analysiere diese anonymisierten Gesundheits- und Trainingskennzahlen.',
    'Daten: ' + JSON.stringify(cleanPayload(payload)),
    'Suche Muster: wiederkehrende Infekte, Erschöpfung, Kopfschmerzen, Magen-Darm, erhöhte Hauttemperatur, sinkende HFV nach harten Trainingswochen, Schlafmangel.',
    'Nenne mögliche Ursachen und Risikofaktoren, aber keine Diagnose.',
    'Antworte ausschließlich mit JSON in dieser Form:',
    '{"summary":"3-4 Sätze","findings":[{"area":"Schlaf|Herz|Blutdruck|Temperatur|Stress|Erkrankung","observation":"...","possibleCauses":["..."],"riskFactors":["..."],"recommendation":"..."}],"prevention":["..."],"plan":{"training":[{"title":"...","details":"...","intensity":"leicht|mittel|hart"}],"breathing":[{"title":"...","minutes":5}],"sleepGoalHours":8,"nutrition":{"kcal":2100,"proteinG":150,"note":"..."},"shopping":[{"name":"...","amount":0,"unit":"g"}]},"disclaimer":"..."}',
    'Der Hinweis "Ersetzt keine ärztliche Diagnose – bei anhaltenden Beschwerden bitte Arzt konsultieren" gehört in disclaimer.'
  ].join('\n')
}

const strList = (v, max = 8) => (Array.isArray(v) ? v.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean).slice(0, max) : [])

export function shapeAnalysis(raw = {}) {
  const plan = raw.plan && typeof raw.plan === 'object' ? raw.plan : {}
  return {
    summary: String(raw.summary || '').slice(0, 2000),
    findings: (Array.isArray(raw.findings) ? raw.findings : []).slice(0, 10).map(f => ({
      area: String(f?.area || '').slice(0, 60),
      observation: String(f?.observation || '').slice(0, 800),
      possibleCauses: strList(f?.possibleCauses),
      riskFactors: strList(f?.riskFactors),
      recommendation: String(f?.recommendation || '').slice(0, 800)
    })).filter(f => f.observation || f.recommendation),
    prevention: strList(raw.prevention, 12),
    plan: {
      training: (Array.isArray(plan.training) ? plan.training : []).slice(0, 10).map(x => ({
        title: String(x?.title || 'Training').slice(0, 120),
        details: String(x?.details || '').slice(0, 500),
        intensity: ['leicht', 'mittel', 'hart'].includes(x?.intensity) ? x.intensity : 'mittel'
      })),
      breathing: (Array.isArray(plan.breathing) ? plan.breathing : []).slice(0, 10).map(x => ({
        title: String(x?.title || 'Atemübung').slice(0, 120),
        minutes: Math.max(1, Math.min(30, Number(x?.minutes) || 5))
      })),
      sleepGoalHours: Math.max(6, Math.min(10, Number(plan.sleepGoalHours) || 8)),
      nutrition: {
        kcal: Math.max(500, Math.min(12000, Number(plan.nutrition?.kcal) || 0)) || null,
        proteinG: Math.max(0, Math.min(400, Number(plan.nutrition?.proteinG) || 0)) || null,
        note: String(plan.nutrition?.note || '').slice(0, 500)
      },
      shopping: (Array.isArray(plan.shopping) ? plan.shopping : []).slice(0, 40).map(x => ({
        name: String(x?.name || '').slice(0, 120),
        amount: Number(x?.amount) > 0 ? Number(x.amount) : null,
        unit: String(x?.unit || '').slice(0, 20)
      })).filter(x => x.name)
    },
    disclaimer: String(raw.disclaimer || 'Ersetzt keine ärztliche Diagnose – bei anhaltenden Beschwerden bitte Arzt konsultieren.').slice(0, 500)
  }
}

export async function generateHealthAnalysis({ ai, payload, fetchImpl = globalThis.fetch }) {
  if (!ai?.apiKey) throw bad('Für die KI-Analyse fehlt noch ein API-Schlüssel (Konto → KI-Einstellungen).', 409)
  const clean = cleanPayload(payload)
  if (!Object.keys(clean).length) throw bad('Keine Statistikdaten für die Analyse.')
  const out = await callProvider(ai, { system: HEALTH_SYSTEM, text: healthPrompt(clean), json: true }, fetchImpl)
  const parsed = parseAiJson(out.text)
  if (!parsed) throw bad('Die KI-Antwort war kein lesbares JSON. Bitte erneut versuchen.', 502)
  return { payload: clean, analysis: shapeAnalysis(parsed), text: out.text }
}

export function saveHealthReport(uid, { payload, analysis }) {
  const res = run(`INSERT INTO ai_reports (uid, kind, title, payload, analysis, plan, applied, created_at)
       VALUES (?, 'health', ?, ?, ?, ?, '[]', ?)`,
  uid, 'KI-Gesundheitsanalyse', JSON.stringify(payload || {}), JSON.stringify(analysis || {}),
    JSON.stringify(analysis?.plan || {}), nowIso())
  return latestHealthReport(uid, Number(res.lastInsertRowid))
}

const shapeRow = r => r && {
  id: r.id, title: r.title, createdAt: r.created_at,
  payload: (() => { try { return JSON.parse(r.payload) } catch { return {} } })(),
  analysis: (() => { try { return JSON.parse(r.analysis) } catch { return {} } })(),
  applied: (() => { try { return JSON.parse(r.applied) } catch { return [] } })()
}

export function latestHealthReport(uid, id = null) {
  const row = id
    ? get('SELECT * FROM ai_reports WHERE uid = ? AND id = ?', uid, id)
    : get("SELECT * FROM ai_reports WHERE uid = ? AND kind = 'health' ORDER BY id DESC LIMIT 1", uid)
  return shapeRow(row)
}

export function listHealthReports(uid, limit = 20) {
  return all("SELECT * FROM ai_reports WHERE uid = ? AND kind = 'health' ORDER BY id DESC LIMIT ?", uid, limit).map(shapeRow)
}

/** Apply the plan to what the module owns: nutrition targets, the sleep goal, breathing and
 *  training tasks. Returns the list of what happened, for the UI to show. */
export function applyHealthPlan(uid, reportId) {
  const report = reportId ? latestHealthReport(uid, reportId) : latestHealthReport(uid)
  if (!report) throw bad('Kein KI-Bericht gefunden.', 404)
  const plan = report.analysis?.plan || {}
  const applied = []

  if (plan.nutrition?.kcal || plan.nutrition?.proteinG) {
    saveSettings(uid, {
      ...(plan.nutrition.kcal ? { kcalTarget: plan.nutrition.kcal } : {}),
      ...(plan.nutrition.proteinG ? { proteinTargetG: plan.nutrition.proteinG } : {})
    })
    applied.push(`Ernährungsziel ${plan.nutrition.kcal || '-'} kcal · ${plan.nutrition.proteinG || '-'} g Protein`)
  }
  if (plan.sleepGoalHours) {
    run('UPDATE profiles SET sleep_goal_min = ?, updated_at = ? WHERE uid = ?',
      Math.round(plan.sleepGoalHours * 60), nowIso(), uid)
    applied.push(`Schlafziel ${plan.sleepGoalHours} h`)
  }
  for (const b of plan.breathing || []) {
    createTask(uid, {
      kind: 'relax', title: b.title, details: 'Aus der KI-Gesundheitsanalyse', rhythm: 'daily',
      perDay: 1, startTime: '20:00', endTime: '22:00'
    })
    applied.push(`Atemübung: ${b.title} (${b.minutes} Min)`)
  }
  for (const tr of plan.training || []) {
    createTask(uid, {
      kind: 'training', title: tr.title, details: `${tr.intensity} · ${tr.details}`.slice(0, 500),
      rhythm: 'daily', perDay: 1, startTime: '17:30', endTime: '19:00'
    })
    applied.push(`Training: ${tr.title} (${tr.intensity})`)
  }
  run('UPDATE ai_reports SET applied = ? WHERE id = ? AND uid = ?', JSON.stringify(applied), report.id, uid)
  return { applied, report: latestHealthReport(uid, report.id) }
}
