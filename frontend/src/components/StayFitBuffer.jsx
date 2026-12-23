/* Stay Fit · Kaloriendefizit & Ernährungsprotokoll: the full Huawei-style card shown on Start
 * and in the Health Hub, plus the two modals it opens (the ingredient calculator and the AI
 * photo scanner).
 *
 * The numbers come from Health Hub's own day model (/nutrition/summary), the same source the
 * Stay Fit page reads, so Start and Health Hub can never disagree: total burn (rest + activity
 * + the training already done), intake, the macros and the deficit.
 *
 * German labels on purpose: this is the Health Hub feature, and that module is German-only
 * (modules/health_hub/ui/HealthHub.jsx), so it reads the same in both places.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import { todayISO } from '../lib/format.js'
import { stayFitRecipeSheet } from './StayFitRecipes.jsx'
import { readHealthCache } from '../lib/health-cache.js'
import './StayFitBuffer.css'

const apiBase = () => '/health-hub/api/'
export const fmt = (v, digits = 0) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))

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
// Shared with the Stats tabs, which read the same module API.
export const healthHubGet = getJson
export const fetchDay = (day = todayISO()) => getJson(`nutrition/summary?day=${day}`)

/* The offline stand-in: a well-formed day summary with zeroes, so the gauge, pills,
 * macros and meals render complete even with no server answer (the real summary
 * replaces it the moment the fetch lands). Normalizes the Stay Fit page's summary
 * shape (intake as an object) into the buffer's (intake as a number). */
export const emptyBufferSummary = day => ({
  day, meals: [], intake: 0, consumption: 0, rest: 0, activity: 0, training: 0,
  macros: null, settings: {}, deficit: { value: 0, pct: 0, tone: 'ok' },
  target: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }, photoProof: null
})
export const normalizeBufferSummary = (s, day) => {
  if (!s) return emptyBufferSummary(day)
  return {
    ...emptyBufferSummary(day),
    ...s,
    day: s.day || day,
    intake: typeof s.intake === 'number' ? s.intake : Number(s.intake?.kcal) || 0,
    consumption: Number(s.consumption) || 0,
    rest: Number(s.rest) || 0,
    activity: Number(s.activity) || 0,
    training: Number(s.training) || 0,
    meals: Array.isArray(s.meals) ? s.meals : [],
    settings: s.settings || {},
    target: s.target || { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
    deficit: s.deficit || { value: 0, pct: 0, tone: 'ok' }
  }
}

/* A small shared subscription so the card and the sheets stay in step: anything saved bumps
 * `version`, every mounted card reloads. */
let version = 0
const listeners = new Set()
const bump = () => { version += 1; for (const fn of listeners) fn(version) }
export const useStayFitVersion = () => {
  const [v, setV] = useState(version)
  useEffect(() => {
    const fn = setV
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [])
  return v
}

const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const dayLabelLong = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '')

const SLOTS = [
  { id: 'breakfast', label: 'Frühstück', icon: '🍳' },
  { id: 'lunch', label: 'Mittagessen', icon: '🍲' },
  { id: 'dinner', label: 'Abendessen', icon: '🍽️' },
  { id: 'snack', label: 'Zusatz-Mahlzeit', icon: '🍊' }
]
const slotLabel = id => SLOTS.find(s => s.id === id)?.label || 'Mahlzeit'

const unitOptions = food => {
  const base = food?.basis === 'ml' ? 'ml' : 'g'
  const out = [base, base === 'ml' ? 'Liter' : 'kg']
  if (Number(food?.gramsPerPiece) > 0) out.push(food.pieceLabel || 'Stück')
  return [...new Set(out)]
}
const gramsOf = (qty, unit, food) => {
  const n = Math.max(0, Number(qty) || 0)
  const u = String(unit || 'g').toLowerCase()
  if (u === 'kg' || u === 'l' || u === 'liter') return n * 1000
  if (u === 'stück' || u === 'stk' || u === 'piece' || u === String(food?.pieceLabel || '').toLowerCase()) return n * (Number(food?.gramsPerPiece) || 100)
  return n
}
const lineNutrients = (food, qty, unit) => {
  const grams = gramsOf(qty, unit, food)
  const f = grams / 100
  return {
    grams: Math.round(grams * 10) / 10,
    kcal: Math.round((Number(food?.kcal100) || 0) * f),
    protein_g: Math.round((Number(food?.protein100) || 0) * f * 10) / 10,
    carbs_g: Math.round((Number(food?.carbs100) || 0) * f * 10) / 10,
    fat_g: Math.round((Number(food?.fat100) || 0) * f * 10) / 10
  }
}
const sumLines = lines => lines.reduce((s, l) => ({
  kcal: s.kcal + (Number(l.kcal) || 0), protein_g: s.protein_g + (Number(l.protein_g) || 0),
  carbs_g: s.carbs_g + (Number(l.carbs_g) || 0), fat_g: s.fat_g + (Number(l.fat_g) || 0)
}), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 })

