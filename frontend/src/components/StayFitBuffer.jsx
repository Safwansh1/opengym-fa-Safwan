/* The live food buffer on Start. It reads Health Hub's Stay Fit day (the same numbers the
 * Health Hub shows) and offers a one-tap "buffer meal". The labels are German on purpose:
 * this is the Health Hub feature, and that whole module is German-only (see
 * modules/health_hub/ui/HealthHub.jsx), so it reads the same in both places.
 *
 * The buffer is the day's plan: calorie target + training already done - food eaten. Training
 * comes from the core document on the server (strength sessions) plus Huawei's activity, so
 * Start never computes it a second way. */
import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button, NumberField, Segmented, TextField } from './ui.jsx'
import { todayISO } from '../lib/format.js'
import { stayFitRecipeSheet } from './StayFitRecipes.jsx'
import './StayFitBuffer.css'

const apiBase = () => '/health-hub/api/'
const fmt = v => Number(v || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })

async function getJson(path) {
  const res = await fetch(apiBase() + path, { credentials: 'include', headers: { accept: 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
  return body
}
async function sendJson(path, method, body) {
  const res = await fetch(apiBase() + path, {
    method, credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

export const fetchBuffer = (day = todayISO()) => getJson(`nutrition/buffer?day=${day}`)

/* A small shared subscription so the card and the sheet stay in step: saving a meal bumps
 * `version`, every mounted buffer reloads. */
let version = 0
const listeners = new Set()
const bump = () => { version += 1; for (const fn of listeners) fn(version) }

export function useStayFitBuffer(day = todayISO()) {
  const [buffer, setBuffer] = useState(null)
  const [v, setV] = useState(version)
  useEffect(() => {
    const fn = setV
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [])
  useEffect(() => {
    let alive = true
    fetchBuffer(day).then(b => { if (alive) setBuffer(b) }).catch(() => { if (alive) setBuffer(null) })
    return () => { alive = false }
  }, [day, v])
  const reload = useCallback(() => bump(), [])
  return { buffer, reload }
}

const SLOTS = [
  { value: 'breakfast', label: 'Frühstück' }, { value: 'lunch', label: 'Mittag' },
  { value: 'dinner', label: 'Abend' }, { value: 'snack', label: 'Snack' }
]

function MealSheet({ close, day = todayISO(), defaultKcal = 0, defaultSlot = 'snack', onSaved }) {
  const [name, setName] = useState('')
  const [slot, setSlot] = useState(defaultSlot)
  const [kcal, setKcal] = useState(defaultKcal > 0 ? Math.round(defaultKcal) : null)
  const [protein, setProtein] = useState(null)
  const [carbs, setCarbs] = useState(null)
  const [fat, setFat] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setError('')
    if (!(kcal > 0)) { setError('Bitte Kalorien eintragen.'); return }
    setBusy(true)
    try {
      await sendJson('nutrition/meals', 'POST', {
        day, slot, name: name.trim() || SLOTS.find(s => s.value === slot)?.label || 'Mahlzeit',
        kcal, protein_g: protein || 0, carbs_g: carbs || 0, fat_g: fat || 0, source: 'manual'
      })
      bump()
      onSaved?.()
      close()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return <>
    <h3>Mahlzeit eintragen</h3>
    <div className="muted small">Was du jetzt isst, zählt gegen deinen Tagespuffer.</div>
    <div style={{ margin: '12px 0 10px' }}>
      <Segmented options={SLOTS} value={slot} onChange={setSlot} ariaLabelledby={undefined} />
    </div>
    <div className="stayfit-field"><span>Name (optional)</span>
      <TextField value={name} onChange={e => setName(e.target.value)} placeholder="z. B. Shake nach dem Training" maxLength={160} />
    </div>
    <div className="stayfit-field"><span>Kalorien (kcal)</span>
      <NumberField value={kcal} onChange={setKcal} nullable />
    </div>
    <div className="stayfit-macros">
      <label><span>Protein (g)</span><NumberField value={protein} onChange={setProtein} nullable /></label>
      <label><span>Kohlenhydrate (g)</span><NumberField value={carbs} onChange={setCarbs} nullable /></label>
      <label><span>Fett (g)</span><NumberField value={fat} onChange={setFat} nullable /></label>
    </div>
    {error && <div className="muted small" style={{ color: 'var(--red)', marginBottom: 8 }} role="alert">{error}</div>}
    <Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Speichert…' : 'Eintragen'}</Button>
  </>
}

export const stayFitMealSheet = (opts = {}) => useUI.getState().openSheet(close => <MealSheet close={close} {...opts} />)

export function StayFitBuffer({ day = todayISO(), compact = false, onOnboarding }) {
  const user = useStore(s => s.user)
  const { buffer, reload } = useStayFitBuffer(day)
  if (!buffer || !user) return null
  const free = Math.round(buffer.free)
  const used = buffer.budget > 0 ? Math.min(100, Math.round((buffer.intake / buffer.budget) * 100)) : 0
  const open = () => stayFitMealSheet({
    day, defaultKcal: free > 0 ? free : 0, defaultSlot: 'snack', onSaved: reload
  })
  return <div className="card stayfit-buffer">
    <div className="stayfit-buffer-top">
      <div style={{ minWidth: 0 }}>
        <div className="small muted">Stay Fit · Tagespuffer</div>
        <div className={'stayfit-buffer-line' + (free < 0 ? ' over' : '')}>
          {free >= 0 ? `+${fmt(free)} kcal frei` : `${fmt(-free)} kcal über dem Ziel`}
          {buffer.trainingBonus > 0 && <span className="stayfit-buffer-bonus"> (inkl. +{fmt(buffer.trainingBonus)} kcal Trainings-Bonus)</span>}
        </div>
        <div className="small dim">
          Ziel {fmt(buffer.basisTarget)}{buffer.trainingBonus > 0 ? ` + Training ${fmt(buffer.trainingBonus)}` : ''} − gegessen {fmt(buffer.intake)}
        </div>
      </div>
      <div className="stayfit-buffer-pct" aria-hidden="true">{used}%</div>
    </div>
    <div className="stayfit-buffer-track" role="img" aria-label={`${used} % des Tagespuffers genutzt`}>
      <span className={free < 0 ? 'over' : ''} style={{ width: used + '%' }} />
    </div>
    {compact ? null : <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
      <Button size="sm" variant="primary" icon="plus" onClick={open}>Puffer-Mahlzeit eintragen</Button>
      <Button size="sm" variant="tinted" icon="calculator" onClick={() => stayFitRecipeSheet({ day, onSaved: reload })}>Rezepte</Button>
      {onOnboarding && <Button size="sm" variant="ghost" icon="sparkles" onClick={onOnboarding}>KI-Plan</Button>}
      {buffer.proofMissing && <span className="tag" style={{ color: 'var(--orange)' }}>Foto-Nachweis fehlt</span>}
    </div>}
    {free < 0 && <div className="small" style={{ color: 'var(--orange)', marginTop: 8 }}>
      Leicht drüber. Ein Spaziergang oder eine leichtere Mahlzeit am Abend gleicht das wieder aus, kein Grund zu streng zu sein.
    </div>}
  </div>
}
