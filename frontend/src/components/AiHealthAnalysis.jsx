/* 🤖 KI-Gesundheits- & Statistik-Analyse (100 % Anonymisiert). It gathers the last 30 days,
 * builds the anonymised payload with the privacy-shield allowlist and sends exactly that to the
 * server. The model never sees a name, an e-mail, an id, a birth date or a free note.
 *
 * Shown in Statistik → Health and in the KI-Plan area. The report and the plan it proposes are
 * stored by the server, so it comes back after a reload. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { lastBW } from '../lib/history.js'
import { todayISO } from '../lib/format.js'
import { buildAnonymizedStatsPayload } from '../lib/anonymized-stats.js'
import { healthHubGet } from './StayFitBuffer.jsx'

const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const fmt = (v, digits = 0) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))

async function post(path, body) {
  const res = await fetch('/health-hub/api/' + path, {
    method: 'POST', credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

export default function AiHealthAnalysis({ id = 'ai-health' }) {
  const coreS = useStore(s => s.S)
  const [stats, setStats] = useState(null)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const to = todayISO()
  const from = addDays(to, -29)

  const load = useCallback(async () => {
    try {
      const [health, nutrition, reports] = await Promise.all([
        healthHubGet(`stats-health?from=${from}&to=${to}`),
        healthHubGet(`nutrition/summary?day=${to}&from=${from}`).catch(() => null),
        healthHubGet('ai-health-reports').catch(() => ({ latest: null }))
      ])
      setStats({ ...health, series: nutrition?.series || [] })
      setReport(reports.latest || null)
      setError('')
    } catch (e) { setError(e.message) }
  }, [from, to])
  useEffect(() => { load() }, [load])

  const payload = useMemo(() => {
    if (!stats) return {}
    const bw = (() => { try { return lastBW(coreS) } catch { return null } })()
    return buildAnonymizedStatsPayload({
      age: Number(coreS?.birthYear) > 0 ? new Date().getFullYear() - Number(coreS.birthYear) : null,
      sex: coreS?.body,
      heightCm: coreS?.heightCm,
      weightKg: bw?.w,
      sleepGoalMin: stats.sleepGoalMin,
      daily: stats.daily,
      hrv: stats.hrv,
      illness: stats.illness,
      breathing: stats.breathing,
      series: stats.series,
      tasksPct: stats.tasks?.pct
    })
  }, [stats, coreS])

  const analyze = async () => {
    setBusy('analyze'); setError(''); setMsg('')
    try {
      const out = await post('ai-health-analysis', { payload })
      setReport(out.report)
    } catch (e) {
      // Server weg (unterwegs): dieselbe Analyse direkt vom Handy mit dem eigenen
      // Schlüssel. Der Payload wird im Device-Client von Symptom-/Krankheitsfeldern
      // befreit, bevor er das Handy verlässt.
      try {
        const { runDeviceHealthAi, parseJsonText, normalizeAnalysis } = await import('../lib/health-ai-device.js')
        const text = await runDeviceHealthAi({
          system: 'Du bist ein vorsichtiger Gesundheits- und Trainingsanalyst. Du arbeitest nur mit aggregierten, anonymisierten Kennzahlen. Du stellst keine Diagnosen, sondern nennst mögliche Zusammenhänge, Risikofaktoren und Prävention. Antworte auf Deutsch und nur mit gültigem JSON.',
          instruction: 'Analysiere diese anonymisierten Gesundheits- und Trainingskennzahlen. Antworte ausschließlich mit JSON in dieser Form: {"summary":"3-4 Sätze","findings":[{"area":"Schlaf|Herz|Blutdruck|Temperatur|Stress|Erkrankung","observation":"...","possibleCauses":["..."],"riskFactors":["..."],"recommendation":"..."}],"prevention":["..."],"plan":{},"disclaimer":"..."} Der Hinweis "Ersetzt keine ärztliche Diagnose – bei anhaltenden Beschwerden bitte Arzt konsultieren" gehört in disclaimer.',
          payload
        })
        setReport({ analysis: normalizeAnalysis(parseJsonText(text)), applied: [], local: true })
      } catch (e2) {
        setError(e2.code === 'no-device-key'
          ? 'Server nicht erreichbar und kein eigener API-Schlüssel auf diesem Handy hinterlegt (Einstellungen → Coach).'
          : (e2.message || e.message))
      }
    } finally { setBusy('') }
  }
  const applyPlan = async () => {
    if (!report) return
    if (!report.id) { setMsg('Diese Analyse kam vom Handy (lokal) – die Übernahme braucht den Server.'); return }
    setBusy('plan'); setError(''); setMsg('')
    try {
      const out = await post('ai-health-plan', { reportId: report.id })
      setReport(out.report)
      setMsg(out.applied?.length ? `Übernommen: ${out.applied.join(' · ')}` : 'Der Plan enthielt nichts zum Übernehmen.')
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const analysis = report?.analysis || {}
  const applied = report?.applied || []

  return <div className="card ah-card" id={id}>
    <div className="ah-head">
      <div>
        <h2>🤖 KI-Gesundheits- &amp; Statistik-Analyse</h2>
        <div className="muted small">100 % anonymisiert · letzte 30 Tage · ersetzt keine ärztliche Diagnose</div>
      </div>
    </div>

    <details className="ah-preview">
      <summary>🔒 Datenschutz-Vorschau: Diese anonymisierten Statistikdaten sieht die KI</summary>
      <pre>{JSON.stringify(payload, null, 2)}</pre>
      <p className="muted small">Es werden nur Durchschnittswerte und Kategorien übertragen: keine Name, keine E-Mail, keine Account-ID, kein Geburtsdatum und keine freien Notizen.</p>
    </details>

    <div className="ah-actions">
      <button type="button" className="btn primary" disabled={!!busy || !Object.keys(payload).length} onClick={analyze}>
        {busy === 'analyze' ? 'Analysiert…' : 'Anonymisierte Analyse starten'}
      </button>
      {applied.length > 0 && <a className="sh-link" href="#/health-hub/account?sub=app">Zu den Aufgaben &amp; Einstellungen</a>}
    </div>
    {error && <div className="ah-error" role="alert">{error}</div>}
    {msg && <div className="ah-note" role="status">{msg}</div>}

    {report && <div className="ah-report">
      <div className="ah-report-head">
        <b>{report.title}</b>
        <span className="muted small">{new Date(report.createdAt).toLocaleString(undefined, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      {analysis.summary && <p className="ah-summary">{analysis.summary}</p>}
      {(analysis.findings || []).map((f, i) => <div key={i} className="ah-finding">
        <div className="ah-area">{f.area || 'Befund'}</div>
        {f.observation && <p>{f.observation}</p>}
        {f.possibleCauses?.length > 0 && <div className="ah-line"><span>Mögliche Ursachen</span><span>{f.possibleCauses.join(' · ')}</span></div>}
        {f.riskFactors?.length > 0 && <div className="ah-line"><span>Risikofaktoren</span><span>{f.riskFactors.join(' · ')}</span></div>}
        {f.recommendation && <div className="ah-line"><span>Empfehlung</span><span>{f.recommendation}</span></div>}
      </div>)}
      {analysis.prevention?.length > 0 && <ul className="ah-list">{analysis.prevention.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      <button type="button" className="btn primary ah-plan-btn" disabled={!!busy} onClick={applyPlan}>
        {busy === 'plan' ? 'Übernimmt…' : '✨ Aus dieser KI-Analyse vollständigen Trainings-, Erholungs- & Ernährungsplan erstellen'}
      </button>
      {applied.length > 0 && <ul className="ah-applied">{applied.map((a, i) => <li key={i}>{a}</li>)}</ul>}
      {analysis.disclaimer && <p className="ah-disclaimer">⚕️ {analysis.disclaimer}</p>}
    </div>}
  </div>
}