/** The one-tap amounts for a food: half a piece, a whole one, 100/250 g, 100 ml, 1 litre. Each
 * chip carries the grams it means, so "½ Tomate" reads as 60 g. */
export function amountPresets(food) {
  const out = []
  if (Number(food?.gramsPerPiece) > 0) {
    const unit = food.pieceLabel || 'Stück'
    out.push({ qty: 0.5, unit, label: `½ ${unit}`, grams: gramsOf(0.5, unit, food) })
    out.push({ qty: 1, unit, label: `1× ${unit}`, grams: gramsOf(1, unit, food) })
  }
  if (food?.basis === 'ml') {
    out.push({ qty: 100, unit: 'ml', label: '100 ml', grams: 100 })
    out.push({ qty: 1, unit: 'Liter', label: '1 Liter', grams: 1000 })
  } else {
    out.push({ qty: 100, unit: 'g', label: '100 g', grams: 100 })
    out.push({ qty: 250, unit: 'g', label: '250 g', grams: 250 })
  }
  return out
}

/* The calorie traffic light. It answers three questions at once: did I eat more
 * than I burned (red), am I below the minimum the body needs (amber), or is this
 * a healthy deficit (green)? `rest` is the resting burn, so the minimum scales with
 * the body instead of being a flat guess. */
export function ampelOf({ consumption = 0, intake = 0, rest = 0 } = {}) {
  const burn = Math.max(0, Number(consumption) || 0)
  const eaten = Math.max(0, Number(intake) || 0)
  const resting = Math.max(0, Number(rest) || 0)
  const minimum = Math.max(1200, Math.round(resting * 0.72))
  const bilanz = Math.round(burn - eaten)
  if (eaten > burn) {
    const surplus = Math.round(eaten - burn)
    return {
      tone: 'surplus', minimum, bilanz, surplus, pct: 0,
      text: `🚨 Zu viel gegessen (+${fmt(surplus)} kcal über Verbrauch) – Du bist im roten Bereich!`
    }
  }
  if (eaten < minimum) {
    const missing = Math.round(minimum - eaten)
    // Amber to yellow: the closer the intake comes to the minimum, the further right.
    const pct = 0.32 + 0.14 * Math.min(1, minimum > 0 ? eaten / minimum : 1)
    return {
      tone: 'under', minimum, bilanz, missing, pct,
      text: `⚠️ Noch unter deinem Grundbereich – Iss noch ca. ${fmt(missing)} kcal, um deinen Mindestbedarf zu erreichen.`
    }
  }
  const span = Math.max(1, burn - minimum)
  const pct = 0.75 + 0.25 * Math.max(0, Math.min(1, bilanz / span))
  return {
    tone: 'optimal', minimum, bilanz, pct,
    text: `✓ Perfekt im Zielbereich – Gesundes Kaloriendefizit (${fmt(bilanz)} kcal) für nachhaltiges Abnehmen.`
  }
}

