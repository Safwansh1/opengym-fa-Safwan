/* The Health and Nutrition sections of Stats. Both read Health Hub's own API (the same numbers
 * as its screens), filter by week/month/year and draw plain SVG trends, so no chart library is
 * needed. A missing Health Hub deployment shows a quiet note instead of an error.
 *
 * The two tabs are part of the Health Hub feature, which is German-only (see
 * modules/health_hub/ui/HealthHub.jsx), hence the German labels here while the rest of Stats
 * stays translated. */
import { useEffect, useMemo, useState } from 'react'
import { Segmented } from './ui.jsx'
import { healthHubGet } from './StayFitBuffer.jsx'
import AiHealthAnalysis from './AiHealthAnalysis.jsx'
import { todayISO, fmtNum } from '../lib/format.js'
import './StatsHealth.css'

const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const fmt = (v, digits = 0) => (num(v) == null ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const avg = list => {
  const v = list.map(num).filter(x => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
const weekdayOf = day => WEEKDAYS[new Date(day + 'T12:00:00Z').getUTCDay()] || ''
const dayShort = day => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`
const hourMin = min => (num(min) == null ? '-' : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')}`)

const PERIODS = [{ value: 1, label: 'Heute' }, { value: 7, label: '1 Woche' }, { value: 30, label: '1 Monat' }, { value: 365, label: '1 Jahr' }]
// The nutrition report windows and the single values they show (kcal, Eiweiß, Kohlenhydrate,
// Fett, Ballaststoffe).
const WINDOWS = [1, 7, 30, 365]
const METRICS = [['intake', 'Kalorien'], ['protein_g', 'Eiweiß'], ['carbs_g', 'Kohlenhydrate'], ['fat_g', 'Fett'], ['fiber_g', 'Ballaststoffe']]

function PeriodBar({ days, onChange }) {
  return <div className="sh-period">
    <Segmented value={days} onChange={onChange} options={PERIODS} />
  </div>
}

function Kpi({ label, value, sub }) {
  return <div className="tile"><div className="l">{label}</div><div className="v">{value}</div>{sub && <div className="small muted">{sub}</div>}</div>
}

function Card({ title, sub, right, children }) {
  return <div className="card sh-card">
    <div className="sh-card-head">
      <div><h2>{title}</h2>{sub && <div className="muted small">{sub}</div>}</div>
      {right}
    </div>
    {children}
  </div>
}

/* A line trend with an optional normal band behind it. */
function Trend({ points, color = 'var(--red)', unit = '', height = 84, band = null, digits = 0 }) {
  const clean = points.map((p, i) => ({ i, value: num(p.value), day: p.day }))
  const valid = clean.filter(p => p.value != null)
  if (valid.length < 2) return <div className="muted small sh-empty">Noch zu wenig Daten in diesem Zeitraum.</div>
  const n = clean.length
  const values = valid.map(p => p.value)
  const lo = Math.min(...values, band ? band.min : Infinity)
  const hi = Math.max(...values, band ? band.max : -Infinity)
  const span = hi - lo || 1
  const W = 300, H = height
  const x = i => (n <= 1 ? 0 : (i / (n - 1)) * W)
  const y = v => H - 6 - ((v - lo) / span) * (H - 12)
  const d = valid.map((p, k) => `${k ? 'L' : 'M'} ${x(p.i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ')
  return <div className="sh-trend">
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Verlauf, ${valid.length} Werte`}>
      {band && <rect x="0" y={y(band.max)} width={W} height={Math.max(1, y(band.min) - y(band.max))} className="sh-band" />}
      <path d={`${d} L ${x(valid.at(-1).i)} ${H} L ${x(valid[0].i)} ${H} Z`} fill={color} opacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {valid.map(p => <circle key={p.i} cx={x(p.i)} cy={y(p.value)} r="2" fill={color} />)}
    </svg>
    <div className="sh-scale"><span>{fmt(valid[0].value, digits)}{unit}</span><span>{valid.at(-1).day ? dayShort(valid.at(-1).day) : ''}</span><span>{fmt(valid.at(-1).value, digits)}{unit}</span></div>
  </div>
}

/* Capsule bars, optionally stacked, with a target line and a hover/tap readout. */
function Bars({ points, max, target = null, height = 110, unit = 'kcal', digits = 0 }) {
  const [hover, setHover] = useState(null)
  const values = points.map(p => p.parts.reduce((a, x) => a + Math.max(0, Number(x.value) || 0), 0))
  const top = max || Math.max(1, ...values)
  const pct = v => Math.max(0, Math.min(100, (v / top) * 100))
  const cur = hover != null ? points[hover] : null
  return <div className="sh-bars">
    <div className="sh-bars-plot" style={{ height }}>
      {target > 0 && <i className="sh-target" style={{ bottom: pct(target) + '%' }}><em>{fmt(target, digits)}</em></i>}
      {points.map((p, i) => <button key={p.label + i} type="button" className={'sh-col' + (hover === i ? ' on' : '')}
        onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
        onClick={() => setHover(h => (h === i ? null : i))} aria-label={`${p.label}: ${fmt(values[i], digits)} ${unit}`}>
        <span className="sh-stack">
          {p.parts.map((part, k) => <i key={k} style={{ height: pct(part.value) + '%', background: part.color }} />)}
        </span>
        <span className="sh-col-label">{p.label}</span>
      </button>)}
    </div>
    <div className="sh-readout" role="status">
      {cur ? <><b>{cur.tip || cur.label}</b> · {fmt(values[hover], digits)} {unit}</> : <span className="muted">Tippe oder fahre über einen Balken.</span>}
    </div>
  </div>
}

/* ----------------------------------------------------------------- Health */

const zoneOf = (hr, age) => {
  const max = 220 - (num(age) || 30)
  const p = (hr / max) * 100
  if (hr == null) return '-'
  if (p < 50) return 'Zone 1 · locker'
  if (p < 60) return 'Zone 2 · Fettverbrennung'
  if (p < 70) return 'Zone 3 · Ausdauer'
  if (p < 85) return 'Zone 4 · Schwelle'
  return 'Zone 5 · Maximum'
}

export function HealthStatsSection({ birthYear = null }) {
  const [days, setDays] = useState(30)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const to = todayISO()
  const from = addDays(to, -(days - 1))

  useEffect(() => {
    let alive = true
    setData(null); setError('')
    healthHubGet(`stats-health?from=${from}&to=${to}`)
      .then(d => { if (alive) setData(d) })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [from, to])

  const daily = data?.daily || []
  const hrv = data?.hrv || []
  const breathing = data?.breathing || []
  const tasks = data?.tasks || {}
  const age = birthYear ? new Date().getFullYear() - Number(birthYear) : null
  const byDay = useMemo(() => new Map(daily.map(r => [r.day, r])), [daily])
  const daysList = useMemo(() => Array.from({ length: days }, (_, i) => addDays(from, i)), [from, days])
  const breathingByDay = useMemo(() => {
    const map = new Map()
    for (const b of breathing) {
      const day = String(b.at || '').slice(0, 10)
      map.set(day, (map.get(day) || 0) + (Number(b.minutes) || 0))
    }
    return map
  }, [breathing])
  const rows = daysList.map(day => byDay.get(day) || { day })
  const sleepAvg = avg(rows.map(r => r.sleep_min))
  const deepAvg = avg(rows.map(r => r.sleep_deep))
  const remAvg = avg(rows.map(r => r.sleep_rem))
  const awakeAvg = avg(rows.map(r => r.sleep_awake))
  const sleepGoal = num(data?.sleepGoalMin) || 480
  const sleepDebt = Math.max(0, sleepGoal * rows.length - rows.reduce((a, r) => a + (num(r.sleep_min) || 0), 0))
  const deepShare = sleepAvg ? Math.round((((deepAvg || 0) + (remAvg || 0)) / sleepAvg) * 100) : null
  const rhrFirst = avg(rows.slice(0, Math.max(1, Math.floor(rows.length / 2))).map(r => r.resting_hr))
  const rhrLast = avg(rows.slice(-Math.max(1, Math.floor(rows.length / 2))).map(r => r.resting_hr))
  const hrvAvg = avg(hrv.map(p => p.value))
  const hrvDelta = hrv.length >= 4 ? avg(hrv.slice(-Math.floor(hrv.length / 2)).map(p => p.value)) - avg(hrv.slice(0, Math.floor(hrv.length / 2)).map(p => p.value)) : null
  const bpSys = avg(rows.map(r => r.bp_sys))
  const bpDia = avg(rows.map(r => r.bp_dia))
  const bpText = bpSys == null ? 'Noch keine Blutdruckwerte im Zeitraum.'
    : bpSys < 120 && bpDia < 80 ? `Ø ${Math.round(bpSys)}/${Math.round(bpDia)} mmHg liegt im Normalbereich (< 120/80).`
    : bpSys < 130 && bpDia < 85 ? `Ø ${Math.round(bpSys)}/${Math.round(bpDia)} mmHg ist leicht erhöht (120–129 systolisch). Beobachten, öfter messen.`
    : `Ø ${Math.round(bpSys)}/${Math.round(bpDia)} mmHg ist erhöht (≥ 130/85). Salt, Schlaf und Stress lohnen einen Blick, und bei anhaltend hohen Werten bitte ärztlich abklären.`
  const spo2Min = Math.min(...rows.map(r => num(r.spo2_avg)).filter(v => v != null), 99)
  const temps = rows.map(r => num(r.skin_temp_c)).filter(v => v != null)
  const tempBase = avg(temps)
  const lastTemp = temps.length ? temps[temps.length - 1] : null
  const tempDelta = lastTemp != null && tempBase != null ? Math.round((lastTemp - tempBase) * 10) / 10 : null
  const breathMin = breathing.reduce((a, b) => a + (Number(b.minutes) || 0), 0)
  const stressAvg = avg(rows.map(r => r.stress_avg))
  const illness = data?.illness || []

  return <>
    <h2 className="stats-sect-h">Health</h2>
    <PeriodBar days={days} onChange={setDays} />
    <AiHealthAnalysis />
    {error && <div className="card"><div className="muted small">Health Hub ist nicht erreichbar. {error}</div></div>}
    {!data && !error && <div className="card"><div className="muted small">Health-Daten laden…</div></div>}
    {data && <>
      <div className="kpis">
        <Kpi label="Ø Schlaf" value={hourMin(avg(rows.map(r => r.sleep_min)))} />
        <Kpi label="Ø Ruhepuls" value={`${fmt(avg(rows.map(r => r.resting_hr)))} bpm`} />
        <Kpi label="Blutdruck Ø" value={(() => {
          const sys = avg(rows.map(r => r.bp_sys)), dia = avg(rows.map(r => r.bp_dia))
          return sys == null ? '-' : `${Math.round(sys)}/${Math.round(dia ?? 0)}`
        })()} />
        <Kpi label="Erledigte Aufgaben" value={tasks.pct == null ? '-' : `${tasks.pct} %`} sub={`${tasks.done || 0} von ${tasks.planned || 0}`} />
      </div>

      <Card title="❤️ Herz & HFV" sub={`Ruhepuls und Tagespuls · Ø ${fmt(avg(rows.map(r => r.hr_avg)))} bpm${age ? ` · ${zoneOf(avg(rows.map(r => r.hr_avg)), age)}` : ''}`}>
        <Trend points={rows.map(r => ({ day: r.day, value: r.resting_hr }))} color="var(--red)" unit=" bpm" />
        <Trend points={rows.map(r => ({ day: r.day, value: r.hr_avg }))} color="var(--pink, #FB7185)" unit=" bpm" />
        <div className="sh-sub">HFV-Trend (ms)</div>
        {hrv.length >= 2 ? <Trend points={hrv.map(p => ({ day: p.day, value: p.value }))} color="var(--purple)" unit=" ms" digits={1} />
          : <div className="muted small sh-empty">Noch keine HFV-Messwerte importiert.</div>}
        <p className="sh-report-text">
          <b>Bericht:</b> Ruhepuls {rhrFirst == null || rhrLast == null ? '-' : `${Math.round(rhrFirst)} → ${Math.round(rhrLast)} bpm`}
          {' '}({rhrFirst != null && rhrLast != null && rhrLast > rhrFirst + 3 ? 'steigend' : rhrFirst != null && rhrLast != null && rhrLast < rhrFirst - 3 ? 'fallend, gute Erholung' : 'stabil'}).
          {' '}HFV Ø {hrvAvg == null ? '-' : fmt(hrvAvg, 1) + ' ms'}{hrvDelta == null ? '' : ` (${hrvDelta >= 0 ? '+' : ''}${fmt(hrvDelta, 1)} ms zur ersten Hälfte)`}.
          {' '}{rhrLast != null && rhrFirst != null && rhrLast > rhrFirst + 3 && hrvDelta != null && hrvDelta < 0
            ? 'Erhöhter Ruhepuls bei sinkender HFV ist ein Übertrainings-Signal: plane eine leichtere Woche und mehr Schlaf.'
            : 'Herz-Kreislauf-Regeneration wirkt unauffällig. Nach harten Einheiten hilft lockere Bewegung.'}
        </p>
      </Card>

      <Card title="🌙 Schlaf" sub={`Ø ${hourMin(avg(rows.map(r => r.sleep_min)))} · Tiefschlaf ${hourMin(avg(rows.map(r => r.sleep_deep)))} · REM ${hourMin(avg(rows.map(r => r.sleep_rem)))}`}>
        <Bars unit="min" height={110}
          points={rows.map(r => ({
            label: weekdayOf(r.day), tip: `${dayShort(r.day)} · ${hourMin(r.sleep_min)}`,
            parts: [
              { value: num(r.sleep_deep) || 0, color: '#6366F1' },
              { value: num(r.sleep_rem) || 0, color: '#A78BFA' },
              { value: Math.max(0, (num(r.sleep_min) || 0) - (num(r.sleep_deep) || 0) - (num(r.sleep_rem) || 0)), color: '#38BDF8' }
            ]
          }))} />
        <div className="sh-legend"><span><i style={{ background: '#6366F1' }} />Tiefschlaf</span><span><i style={{ background: '#A78BFA' }} />REM</span><span><i style={{ background: '#38BDF8' }} />Leicht</span></div>
        <p className="sh-report-text">
          <b>Bericht:</b> {deepShare == null ? 'Noch zu wenig Schlafdaten.'
            : `Tiefschlaf und REM machen zusammen ${deepShare} % deiner Nacht aus (gesund sind etwa 40–50 %).`}
          {' '}Ø Aufwachen {awakeAvg == null ? '-' : Math.round(awakeAvg) + ' Min pro Nacht'}.
          {' '}Schlafschuld gegenüber deinem Ziel von {hourMin(sleepGoal)}: <b>{hourMin(sleepDebt)}</b>.
          {' '}Schritte: feste Schlafenszeit, 60 Min vorher keine großen Bildschirme, 4-7-8 vor dem Einschlafen, und das Schlafziel im KI-Plan anpassen, wenn du dauerhaft mehr brauchst.
        </p>
      </Card>

      <Card title="🩺 Blutdruck" sub="Systolisch / Diastolisch in mmHg · grüner Bereich ist normal">
        <Trend points={rows.map(r => ({ day: r.day, value: r.bp_sys }))} color="var(--red)" unit=" mmHg" band={{ min: 90, max: 120 }} />
        <Trend points={rows.map(r => ({ day: r.day, value: r.bp_dia }))} color="var(--blue)" unit=" mmHg" band={{ min: 60, max: 80 }} />
        <p className="sh-report-text"><b>Bericht:</b> {bpText} Der grüne Bereich markiert 90–120 systolisch und 60–80 diastolisch.</p>
      </Card>

      <Card title="🩸 SpO₂ & 🌡️ Hauttemperatur" sub="Sauerstoffsättigung und Abweichung der Hauttemperatur">
        <Trend points={rows.map(r => ({ day: r.day, value: r.spo2_avg }))} color="var(--cyan, #22D3EE)" unit=" %" band={{ min: 95, max: 100 }} digits={1} />
        {(() => {
          const base = avg(rows.map(r => r.skin_temp_c))
          return <Trend points={rows.map(r => ({ day: r.day, value: num(r.skin_temp_c) == null ? null : Math.round((num(r.skin_temp_c) - base) * 10) / 10 }))}
            color="var(--orange)" unit=" °C" digits={1} />
        })()}
        <p className="sh-report-text">
          <b>Bericht:</b> Niedrigste SpO₂ {spo2Min === 99 && !rows.some(r => num(r.spo2_avg) != null) ? '-' : fmt(spo2Min, 1) + ' %'}.
          {' '}Hauttemperatur {tempDelta == null ? 'ohne Vergleichsbasis' : `${tempDelta >= 0 ? '+' : ''}${fmt(tempDelta, 1)} °C zum Zeitraum-Mittel`}.
          {' '}{spo2Min < 94 || (tempDelta != null && tempDelta >= 0.5)
            ? 'Das kann ein frühes Infektzeichen sein: heute schonen, viel trinken, Schlaf priorisieren, und bei anhaltendem Fieber ärztlich abklären.'
            : 'Keine auffälligen Frühwarnzeichen. Werte im Blick behalten, wenn du dich krank fühlst.'}
        </p>
      </Card>

      <Card title="🧘 Stress & 🫧 Atemübungen" sub={`Ø Stress ${fmt(avg(rows.map(r => r.stress_avg)))} · ${Math.round(breathing.reduce((a, b) => a + (Number(b.minutes) || 0), 0))} Atem-Minuten`}>
        <Trend points={rows.map(r => ({ day: r.day, value: r.stress_avg }))} color="var(--teal)" band={{ min: 0, max: 30 }} />
        <Bars unit="min" height={80} points={rows.map(r => ({
          label: weekdayOf(r.day), tip: `${dayShort(r.day)} · ${fmt(breathingByDay.get(r.day) || 0, 1)} min`,
          parts: [{ value: breathingByDay.get(r.day) || 0, color: '#2DD4BF' }]
        }))} />
        <p className="sh-report-text">
          <b>Bericht:</b> Ø Stress-Score {fmt(stressAvg)} · {Math.round(breathMin)} Atem-Minuten im Zeitraum.
          {' '}{(stressAvg || 0) >= 50
            ? 'Hoher Stress: zwei kurze Atemübungen täglich (4-7-8 oder Box), dazu ein Spaziergang nach dem Training.'
            : breathMin / Math.max(1, rows.length) < 2
              ? 'Stress wirkt moderat, aber du atmest selten: schon 2–3 Minuten täglich beruhigen das Nervensystem messbar.'
              : 'Stress und Atempraxis sind im guten Bereich. Atemübungen weiter als Puffer nach harten Tagen nutzen.'}
        </p>
      </Card>

      <Card title="✅ Aufgaben & Medikamente" sub={`${tasks.done || 0} von ${tasks.planned || 0} geplanten Slots · Wasser ${fmt(tasks.waterMl)} ml`}>
        <div className="sh-progress"><span style={{ width: (tasks.pct || 0) + '%' }} /></div>
        <div className="sh-legend"><span>Erfüllung {tasks.pct == null ? '-' : tasks.pct + ' %'}</span><span>{tasks.tasks || 0} Aufgaben eingerichtet</span></div>
        <Bars unit="ml" height={80} points={rows.map(r => ({
          label: weekdayOf(r.day), tip: `${dayShort(r.day)} · ${fmt(r.water_ml)} ml`,
          parts: [{ value: num(r.water_ml) || 0, color: '#38BDF8' }]
        }))} />
      </Card>

      <Card title="🤒 Krankentagebuch & Symptom-Verlauf" sub={`${illness.length} krank gemeldete ${illness.length === 1 ? 'Tag' : 'Tage'} im Zeitraum`}>
        {illness.length === 0 && <div className="muted small sh-empty">Keine Krankentage im Zeitraum. Gut so.</div>}
        {illness.map(d => <div key={d.id} className="sh-illness">
          <div className="sh-illness-head"><b>{dayShort(d.day)}.{d.day.slice(0, 4)}</b>
            <span className="muted small">{Array.isArray(d.symptoms) && d.symptoms.length ? d.symptoms.join(' · ') : 'ohne Symptome'}</span></div>
          {(d.cause || d.meds || d.notes) && <div className="sh-illness-meta">
            {d.cause && <span>Auslöser: {d.cause}</span>}
            {d.meds && <span>Medikamente: {d.meds}</span>}
            {d.notes && <span>{d.notes}</span>}
          </div>}
        </div>)}
        {illness.length > 0 && <p className="sh-report-text"><b>Bericht:</b> {illness.length >= 4
          ? 'Mehrere Krankentage im Zeitraum: zusammen mit Schlaf und Trainingslast lohnt eine ruhigere Woche und ggf. ein Arztbesuch.'
          : 'Einzelne Krankentage sind normal. Achte auf Schlaf, Flüssigkeit und die Rückkehr ins Training erst nach der Erholung.'}</p>}
      </Card>

    </>}
  </>
}

/* -------------------------------------------------------------- Nutrition */

const monthKey = day => day.slice(0, 7)

export function NutritionStatsSection() {
  const [days, setDays] = useState(30)
  const [summary, setSummary] = useState(null)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const to = todayISO()
  const from = addDays(to, -(days - 1))

  useEffect(() => {
    let alive = true
    setSummary(null); setError('')
    healthHubGet(`nutrition/summary?day=${to}&from=${from}`)
      .then(d => { if (alive) setSummary(d) })
      .catch(e => { if (alive) setError(e.message) })
    healthHubGet('nutrition/onboarding')
      .then(d => { if (alive) setReport(d.saved?.report || null) })
      .catch(() => { if (alive) setReport(null) })
    return () => { alive = false }
  }, [from, to])

  const series = summary?.series || []
  const target = summary?.target || {}
  const buckets = useMemo(() => {
    if (!series.length) return []
    if (days <= 31) return series.map(r => ({ label: days <= 7 ? weekdayOf(r.day) : r.day.slice(8), rows: [r] }))
    const map = new Map()
    for (const r of series) {
      const k = monthKey(r.day)
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(r)
    }
    return [...map].map(([k, rows]) => ({ label: MONTHS[Number(k.slice(5, 7)) - 1] || k, rows }))
  }, [series, days])
  const bucketAvg = (b, key) => avg(b.rows.map(r => r[key])) || 0

  const avgIntake = avg(series.map(r => r.intake))
  const avgBurn = avg(series.map(r => (Number(r.rest) || 0) + (Number(r.activity) || 0) + (Number(r.training) || 0)))
  const avgDeficit = avg(series.map(r => r.deficit))
  const proteinHit = (() => {
    const goal = num(target.protein_g)
    const logged = series.filter(r => (Number(r.intake) || 0) > 0)
    if (!(goal > 0) || !logged.length) return null
    return Math.round((logged.filter(r => (Number(r.protein_g) || 0) >= goal).length / logged.length) * 100)
  })()
  const avgMacro = key => avg(series.map(r => r[key]))
  const targetDeficit = summary ? Math.max(0, Math.round((summary.consumption || 0) - (summary.target?.kcal || 0))) : 0

  return <>
    <h2 className="stats-sect-h">Ernährung</h2>
    <PeriodBar days={days} onChange={setDays} />
    {error && <div className="card"><div className="muted small">Health Hub ist nicht erreichbar. {error}</div></div>}
    {!summary && !error && <div className="card"><div className="muted small">Ernährungsdaten laden…</div></div>}
    {summary && <>
      <div className="kpis">
        <Kpi label="Ø Kaloriendefizit" value={`${fmt(avgDeficit)}`} sub="kcal pro Tag" />
        <Kpi label="Ø Aufnahme / Tag" value={`${fmt(avgIntake)}`} sub="kcal" />
        <Kpi label="Ø Verbrauch / Tag" value={`${fmt(avgBurn)}`} sub="kcal" />
        <Kpi label="Protein-Ziel" value={proteinHit == null ? '-' : `${proteinHit} %`} sub={`Ziel ${fmt(target.protein_g)} g`} />
      </div>

      <Card title="📉 Tägliches Kaloriendefizit (Ø)" sub={`Grüne Balken · Referenz ${fmt(targetDeficit)} kcal`}>
        <Bars points={buckets.map(b => ({
          label: b.label, tip: `${b.label} · Ø ${fmt(bucketAvg(b, 'deficit'))} kcal`,
          parts: [{ value: Math.max(0, bucketAvg(b, 'deficit')), color: '#34D399' }]
        }))} target={targetDeficit} max={3200} />
      </Card>

      <Card title="🥗 Tägliche Kalorienaufnahme (Ø)" sub={`Türkise Balken · Ziel-Linie ${fmt(target.kcal)} kcal`}>
        <Bars points={buckets.map(b => ({
          label: b.label, tip: `${b.label} · Ø ${fmt(bucketAvg(b, 'intake'))} kcal`,
          parts: [{ value: bucketAvg(b, 'intake'), color: '#2DD4BF' }]
        }))} target={num(target.kcal) || 0} max={2800} />
      </Card>

      <Card title="🔥 Verbrannte Kalorien (Ø)" sub="Unten Ruhezustand, oben Aktivität inkl. openGym-Trainings">
        <Bars points={buckets.map(b => ({
          label: b.label, tip: `${b.label} · Ø ${fmt(bucketAvg(b, 'rest') + bucketAvg(b, 'activity') + bucketAvg(b, 'training'))} kcal`,
          parts: [
            { value: bucketAvg(b, 'rest'), color: '#F59E0B' },
            { value: bucketAvg(b, 'activity') + bucketAvg(b, 'training'), color: '#F97316' }
          ]
        }))} max={3600} />
        <div className="sh-legend"><span><i style={{ background: '#F59E0B' }} />Ruhezustand</span><span><i style={{ background: '#F97316' }} />Aktivität</span></div>
      </Card>

      <Card title="🥩 Makro-Verteilung & KI-Prognose" sub={`Ø pro Tag · ${series.filter(r => (r.intake || 0) > 0).length} protokollierte Tage`}>
        <div className="sh-macros">
          {[['Eiweiß', avgMacro('protein_g'), '#60A5FA'], ['Kohlenhydrate', avgMacro('carbs_g'), '#34D399'], ['Fett', avgMacro('fat_g'), '#FBBF24'], ['Ballaststoffe', avgMacro('fiber_g'), '#A78BFA']].map(([label, value, color]) =>
            <div key={label} className="sh-macro">
              <div className="sh-macro-head"><span><i style={{ background: color }} />{label}</span><b>{fmt(value, 1)} g</b></div>
              <div className="sh-macro-track"><span style={{ width: Math.min(100, ((value || 0) / 250) * 100) + '%', background: color }} /></div>
            </div>)}
        </div>
        {report
          ? <div className="sh-report">
            <b>{report.goalLabel} · {report.periodWeeks} Wochen</b>
            <div>Erwartet: {report.expected?.direction > 0 ? '+' : report.expected?.direction < 0 ? '−' : '±'}{fmt(report.expected?.minKg, 1)} bis {fmt(report.expected?.maxKg, 1)} kg
              · Ziel {fmt(report.targetKcal)} kcal · {fmt(report.proteinG)} g Protein</div>
            <a className="sh-link" href="#/health-hub/onboarding">KI-Plan anpassen</a>
          </div>
          : <div className="sh-report">
            <div className="muted small">Noch kein KI-Prognose-Bericht. Der 5-Schritte-Assistent schätzt deine Entwicklung und speichert sie hier.</div>
            <a className="sh-link" href="#/health-hub/onboarding">✨ KI-Plan &amp; Onboarding starten</a>
          </div>}
      </Card>

      <Card title="🥗 Ernährung & Berichte" sub="Gesamt und Durchschnitt pro Fenster (Heute, 1 Woche, 1 Monat, 1 Jahr)">
        <div className="sh-compare">
          <div className="sh-compare-row sh-compare-head">
            <span>Fenster</span>
            <span>Heute</span><span>1 Woche</span><span>1 Monat</span><span>1 Jahr</span>
          </div>
          {WINDOWS.map(w => <div key={w} className="sh-compare-row">
            <span>{w === 1 ? 'Heute' : w === 7 ? '1 Woche' : w === 30 ? '1 Monat' : '1 Jahr'}</span>
            {METRICS.map(([key]) => {
              const rows = series.slice(-w)
              const vals = rows.map(r => Number(r[key]) || 0)
              const sum = vals.reduce((a, b) => a + b, 0)
              const avg = rows.length ? sum / rows.length : 0
              return <span key={key}>{fmt(sum)} ({fmt(avg, 1)})</span>
            })}
          </div>)}
        </div>
        <div className="sh-kpis" style={{ marginTop: 8 }}>
          {METRICS.map(([key, label]) => {
            const rows = series.slice(-(days || 1))
            const vals = rows.map(r => Number(r[key]) || 0)
            const sum = vals.reduce((a, b) => a + b, 0)
            return <Kpi key={key} label={`${label} gesamt`} value={fmt(sum)} sub={`Durchschnitt ${fmt(rows.length ? sum / rows.length : 0, 1)}`} />
          })}
        </div>
      </Card>
    </>}
  </>
}