/* ------------------------------------------------------------------ gauge */

/** Huawei's Stay Fit semicircle: red at -1200 (over eating), orange at -600, lime around 0 to
 * +600, emerald at +1200 (a deep deficit), a green target mark at +900 and a white needle. */
/* The five arc segments, drawn with direct hex colours and no gradient or url(#...) at all:
 * a gradient reference silently failed in this CSS setup and left the arc invisible. The
 * geometry is the one from the design (viewBox 310 x 160, centre 155/136, radius 108). */
const GAUGE_C = { cx: 155, cy: 132, r: 108 }
const GAUGE_SEGMENTS = [
  { from: [47, 132], to: [67.6, 68.5], color: '#EF4444', round: true },
  { from: [71.5, 63.5], to: [118.5, 30.4], color: '#F97316', round: false },
  { from: [124.5, 28.2], to: [185.5, 28.2], color: '#FACC15', round: false },
  { from: [191.5, 30.4], to: [238.5, 63.5], color: '#A3E635', round: false },
  { from: [242.4, 68.5], to: [263, 132], color: '#10B981', round: true }
]
// The scale labels sit just below the arc ends, clear of the centre number
// (the HTML overlay under the SVG): at the ends they stay inside, in the
// middle they clear the big value with room to breathe.
const GAUGE_SCALE = [
  { x: 47, y: 150, label: '−1200', color: '#EF4444' }, { x: 101, y: 80, label: '−600', color: '#F97316' },
  { x: 155, y: 40, label: '0', color: '#FACC15' }, { x: 209, y: 80, label: '600', color: '#A3E635' },
  { x: 263, y: 150, label: '+1200', color: '#10B981' }
]

export function StayFitGauge({ gauge }) {
  const g = gauge || { pct: 0.5, value: 0 }
  const pct = Math.max(0, Math.min(1, Number(g.pct) || 0))
  // Point on the arc: pct 0 is the left end, 1 the right end, over the top.
  const point = (r, p) => {
    const a = Math.PI * (1 - p)
    return [GAUGE_C.cx + r * Math.cos(a), GAUGE_C.cy - r * Math.sin(a)]
  }
  // A short white tick at the outer rim keeps the centre free for the number.
  const needleA = point(88, pct)
  const needleB = point(105, pct)
  const targetA = point(100, 0.875)
  const targetB = point(117, 0.875)
  const value = Number(g.value) || 0
  const tone = ['surplus', 'under', 'optimal'].includes(g.tone) ? g.tone : 'optimal'
  const toneColor = tone === 'surplus' ? '#EF4444' : tone === 'under' ? '#FDE68A' : '#6EE7B7'
  return <div className={'sf-gauge tone-' + tone} role="img" aria-label={`Kalorienbilanz ${fmt(value)} kcal`}>
    <svg viewBox="0 0 310 160" aria-hidden="true">
      <path d="M 47 132 A 108 108 0 0 1 263 132" className="sf-gauge-track" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={14} strokeLinecap="round"
        style={{ fill: 'none', stroke: 'var(--ring-track, rgba(255,255,255,0.14))', strokeWidth: 14, opacity: 1 }} />
      <g className="sf-gauge-arcs">
        {GAUGE_SEGMENTS.map((seg, i) => <path key={i}
          d={`M ${seg.from[0]} ${seg.from[1]} A 108 108 0 0 1 ${seg.to[0]} ${seg.to[1]}`}
          fill="none" stroke={seg.color} strokeWidth={14} strokeLinecap={seg.round ? 'round' : 'butt'} opacity={1}
          style={{ fill: 'none', stroke: seg.color, strokeWidth: 14, opacity: 1 }} />)}
      </g>
      <line x1={targetA[0]} y1={targetA[1]} x2={targetB[0]} y2={targetB[1]} stroke="#34D399" strokeWidth="4" strokeLinecap="round" />
      <line x1={needleA[0]} y1={needleA[1]} x2={needleB[0]} y2={needleB[1]} stroke="#fff" strokeWidth="4" strokeLinecap="round" />
      {GAUGE_SCALE.map(t => <text key={t.label} x={t.x} y={t.y} textAnchor="middle" fontSize="9.5" fontWeight="600"
        fill={t.color} style={{ fill: t.color }}>{t.label}</text>)}
    </svg>
    <div className="sf-gauge-center">
      <span>Kaloriendefizit</span>
      <strong style={{ color: toneColor }}>{fmt(value)}</strong>
      <small>{value < 0 ? 'kcal Überschuss' : 'kcal'}</small>
    </div>
  </div>
}

/* -------------------------------------------------------- ingredient modal */

export function IngredientCalculator({ close, day = todayISO(), slot = 'lunch', onSaved }) {
  const [mealSlot, setMealSlot] = useState(slot)
  const [dish, setDish] = useState('')
  const [query, setQuery] = useState('')
  const [foods, setFoods] = useState([])
  const [cart, setCart] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const timer = useRef(null)

  useEffect(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      getJson(`nutrition/foods?q=${encodeURIComponent(query)}`)
        .then(d => setFoods(d.foods || []))
        .catch(e => setError(e.message))
    }, 160)
    return () => clearTimeout(timer.current)
  }, [query])

  const addFood = food => setCart(list => {
    const unit = unitOptions(food)[0]
    const hit = list.find(l => String(l.food.id) === String(food.id) && l.unit === unit)
    if (hit) return list.map(l => (l === hit ? { ...l, qty: (Number(l.qty) || 0) + (unit === 'g' || unit === 'ml' ? 100 : 1) } : l))
    return [...list, { food, qty: unit === 'g' || unit === 'ml' ? 100 : 1, unit }]
  })
  const setLine = (idx, patch) => setCart(list => list.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  const removeLine = idx => setCart(list => list.filter((_, i) => i !== idx))
  const computed = cart.map(l => ({ ...l, ...lineNutrients(l.food, l.qty, l.unit) }))
  const totals = sumLines(computed)

  const save = async () => {
    setError('')
    if (!cart.length) { setError('Noch keine Zutat im Warenkorb.'); return }
    setBusy(true)
    try {
      await sendJson('nutrition/meals', 'POST', {
        day, slot: mealSlot, source: 'builder',
        name: dish.trim() || (cart.length === 1 ? cart[0].food.name : slotLabel(mealSlot)),
        items: cart.map(l => ({ foodId: l.food.id, qty: Number(l.qty) || 0, unit: l.unit }))
      })
      bump(); onSaved?.(); close?.()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return <div className="sf-sheet" role="dialog" aria-modal="true" aria-label="Zutaten-Rechner">
      <div className="row between">
        <h3>Zutaten-Rechner</h3>
        <button type="button" className="iconbtn" onClick={close} aria-label="Schließen">✕</button>
      </div>
      <div className="sf-row">
        <label className="sf-field"><span>Mahlzeit</span>
          <select value={mealSlot} onChange={e => setMealSlot(e.target.value)}>
            {SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select></label>
        <label className="sf-field"><span>Gericht-Name (optional)</span>
          <input value={dish} onChange={e => setDish(e.target.value)} placeholder="z. B. Gemüse-Pfanne" maxLength={120} /></label>
      </div>
      <label className="sf-field"><span>Lebensmittel suchen</span>
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tomate, Hähnchen, Skyr…" />
      </label>
      <div className="sf-foodlist">
        {foods.slice(0, 30).map(f => <button key={f.id} type="button" className="sf-food" onClick={() => addFood(f)}>
          <span>{f.name}{f.brand ? <small> · {f.brand}</small> : ''}</span>
          <small>{fmt(f.kcal100)} kcal · P {fmt(f.protein100, 1)} g / 100 {f.basis === 'ml' ? 'ml' : 'g'}</small>
        </button>)}
      </div>

      <div className="sf-cart-head">
        <span>Warenkorb</span>
        <b>{fmt(totals.kcal)} kcal · {fmt(totals.protein_g, 1)} g P · {fmt(totals.carbs_g, 1)} g KH · {fmt(totals.fat_g, 1)} g F</b>
      </div>
      {computed.length === 0 && <div className="muted small" style={{ padding: '4px 0 10px' }}>Tippe oben eine Zutat an, dann ihre Menge.</div>}
      <div className="sf-cart">
        {computed.map((l, i) => <div key={i} className="sf-cart-line">
          <div className="sf-cart-main">
            <b>{l.food.name}</b>
            <div className="sf-presets">
              {amountPresets(l.food).map(p => <button key={p.label} type="button" className="sf-chip" onClick={() => setLine(i, { qty: p.qty, unit: p.unit })}>
                {p.label}{p.grams ? ` · ${fmt(p.grams)} g` : ''}
              </button>)}
            </div>
          </div>
          <input className="sf-qty" inputMode="decimal" value={l.qty} aria-label={`Menge ${l.food.name}`} onChange={e => setLine(i, { qty: e.target.value })} />
          <select value={l.unit} aria-label={`Einheit ${l.food.name}`} onChange={e => setLine(i, { unit: e.target.value })}>
            {unitOptions(l.food).map(u => <option key={u} value={u}>{u}</option>)}
          </select>
          <span className="sf-cart-num">{fmt(l.kcal)} kcal<small>{fmt(l.protein_g, 1)} g P</small></span>
          <button type="button" className="iconbtn" onClick={() => removeLine(i)} aria-label={`${l.food.name} entfernen`}>✕</button>
        </div>)}
      </div>
      {error && <div className="sf-error" role="alert">{error}</div>}
      <Button variant="primary" className="sf-save" disabled={busy} onClick={save}>
        {busy ? 'Speichert…' : '✓ Fertig · Gericht ins Ernährungsprotokoll übernehmen'}
      </Button>
  </div>
}

export const openIngredientCalculator = (opts = {}) => useUI.getState().openSheet(close => <IngredientCalculator close={close} {...opts} />)

/* ------------------------------------------------------------ photo scanner */

export function PhotoScanner({ close, day = todayISO(), onSaved }) {
  const [slot, setSlot] = useState('lunch')
  const [note, setNote] = useState('')
  const [log, setLog] = useState(true)
  const [preview, setPreview] = useState(null)
  const [estimate, setEstimate] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const readFile = file => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
    reader.onerror = () => reject(new Error('Foto konnte nicht gelesen werden.'))
    reader.readAsDataURL(file)
  })

  const scan = async file => {
    if (!file) return
    setError(''); setEstimate(null); setBusy(true)
    try {
      const dataBase64 = await readFile(file)
      setPreview(URL.createObjectURL(file))
      const out = await sendJson('nutrition/photo-scan', 'POST', {
        day, slot, note, log, dataBase64, mime: file.type || 'image/jpeg'
      })
      setEstimate(out.estimate)
      bump(); onSaved?.()
    } catch (e) { setError(e.message) } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  return <div className="sf-sheet" role="dialog" aria-modal="true" aria-label="Essensfoto-Scanner">
      <div className="row between">
        <h3>📷 Essensfoto-Scanner</h3>
        <button type="button" className="iconbtn" onClick={close} aria-label="Schließen">✕</button>
      </div>
      <div className="muted small">Fotografiere dein Essen, die KI erkennt Gericht, Kalorien und Makros.</div>
      <div className="sf-row" style={{ marginTop: 10 }}>
        <label className="sf-field"><span>Mahlzeit</span>
          <select value={slot} onChange={e => setSlot(e.target.value)}>{SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        <label className="sf-field"><span>Hinweis (optional)</span>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="z. B. mit extra Öl" /></label>
      </div>
      <label className="sf-check"><input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} /> Schätzung direkt ins Tagebuch eintragen</label>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => scan(e.target.files?.[0])} />
      {busy && <div className="muted small">Foto wird erkannt…</div>}
      {preview && <img className="sf-photo" src={preview} alt="Dein Essensfoto" />}
      {error && <div className="sf-error" role="alert">{error}</div>}
      {estimate && <div className="sf-estimate">
        <b>{estimate.dish}</b>
        <div className="sf-totals"><b>{fmt(estimate.kcal)} kcal</b>
          <span>P {fmt(estimate.protein_g)} g · KH {fmt(estimate.carbs_g)} g · F {fmt(estimate.fat_g)} g · Sicherheit {estimate.confidence}</span></div>
        {estimate.notes && <p className="muted small">{estimate.notes}</p>}
      </div>}
  </div>
}

export const openPhotoScannerModal = (opts = {}) => useUI.getState().openSheet(close => <PhotoScanner close={close} {...opts} />)

/* ------------------------------------------------------------- the card */

const EXCLUSION_TEXT = {
  pork: 'KEIN SCHWEINEFLEISCH', nuts: 'KEINE NÜSSE', lactose: 'KEINE LAKTOSE', gluten: 'KEIN GLUTEN',
  fish: 'KEIN FISCH', egg: 'KEIN EI', soy: 'KEIN SOJA', added_sugar: 'KEIN ZUGESETZTER ZUCKER',
  shellfish: 'KEINE MEERESFRÜCHTE', vegetarian: 'NICHT VEGETARISCH', vegan: 'NICHT VEGAN'
}

function MacroRing({ macros }) {
  const consumed = macros?.consumed || {}
  const parts = [
    { key: 'protein', color: '#60A5FA', value: Math.max(0, Number(consumed.protein_g) || 0) },
    { key: 'carbs', color: '#34D399', value: Math.max(0, Number(consumed.carbs_g) || 0) },
    { key: 'fat', color: '#FBBF24', value: Math.max(0, Number(consumed.fat_g) || 0) }
  ]
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  const r = 34, c = 2 * Math.PI * r
  let offset = 0
  return <div className="sf-ring">
    <svg viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r={r} className="sf-ring-bg" />
      {parts.map(p => {
        const len = (p.value / total) * c
        const el = <circle key={p.key} cx="42" cy="42" r={r} fill="none" stroke={p.color} strokeWidth="10"
          strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 42 42)" />
        offset += len
        return el
      })}
    </svg>
    <div className="sf-ring-center"><strong>{fmt(consumed.kcal)}</strong><span>kcal</span></div>
  </div>
}

function MacroBars({ macros }) {
  const target = macros?.target || {}
  const consumed = macros?.consumed || {}
  const rows = [
    { key: 'protein_g', label: 'Eiweiß (Protein)', color: '#60A5FA' },
    { key: 'carbs_g', label: 'Kohlenhydrate', color: '#34D399' },
    { key: 'fat_g', label: 'Gesunde Fette', color: '#FBBF24' }
  ]
  return <div className="sf-macros">
    {rows.map(m => {
      const goal = Number(target[m.key]) || 0
      const have = Number(consumed[m.key]) || 0
      const pct = goal > 0 ? Math.min(100, Math.round((have / goal) * 100)) : 0
      return <div key={m.key} className="sf-macro">
        <div className="sf-macro-head"><span><i style={{ background: m.color }} />{m.label}</span><b>{fmt(have)} / {fmt(goal)} g</b></div>
        <div className="sf-bar"><span style={{ width: pct + '%', background: m.color }} /></div>
      </div>
    })}
  </div>
}

export function StayFitBuffer({ day: dayProp, initialDay, compact = false, onOnboarding, onOpenFull, onDay, fallbackSummary = null }) {
  const user = useStore(s => s.user)
  const v = useStayFitVersion()
  const [ownDay, setOwnDay] = useState(initialDay || todayISO())
  const day = dayProp || ownDay
  const setDay = d => { setOwnDay(d); onDay?.(d) }
  const [summary, setSummary] = useState(() => (fallbackSummary ? normalizeBufferSummary(fallbackSummary, dayProp || initialDay || todayISO()) : null))
  const [recipes, setRecipes] = useState([])
  const [error, setError] = useState('')
  const fbRef = useRef(fallbackSummary)
  useEffect(() => { fbRef.current = fallbackSummary }, [fallbackSummary])
  // The page's own stand (cache/local) arrives on its own clock: adopt it while the
  // card still only shows the empty fallback, never overwrite a real server stand.
  useEffect(() => {
    if (!fallbackSummary) return
    setSummary(prev => (prev && (prev.meals?.length || prev.intake > 0) ? prev : normalizeBufferSummary(fallbackSummary, day)))
  }, [fallbackSummary, day])

  const load = useCallback(async () => {
    getJson('nutrition/recipes').then(d => setRecipes((d.recipes || []).slice(0, 2))).catch(() => {})
    try {
      const out = await fetchDay(day)
      setSummary(out)
      setError('')
    } catch (e) {
      // Offline: the cached stand for this day, then the page's local stand, then
      // zeroes — the card always renders complete instead of vanishing.
      let fb = null
      try {
        const cached = readHealthCache()?.nutrition
        if (cached?.day === day) fb = cached.summary
      } catch { /* the page fallback below still applies */ }
      setSummary(prev => normalizeBufferSummary(fb || fbRef.current || prev, day))
      setError('')
    }
  }, [day])
  useEffect(() => { load() }, [load, v])
  useEffect(() => { if (!user) setSummary(null) }, [user])

  const eatRecipe = async recipe => {
    try {
      await sendJson(`nutrition/recipes/${encodeURIComponent(recipe.id)}/log`, 'POST', { day, slot: 'dinner', portions: 1 })
      bump()
      useUI.getState().toast?.(`${recipe.title} eingetragen`)
    } catch (e) { setError(e.message) }
  }

  if (!summary) return error && user ? <div className="card sf-card"><div className="muted small">{error}</div></div> : null
  const s = summary
  const settings = s.settings || {}
  const target = s.target || {}
  const intakePct = target.kcal > 0 ? Math.round((s.intake / target.kcal) * 100) : 0
  const proofText = settings.photoProof
    ? (s.photoProof ? '📷 Foto-Pflicht: 1/1 heute ✓' : '📷 Foto-Pflicht: 0/1 heute')
    : '📷 Foto-Pflicht: aus'
  const exclusionText = (settings.exclusions || []).map(id => EXCLUSION_TEXT[id] || String(id).toUpperCase())
  const bySlot = Object.fromEntries(SLOTS.map(sl => [sl.id, { kcal: 0, n: 0 }]))
  for (const m of s.meals || []) { const row = bySlot[m.slot] || bySlot.snack; row.kcal += Number(m.kcal) || 0; row.n += 1 }

  return <div className={'card sf-card' + (compact ? ' compact' : '')}>
    <div className="sf-head">
      <div className="sf-head-main">
        <div className="sf-title">Stay Fit · Kaloriendefizit &amp; Ernährungsprotokoll</div>
        <div className="sf-daynav">
          <button type="button" className="sf-daybtn" aria-label="Voriger Tag" onClick={() => setDay(addDays(day, -1))}>‹</button>
          <span>{dayLabelLong(day)}</span>
          <button type="button" className="sf-daybtn" aria-label="Nächster Tag" onClick={() => setDay(addDays(day, 1))}>›</button>
        </div>
        <div className={'sf-proof' + (settings.photoProof && s.photoProof ? ' ok' : '')}>{proofText}</div>
      </div>
      <div className="sf-head-actions">
        <Button size="sm" variant="tinted" icon="camera" onClick={() => openPhotoScannerModal({ day, onSaved: load })}>Foto-Scan (KI)</Button>
        <Button size="sm" variant="primary" icon="plus" onClick={() => openIngredientCalculator({ day, onSaved: load })}>Zutaten-Rechner</Button>
      </div>
    </div>

    {settings.strictMode && <div className="sf-strict">
      <span>📷 Strenger Abnehm-Modus (Tägliche Foto-Kontrolle)</span>
      <button type="button" className="sf-strict-btn" onClick={() => openPhotoScannerModal({ day, onSaved: load })}>+ Essensfoto aufnehmen</button>
    </div>}

    {(() => {
      const ampel = ampelOf({ consumption: s.consumption, intake: s.intake, rest: s.rest })
      return <>
        <StayFitGauge gauge={{ ...s.deficit, value: ampel.bilanz, pct: ampel.pct, tone: ampel.tone }} />
        {ampel.tone === 'under' && <div className="sf-hintpill">⚠️ Noch {fmt(ampel.missing)} kcal bis zum gesunden Grundbereich</div>}
        <div className={'sf-ampel ' + ampel.tone} role="status">{ampel.text}</div>
      </>
    })()}

    <div className="sf-pills">
      <div className="sf-pill">
        <span>🔥 Gesamtverbrauch</span>
        <b>{fmt(s.consumption)} kcal</b>
        <small>Ruhe {fmt(s.rest)} + Akt. {fmt((Number(s.activity) || 0) + (Number(s.training) || 0))}</small>
      </div>
      <div className="sf-pill">
        <span>🥗 Gesamtaufnahme</span>
        <b>{fmt(s.intake)} / {fmt(target.kcal)} kcal</b>
        <small className="sf-green">{intakePct} %</small>
      </div>
    </div>

    <div className="sf-macro-wrap">
      <div>
        <MacroRing macros={s.macros} />
        <div className="sf-ring-label">Makros Verteilung</div>
      </div>
      <MacroBars macros={s.macros} />
    </div>

    <div className="sf-meals">
      {SLOTS.map(sl => <div key={sl.id} className="sf-meal">
        <div className="sf-meal-icon" aria-hidden="true">{sl.icon}</div>
        <b className="sf-meal-title">{sl.label}</b>
        <small className="sf-meal-kcal">{fmt(bySlot[sl.id]?.kcal)} kcal{bySlot[sl.id]?.n ? ` · ${bySlot[sl.id].n}` : ''}</small>
        <button type="button" className="sf-meal-add" aria-label={`${sl.label} hinzufügen`}
          onClick={() => openIngredientCalculator({ day, slot: sl.id, onSaved: load })}>+</button>
      </div>)}
    </div>

    <div className="sf-recipes-head">
      <span>ERNÄHRUNGS-DOCS &amp; KI-COACH{exclusionText.length ? ` (${exclusionText.join(' · ')})` : ''}</span>
      <button type="button" className="sf-link" onClick={() => stayFitRecipeSheet({ day, onSaved: load })}>Alle Rezepte</button>
    </div>
    <div className="sf-recipes">
      {recipes.length === 0 && <div className="muted small">Keine Rezepte gefunden. Passe deine Ausschlüsse in den Ernährungseinstellungen an.</div>}
      {recipes.map(r => <div key={r.id} className="sf-recipe">
        <b>{r.title}</b>
        <small>{fmt(r.perServing?.kcal)} kcal · P {fmt(r.perServing?.protein_g, 1)} g{r.timeMin ? ` · ${r.timeMin} Min` : ''}</small>
        <div className="sf-recipe-tags">{(r.tags || []).slice(0, 2).map(tag => <span key={tag}>{tag}</span>)}</div>
        <button type="button" className="sf-recipe-eat" onClick={() => eatRecipe(r)}>+ Essen</button>
      </div>)}
    </div>

    {(onOnboarding || onOpenFull) && <div className="sf-footer">
      {onOpenFull && <button type="button" className="sf-link" onClick={onOpenFull}>Ganzes Stay Fit öffnen</button>}
      {onOnboarding && <button type="button" className="sf-link" onClick={onOnboarding}>✨ KI-Plan &amp; Onboarding</button>}
    </div>}
  </div>
}
