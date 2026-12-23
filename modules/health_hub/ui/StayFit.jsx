/* Stay Fit: the Huawei-style calorie counter, the ingredient builder, the recipe browser with
 * its portion calculator, the meal-photo scan, the shopping list and the AI coach settings.
 * It is one file of small views; HealthHub.jsx mounts StayFitView in a tab and the Konto
 * center mounts the three panels (AI settings, nutrition settings, shopping list).
 *
 * Every number comes from the module's own API: /nutrition/summary is the day model (target,
 * training bonus, intake, buffer), so this screen and Start's card can never disagree. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StayFitBuffer } from '../../../frontend/src/components/StayFitBuffer.jsx'
import MedicationsSection from './Medications.jsx'
import { packagePortion, packageWeight } from '../../../frontend/src/lib/package-portion.js'
import { useStore } from '../../../frontend/src/store/useStore.js'
import { readHealthCache, writeHealthCache, cacheMatchesAccount } from '../../../frontend/src/lib/health-cache.js'
import { fmtAgo } from '../../../frontend/src/lib/format.js'
import { healthHubGet, healthHubSend } from '../../../frontend/src/lib/healthhub-api.js'
import { registerOverlayBack } from '../../../frontend/src/lib/back.js'
import { readJsonFile, writeJsonFile } from '../../../frontend/src/lib/mobile.js'
import {
  STAYFIT_LOCAL_FILE, emptyStayFitLocal, cleanStayFitLocal, pruneStayFitLocal,
  upsertMeal, tombstoneEntry, mealsForDay, mealTotalsForDay, mealTotalsFromLines
} from '../../../frontend/src/lib/stayfit-local.js'

// The on-device Stay Fit/chronicle file (P2b): read fresh wherever a server call
// has just failed, written by the offline fallbacks below. Server stays authoritative
// whenever it answers; this file only ever fills the offline gap.
export async function loadStayFitLocalFile() {
  try { return cleanStayFitLocal(await readJsonFile(STAYFIT_LOCAL_FILE)) }
  catch { return emptyStayFitLocal() }
}
export async function saveStayFitLocalFile(store) {
  try { await writeJsonFile(STAYFIT_LOCAL_FILE, pruneStayFitLocal(store)) } catch { /* best-effort */ }
}

// API calls go through lib/healthhub-api.js (paired base + bearer, else relative) —
// see HealthHub.jsx for why the relative fetch alone breaks in the bundled app.
const getJson = path => healthHubGet(path)
const sendJson = (path, method, body) => healthHubSend(path, method, body)

const todayISO = () => new Date().toISOString().slice(0, 10)
const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const fmt = (v, digits = 0) => (num(v) == null ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const signed = (v, digits = 0) => (num(v) == null ? '-' : `${num(v) > 0 ? '+' : ''}${fmt(v, digits)}`)
const dayLabel = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '')
const SLOTS = [
  { id: 'breakfast', label: 'Frühstück', icon: '🌅' },
  { id: 'lunch', label: 'Mittagessen', icon: '☀️' },
  { id: 'dinner', label: 'Abendessen', icon: '🌙' },
  { id: 'snack', label: 'Snack', icon: '🍎' }
]
const slotLabel = id => SLOTS.find(s => s.id === id)?.label || 'Snack'

const unitOptions = food => {
  const base = food?.basis === 'ml' ? 'ml' : 'g'
  const out = [base, base === 'ml' ? 'Liter' : 'kg']
  if (Number(food?.gramsPerPiece) > 0) out.push(food.pieceLabel || 'Stück')
  return [...new Set(out)]
}
/** The one-tap amounts the builder offers: half a piece, a whole one, 100/250 g, 100 ml, 1 litre. */
const amountPresets = food => {
  const base = food?.basis === 'ml' ? 'ml' : 'g'
  const out = []
  const seen = new Set()
  const push = (qty, unit, label) => {
    const key = `${qty}|${unit}`
    if (!(Number(qty) > 0) || seen.has(key)) return
    seen.add(key)
    out.push([qty, unit, label])
  }
  if (Number(food?.exampleGrams) > 0) push(Number(food.exampleGrams), base, food.exampleLabel || `${food.exampleGrams} ${base}`)
  if (Number(food?.gramsPerPiece) > 0) {
    const label = food.pieceLabel || 'Stück'
    push(0.5, label, `½ ${label}`)
    push(1, label, `1 ${label}`)
  }
  if (base === 'ml') { push(100, 'ml', '100 ml'); push(1, 'Liter', '1 Liter') }
  else { push(100, 'g', '100 g'); push(250, 'g', '250 g') }
  return out
}
const gramsOf = (qty, unit, food) => {
  const n = Math.max(0, Number(qty) || 0)
  const u = String(unit || 'g').toLowerCase()
  if (u === 'kg' || u === 'l' || u === 'liter') return n * 1000
  if (u === 'stück' || u === 'stk' || u === 'piece' || u === (food?.pieceLabel || '').toLowerCase()) return n * (Number(food?.gramsPerPiece) || 100)
  return n
}
const lineNutrients = (food, qty, unit) => {
  const f = gramsOf(qty, unit, food) / 100
  const scale = (v, digits = 1) => Math.round((Number(v) || 0) * f * 10 ** digits) / 10 ** digits
  return {
    grams: Math.round(gramsOf(qty, unit, food) * 10) / 10,
    kcal: Math.round((Number(food?.kcal100) || 0) * f),
    protein_g: scale(food?.protein100),
    carbs_g: scale(food?.carbs100),
    fat_g: scale(food?.fat100),
    fiber_g: scale(food?.fiber100),
    saturated_g: scale(food?.saturated100),
    sugar_g: scale(food?.sugar100),
    salt_g: scale(food?.salt100, 2)
  }
}
const sumLines = lines => lines.reduce((s, l) => ({
  kcal: s.kcal + (Number(l.kcal) || 0), protein_g: s.protein_g + (Number(l.protein_g) || 0),
  carbs_g: s.carbs_g + (Number(l.carbs_g) || 0), fat_g: s.fat_g + (Number(l.fat_g) || 0),
  fiber_g: s.fiber_g + (Number(l.fiber_g) || 0), saturated_g: s.saturated_g + (Number(l.saturated_g) || 0),
  sugar_g: s.sugar_g + (Number(l.sugar_g) || 0), salt_g: s.salt_g + (Number(l.salt_g) || 0),
  grams: s.grams + (Number(l.grams) || 0)
}), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, saturated_g: 0, sugar_g: 0, salt_g: 0, grams: 0 })

/* ------------------------------------------------------------------ gauge */

/** Huawei's semicircle: a deficit on the left (green), eating over on the right (amber), a
 * needle that moves with the day. -1200 … +1200, 0 at the top. */

/* ---------------------------------------------------------------- macros */




/* -------------------------------------------------------------- week bars */

const WEEKDAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const weekdayOf = day => WEEKDAY_SHORT[(new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7]

/** One Huawei week chart: capsule bars from Monday to Sunday, a target line and the average. */
function WeekChart({ title, rows, parts, max, target = null, unit = 'kcal' }) {
  const [hover, setHover] = useState(null)
  const rawOf = row => parts.reduce((a, p) => a + (Number(p.of(row)) || 0), 0)
  const values = rows.map(r => Math.max(0, rawOf(r)))
  const avg = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : 0
  const pct = v => Math.max(0, Math.min(100, (v / max) * 100))
  return <div className="hh-wk">
    <div className="hh-wk-head"><h3>{title}</h3><span>Ø {fmt(avg)} {unit}</span></div>
    <div className="hh-wk-plot" role="img" aria-label={`${title}: Durchschnitt ${avg} ${unit}`}>
      {target > 0 && <i className="hh-wk-target" style={{ bottom: `calc(20px + (100% - 20px) * ${pct(target) / 100})` }}><em>Ziel {fmt(target)}</em></i>}
      {rows.map((r, i) => <button key={r.day} type="button" className="hh-wk-col"
        onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
        onFocus={() => setHover(i)} onBlur={() => setHover(null)}
        onClick={() => setHover(h => (h === i ? null : i))}>
        {hover === i && <span className="hh-wk-tip">{weekdayOf(r.day)} · {fmt(rawOf(r))} {unit}</span>}
        <span className="hh-wk-stack">
          {parts.map((p, n) => <i key={n} style={{ height: pct(Math.max(0, Number(p.of(r)) || 0)) + '%', background: p.color }} />)}
        </span>
        <span className="hh-wk-day">{weekdayOf(r.day)}</span>
      </button>)}
    </div>
  </div>
}

function HuaweiWeekCharts({ series, targetKcal }) {
  const rows = Array.isArray(series) ? series : []
  if (!rows.length) return <div className="hh-empty-chart">Noch keine Woche</div>
  return <div className="hh-wk-wrap">
    <WeekChart title="Diese Woche · Tägliches Defizit (Ø)" rows={rows} max={3200}
      parts={[{ color: '#34D399', of: r => r.deficit }]} />
    <WeekChart title="Diese Woche · Tägliche Aufnahme (Ø)" rows={rows} max={2800} target={targetKcal}
      parts={[{ color: '#2DD4BF', of: r => r.intake }]} />
    <WeekChart title="Diese Woche · Verbrannte Kalorien (Ø)" rows={rows} max={3600}
      parts={[{ color: '#F59E0B', of: r => r.rest }, { color: '#F97316', of: r => (Number(r.activity) || 0) + (Number(r.training) || 0) }]} />
  </div>
}

/* ------------------------------------------------------------ meal entries */

function MealEntry({ day, slot = 'snack', defaultKcal = 0, onClose, onSaved }) {
  useEffect(() => registerOverlayBack(() => { onClose?.(); return true }, 20), [onClose])
  const [mode, setMode] = useState(defaultKcal > 0 ? 'quick' : 'search')
  const [query, setQuery] = useState('')
  const [foods, setFoods] = useState([])
  const [lines, setLines] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [quick, setQuick] = useState({ name: '', kcal: defaultKcal > 0 ? String(Math.round(defaultKcal)) : '', protein: '', carbs: '', fat: '' })
  const [mealSlot, setMealSlot] = useState(slot)
  const [foodRefresh, setFoodRefresh] = useState(0)
  const [importMsg, setImportMsg] = useState('')
  const [marketQuery, setMarketQuery] = useState('')
  const [marketResults, setMarketResults] = useState([])
  const [marketBusy, setMarketBusy] = useState(false)
  const [marketMsg, setMarketMsg] = useState('')
  const [barcode, setBarcode] = useState('')
  const [scanning, setScanning] = useState(false)
  const [marketProduct, setMarketProduct] = useState(null)
  const [marketPercent, setMarketPercent] = useState(100)
  const searchTimer = useRef(null)
  const importRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  useEffect(() => {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      getJson(`nutrition/foods?q=${encodeURIComponent(query)}`).then(d => setFoods(d.foods || [])).catch(e => setError(e.message))
    }, 180)
    return () => clearTimeout(searchTimer.current)
  }, [query, foodRefresh])

  const addFood = food => {
    setLines(ls => {
      const unit = unitOptions(food)[0]
      const hit = ls.find(l => String(l.food.id) === String(food.id) && l.unit === unit)
      const step = ['g', 'ml'].includes(String(unit).toLowerCase()) ? 100 : 1
      if (hit) return ls.map(l => (l === hit ? { ...l, qty: (Number(l.qty) || 0) + step } : l))
      return [...ls, { food, qty: Number(food.exampleGrams) > 0 && ['g', 'ml'].includes(String(unit).toLowerCase()) ? Number(food.exampleGrams) : 100, unit }]
    })
    setMarketMsg('')
  }
  const setLine = (idx, patch) => setLines(ls => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  const removeLine = idx => setLines(ls => ls.filter((_, i) => i !== idx))
  const computed = lines.map(l => ({ ...l, ...lineNutrients(l.food, l.qty, l.unit) }))
  const totals = sumLines(computed)
  const portion = marketProduct ? packagePortion(marketProduct, marketPercent) : null
  const addPortion = (product, grams, percent) => {
    const unit = product.basis === 'ml' ? 'ml' : 'g'
    setLines(ls => [...ls, { food: product, qty: grams, unit, packageShare: percent }])
    setMarketMsg(`${percent} % Packung (${grams} ${unit}) als Zutat übernommen.`)
  }

  const importCsv = async file => {
    if (!file) return
    setImportMsg('Import läuft…')
    setError('')
    try {
      const text = await file.text()
      const out = await sendJson('nutrition/foods/import', 'POST', { csv: text })
      setImportMsg(out.imported
        ? `${out.imported} Lebensmittel importiert${out.skipped ? `, ${out.skipped} Zeilen übersprungen` : ''}.`
        : 'Keine gültige Zeile gefunden. Erwartet: Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion')
      setFoodRefresh(v => v + 1)
      setQuery('')
    } catch (e) { setImportMsg(`Import fehlgeschlagen: ${e.message}`) }
    finally { if (importRef.current) importRef.current.value = '' }
  }

  const stopScan = () => {
    setScanning(false)
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }
  }

  const loadBarcode = async code => {
    const value = String(code || barcode).trim()
    if (!/^\d{6,14}$/.test(value)) { setMarketMsg('Bitte eine gültige EAN eintippen (6 bis 14 Ziffern).'); return }
    stopScan()
    setMarketBusy(true); setMarketMsg(''); setMarketResults([])
    try {
      const out = await getJson(`nutrition/barcode/${value}`)
      setMarketResults([out.product])
      setBarcode(value)
    } catch (e) { setMarketMsg(e.message) } finally { setMarketBusy(false) }
  }

  const startScan = async () => {
    if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
      setMarketMsg('Dieser Browser kann keinen Barcode scannen. EAN bitte manuell eintippen.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      streamRef.current = stream
      setMarketMsg('')
      setScanning(true)
    } catch { setMarketMsg('Kamera nicht verfügbar. EAN bitte manuell eintippen.') }
  }

  useEffect(() => {
    const term = marketQuery.trim()
    if (term.length < 2) { setMarketResults([]); return }
    const timer = setTimeout(async () => {
      setMarketBusy(true); setMarketMsg('')
      try {
        const out = await getJson(`nutrition/search?q=${encodeURIComponent(term)}`)
        setMarketResults(out.products || [])
        if (!(out.products || []).length) setMarketMsg('Kein Produkt gefunden. Andere Schreibweise oder den Barcode probieren.')
      } catch (e) { setMarketMsg(e.message) } finally { setMarketBusy(false) }
    }, 500)
    return () => clearTimeout(timer)
  }, [marketQuery])

  useEffect(() => {
    if (!scanning) return
    const video = videoRef.current
    const stream = streamRef.current
    if (!video || !stream) return
    video.srcObject = stream
    video.play().catch(() => {})
    let alive = true
    let detector = null
    try { detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] }) }
    catch { try { detector = new window.BarcodeDetector() } catch { detector = null } }
    const tick = async () => {
      if (!alive || !detector) return
      try {
        const codes = await detector.detect(video)
        if (codes?.length) { alive = false; stopScan(); loadBarcode(codes[0].rawValue); return }
      } catch { /* the next frame may be ready */ }
      if (alive) setTimeout(tick, 350)
    }
    tick()
    return () => {
      alive = false
      if (streamRef.current === stream) {
        stream.getTracks().forEach(t => t.stop())
        streamRef.current = null
      }
    }
  }, [scanning]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setError('')
    setBusy(true)
    try {
      if (mode === 'quick') {
        await sendJson('nutrition/meals', 'POST', {
          day, slot: mealSlot, name: quick.name || slotLabel(mealSlot), source: 'manual',
          kcal: Number(String(quick.kcal).replace(',', '.')) || 0,
          protein_g: Number(String(quick.protein).replace(',', '.')) || 0,
          carbs_g: Number(String(quick.carbs).replace(',', '.')) || 0,
          fat_g: Number(String(quick.fat).replace(',', '.')) || 0
        })
      } else {
        if (!lines.length) throw new Error('Noch keine Zutat.')
        await sendJson('nutrition/meals', 'POST', {
          day, slot: mealSlot, source: mode === 'market' || mode === 'search' ? 'builder' : 'manual',
          items: lines.map(l => {
            const f = l.food
            const base = { qty: Number(l.qty) || 0, unit: l.unit }
            if (f.source === 'off' || String(f.id || '').startsWith('off_')) {
              return {
                ...base, name: f.brand ? `${f.name} (${f.brand})` : f.name,
                kcal100: f.kcal100, protein100: f.protein100,
                carbs100: f.carbs100, fat100: f.fat100, fiber100: f.fiber100,
                saturated100: f.saturated100, sugar100: f.sugar100, salt100: f.salt100
              }
            }
            return { ...base, foodId: f.id }
          })
        })
      }
      onSaved?.()
      onClose?.()
    } catch (e) {
      // Offline: keep the entry on this phone instead of losing it; the next
      // successful load (or the Phase-4 push) reconciles it with the server.
      try {
        const totals = mode === 'quick' ? {
          kcal: Number(String(quick.kcal).replace(',', '.')) || 0,
          protein_g: Number(String(quick.protein).replace(',', '.')) || 0,
          carbs_g: Number(String(quick.carbs).replace(',', '.')) || 0,
          fat_g: Number(String(quick.fat).replace(',', '.')) || 0
        } : mealTotalsFromLines(lines)
        const name = mode === 'quick' ? (quick.name || slotLabel(mealSlot)) : (lines[0]?.food?.name || 'Mahlzeit')
        const store = await loadStayFitLocalFile()
        await saveStayFitLocalFile(upsertMeal(store, { day, slot: mealSlot, name, ...totals }))
        onSaved?.()
        onClose?.()
      } catch { setError(e.message) }
    } finally { setBusy(false) }
  }

  const foodRow = f => <button key={f.id} type="button" className="hh-sf-food" onClick={() => addFood(f)}>
    <span className="hh-sf-food-head"><b>{f.name}</b>{f.brand ? <small> · {f.brand}</small> : ''}</span>
    <small>{f.category ? `${f.category} · ` : ''}{fmt(f.kcal100)} kcal · Eiweiß {fmt(f.protein100, 1)} g · Fett {fmt(f.fat100, 1)} g (ges. {fmt(f.saturated100, 1)} g) · KH {fmt(f.carbs100, 1)} g (Zucker {fmt(f.sugar100, 1)} g) · Ballaststoffe {fmt(f.fiber100, 1)} g · Salz {fmt(f.salt100, 2)} g / 100 {f.basis === 'ml' ? 'ml' : 'g'}{f.exampleLabel ? ` · ${f.exampleLabel}` : ''}</small>
  </button>

  const marketRow = p => <div key={p.id || p.barcode} className="hh-sf-market-row">
    {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span aria-hidden="true" />}
    <div className="hh-sf-market-main">
      <b>{p.name}{p.brand ? ` · ${p.brand}` : ''}</b>
      <small>{fmt(p.kcal100)} kcal · Eiweiß {fmt(p.protein100, 1)} g · Fett {fmt(p.fat100, 1)} g (ges. {fmt(p.saturated100, 1)} g) · KH {fmt(p.carbs100, 1)} g (Zucker {fmt(p.sugar100, 1)} g) · Ballaststoffe {fmt(p.fiber100, 1)} g · Salz {fmt(p.salt100, 2)} g / 100 {p.basis === 'ml' ? 'ml' : 'g'}</small>
      <small>{p.packageGrams ? `${fmt(p.packageGrams)} ${p.basis === 'ml' ? 'ml' : 'g'} Packung` : 'Packungsgewicht unbekannt, Rechner nutzt 100 g'}</small>
      {(p.warnings || []).length > 0 && <span className="hh-sf-warn" role="alert">⚠️ Enthält ausgeschlossene Zutat: {p.warnings.map(w => w.label).join(', ')}</span>}
    </div>
    <div className="hh-sf-market-actions">
      {p.nutriscore && <span className={`hh-sf-nutriscore ns-${p.nutriscore}`}>{p.nutriscore.toUpperCase()}</span>}
      <button type="button" className="hh-chip" disabled={p.kcal100 == null} onClick={() => { setMarketProduct(p); setMarketPercent(100) }}>Portion</button>
      <button type="button" className="hh-chip" aria-label={`${p.name} hinzufügen`} disabled={p.kcal100 == null}
        onClick={() => addPortion(p, packagePortion(p, 100).grams, 100)}>+</button>
    </div>
  </div>

  const portionRow = (label, key, digits = 1) => <tr key={key}>
    <th scope="row">{label}</th>
    <td>{fmt(marketProduct?.[`${key}100`], digits)}</td>
    <td>{fmt(portion?.[key === 'kcal' ? 'kcal' : `${key}_g`], digits)}</td>
  </tr>

  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet hh-sf-sheet" role="dialog" aria-modal="true" aria-label="Mahlzeit eintragen" onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>Mahlzeit eintragen</h2>
        <button type="button" className="hh-iconbtn" onClick={onClose} aria-label="Schließen">✕</button>
      </div>
      <div className="hh-seg" role="group" aria-label="Eingabeart">
        {[['search', 'Zutaten'], ['market', '🛒 Supermarkt & Barcode'], ['quick', 'Schnell']].map(([id, label]) =>
          <button key={id} type="button" className={'hh-seg-btn' + (mode === id ? ' on' : '')} onClick={() => setMode(id)}>{label}</button>)}
      </div>
      <div className="hh-form-row" style={{ marginTop: 8 }}>
        <label className="hh-field"><span>Mahlzeit</span>
          <select value={mealSlot} onChange={e => setMealSlot(e.target.value)}>
            {SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <label className="hh-field"><span>Tag</span><input type="date" value={day} readOnly /></label>
      </div>

      {mode === 'search' && <>
        <label className="hh-field"><span>Lebensmittel suchen (BLS 4.0)</span>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="z. B. Hähnchen, Hafer, Skyr" />
        </label>
        <div className="hh-sf-import">
          <button type="button" className="hh-btn secondary" onClick={() => importRef.current?.click()}>📥 CSV-Kalorientabelle importieren</button>
          <input ref={importRef} type="file" accept=".csv,text/csv" hidden onChange={e => importCsv(e.target.files?.[0])} />
          <small className="hh-note" style={{ margin: 0 }}>Format: Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion</small>
        </div>
        {importMsg && <p className="hh-note" role="status">{importMsg}</p>}
        <div className="hh-sf-foodlist">{foods.slice(0, 24).map(foodRow)}</div>
      </>}

      {mode === 'market' && <>
        <div className="hh-sf-barcode">
          <label className="hh-field" style={{ flex: '1 1 150px' }}><span>Barcode / EAN</span>
            <input inputMode="numeric" value={barcode} onChange={e => setBarcode(e.target.value)} placeholder="z. B. 4008400404122" />
          </label>
          <button type="button" className="hh-btn primary" disabled={marketBusy} onClick={() => loadBarcode()}>Laden</button>
          <button type="button" className="hh-btn secondary" onClick={scanning ? stopScan : startScan}>{scanning ? 'Scan stoppen' : '📷 Barcode scannen'}</button>
          {scanning && <video ref={videoRef} muted playsInline aria-label="Kamera-Barcode-Scanner" />}
        </div>
        <label className="hh-field"><span>Supermarkt-Suche (REWE, Aldi, Lidl, Kaufland, Edeka)</span>
          <input value={marketQuery} onChange={e => setMarketQuery(e.target.value)} placeholder="REWE Bio Skyr, Milbona Quark, Ja! Haferflocken" />
        </label>
        {marketBusy && <p className="hh-note" role="status">Produkte werden geladen…</p>}
        {marketMsg && <p className="hh-note" role="status">{marketMsg}</p>}
        <div className="hh-sf-market">{marketResults.slice(0, 24).map(marketRow)}</div>
        {marketProduct && portion && <div className="hh-sf-package">
          <div className="hh-sf-package-head">
            <b>{marketProduct.name}{marketProduct.brand ? ` · ${marketProduct.brand}` : ''}</b>
            <button type="button" className="hh-iconbtn" onClick={() => setMarketProduct(null)} aria-label="Packungsrechner schließen">✕</button>
          </div>
          <small>{packageWeight(marketProduct) == null
            ? 'Ohne Packungsgewicht rechnet der Rechner mit 100 g.'
            : `Ganze Packung: ${fmt(packageWeight(marketProduct))} ${marketProduct.basis === 'ml' ? 'ml' : 'g'}`}</small>
          <div className="hh-sf-presets">
            {[[25, '¼ Packung (25 %)'], [50, '½ Packung (50 %)'], [75, '¾ Packung (75 %)'], [100, 'Ganze Packung (100 %)']].map(([pct, label]) =>
              <button key={pct} type="button" className={'hh-chip' + (marketPercent === pct ? ' on' : '')} onClick={() => setMarketPercent(pct)}>{label}</button>)}
          </div>
          <label className="hh-sf-package-slider"><span>Packungsanteil {marketPercent} %</span>
            <input type="range" min="5" max="100" step="5" value={marketPercent} onChange={e => setMarketPercent(Number(e.target.value))} />
          </label>
          <div className="hh-sf-package-sum">Dein Anteil: <b>{fmt(portion.grams)} {marketProduct.basis === 'ml' ? 'ml' : 'g'}</b> · {fmt(portion.kcal)} kcal</div>
          <div className="hh-sf-package-tablewrap">
            <table className="hh-sf-package-table">
              <thead><tr><th>Nährwert</th><th>pro 100 {marketProduct.basis === 'ml' ? 'ml' : 'g'}</th><th>Dein Anteil ({marketPercent} %)</th></tr></thead>
              <tbody>
                {portionRow('Energie (kcal)', 'kcal', 0)}
                {portionRow('Fett (g)', 'fat')}
                {portionRow('davon gesättigte Fettsäuren (g)', 'saturated')}
                {portionRow('Kohlenhydrate (g)', 'carbs')}
                {portionRow('davon Zucker (g)', 'sugar')}
                {portionRow('Ballaststoffe (g)', 'fiber')}
                {portionRow('Eiweiß (g)', 'protein')}
                {portionRow('Salz (g)', 'salt', 2)}
              </tbody>
            </table>
          </div>
          <button type="button" className="hh-btn primary" onClick={() => addPortion(marketProduct, portion.grams, marketPercent)}>
            {marketPercent} % Packung übernehmen
          </button>
        </div>}
        <p className="hh-note">Daten von Open Food Facts (offen, kostenlos). Nährwerte gelten pro 100 g, wie der Hersteller sie angibt. Zutaten und Allergene werden gegen deine Ausschlüsse geprüft.</p>
      </>}

      {mode === 'quick' && <div className="hh-form-row" style={{ flexWrap: 'wrap' }}>
        <label className="hh-field" style={{ flex: '1 1 100%' }}><span>Name</span><input value={quick.name} onChange={e => setQuick({ ...quick, name: e.target.value })} placeholder="z. B. Puffer-Mahlzeit" /></label>
        <label className="hh-field"><span>Kalorien</span><input inputMode="decimal" value={quick.kcal} onChange={e => setQuick({ ...quick, kcal: e.target.value })} /></label>
        <label className="hh-field"><span>Protein (g)</span><input inputMode="decimal" value={quick.protein} onChange={e => setQuick({ ...quick, protein: e.target.value })} /></label>
        <label className="hh-field"><span>Kohlenhydrate (g)</span><input inputMode="decimal" value={quick.carbs} onChange={e => setQuick({ ...quick, carbs: e.target.value })} /></label>
        <label className="hh-field"><span>Fett (g)</span><input inputMode="decimal" value={quick.fat} onChange={e => setQuick({ ...quick, fat: e.target.value })} /></label>
      </div>}

      {mode !== 'quick' && lines.length > 0 && <div className="hh-sf-lines">
        {computed.map((l, i) => <div key={i} className="hh-sf-line">
          <div className="hh-sf-line-main">
            <div className="hh-sf-line-name">{l.food.name}{l.food.brand ? ` · ${l.food.brand}` : ''}{l.packageShare ? ` · ${l.packageShare} % Packung` : ''}</div>
            <div className="hh-sf-presets">{amountPresets(l.food).map(([qty, unit, label]) =>
              <button key={label} type="button" className="hh-chip" onClick={() => setLine(i, { qty, unit })}>{label}</button>)}
            </div>
            <small className="hh-sf-fiber">Fett {fmt(l.fat_g, 1)} g (ges. {fmt(l.saturated_g, 1)} g) · KH {fmt(l.carbs_g, 1)} g (Zucker {fmt(l.sugar_g, 1)} g) · Eiweiß {fmt(l.protein_g, 1)} g · Ballaststoffe {fmt(l.fiber_g, 1)} g · Salz {fmt(l.salt_g, 2)} g</small>
          </div>
          <input className="hh-sf-qty" inputMode="decimal" value={l.qty} aria-label={`Menge ${l.food.name}`}
            onChange={e => setLine(i, { qty: e.target.value })} />
          <select value={l.unit} aria-label={`Einheit ${l.food.name}`} onChange={e => setLine(i, { unit: e.target.value })}>
            {unitOptions(l.food).map(u => <option key={u} value={u}>{u}</option>)}
          </select>
          <b>{fmt(l.kcal)} kcal</b>
          <button type="button" className="hh-iconbtn" onClick={() => removeLine(i)} aria-label={`${l.food.name} entfernen`}>✕</button>
        </div>)}
      </div>}
      {mode !== 'quick' && lines.length > 0 && <div className="hh-sf-package-tablewrap">
        <table className="hh-sf-meal-table">
          <thead><tr>
            <th>Lebensmittel</th><th>Menge (g/ml)</th><th>Kalorien (kcal)</th><th>Eiweiß (g)</th>
            <th>Fett (g)</th><th>Kohlenhydrate (g)</th><th>Ballaststoffe (g)</th>
          </tr></thead>
          <tbody>
            {computed.map((l, i) => <tr key={i}>
              <th scope="row">{l.food.name}{l.food.brand ? ` · ${l.food.brand}` : ''}</th>
              <td>{fmt(l.grams, 1)}</td><td>{fmt(l.kcal)}</td><td>{fmt(l.protein_g, 1)}</td>
              <td>{fmt(l.fat_g, 1)}</td><td>{fmt(l.carbs_g, 1)}</td><td>{fmt(l.fiber_g, 1)}</td>
            </tr>)}
          </tbody>
          <tfoot><tr>
            <th scope="row">GESAMT</th><td>{fmt(totals.grams, 1)}</td><td>{fmt(totals.kcal)}</td>
            <td>{fmt(totals.protein_g, 1)}</td><td>{fmt(totals.fat_g, 1)}</td>
            <td>{fmt(totals.carbs_g, 1)}</td><td>{fmt(totals.fiber_g, 1)}</td>
          </tr></tfoot>
        </table>
      </div>}

      {error && <div className="hh-error small" role="alert">{error}</div>}
      <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={save}>{busy ? 'Speichert…' : 'Eintragen'}</button>
    </div>
  </div>
}

/* ---------------------------------------------------------------- recipes */

function RecipeDetail({ recipe, day, people, portions, onLogged, onClose }) {
  const [slot, setSlot] = useState('dinner')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const per = recipe.perServing || {}
  const mine = {
    kcal: Math.round((per.kcal || 0) * portions), protein_g: Math.round((per.protein_g || 0) * portions * 10) / 10,
    carbs_g: Math.round((per.carbs_g || 0) * portions * 10) / 10, fat_g: Math.round((per.fat_g || 0) * portions * 10) / 10
  }
  const run = async (fn, ok) => {
    setBusy(true); setMsg('')
    try { await fn(); setMsg(ok) } catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }
  return <div className="hh-sf-recipe-detail">
    <div className="hh-row"><b>{recipe.title}</b><button type="button" className="hh-link" onClick={onClose}>Schließen</button></div>
    <div className="hh-sub">{[recipe.servings ? `Rezept für ${recipe.servings}` : '', recipe.timeMin ? `${recipe.timeMin} Min` : '', ...(recipe.tags || [])].filter(Boolean).join(' · ')}</div>
    <div className="hh-sf-totals">
      <b>{fmt(per.kcal)} kcal / Portion</b>
      <span>P {fmt(per.protein_g, 1)} g · KH {fmt(per.carbs_g, 1)} g · F {fmt(per.fat_g, 1)} g</span>
    </div>
    {recipe.lines?.length > 0 && <ul className="hh-sf-ingredients">
      {recipe.lines.map((l, i) => <li key={i}><span>{l.name}</span><span>{fmt(l.qty, 1)} {l.unit}</span></li>)}
    </ul>}
    {recipe.steps?.length > 0 && <ol className="hh-sf-steps">{recipe.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}

    <div className="hh-sf-calc">
      <div className="hh-sf-calc-block">
        <span className="hh-sf-calc-label">Für {people} {people === 1 ? 'Person' : 'Personen'} kochen</span>
        <button type="button" className="hh-btn secondary" disabled={busy} onClick={() => run(
          () => sendJson(`nutrition/recipes/${encodeURIComponent(recipe.id)}/shopping`, 'POST', { week: day, people }),
          'Zutaten auf der Einkaufsliste.')}>Zutaten auf die Einkaufsliste</button>
      </div>
      <div className="hh-sf-calc-block">
        <span className="hh-sf-calc-label">Dein Anteil: {portions === 0.5 ? '½' : portions} Portion{portions === 1 ? '' : 'en'}</span>
        <div className="hh-sf-totals"><b>{fmt(mine.kcal)} kcal</b><span>P {fmt(mine.protein_g, 1)} g · KH {fmt(mine.carbs_g, 1)} g · F {fmt(mine.fat_g, 1)} g</span></div>
        <div className="hh-form-row">
          <label className="hh-field"><span>Als</span>
            <select value={slot} onChange={e => setSlot(e.target.value)}>{SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </label>
          <button type="button" className="hh-btn primary" disabled={busy} onClick={() => run(
            () => sendJson(`nutrition/recipes/${encodeURIComponent(recipe.id)}/log`, 'POST', { day, slot, portions }),
            'Im Tagebuch gespeichert.')}>+ Für mich eintragen</button>
        </div>
      </div>
    </div>
    {msg && <p className="hh-note" role="status">{msg}</p>}
  </div>
}

const PEOPLE_CHOICES = [['Alleine', 1], ['Zu zweit', 2], ['3 Pers.', 3], ['4 Pers.', 4]]
const PORTION_CHOICES = [[0.5, '½ Port.'], [1, '1 Port.'], [1.5, '1,5 Port.'], [2, '2 Port. (beide)']]

function RecipeBrowser({ day, settings, onLogged }) {
  const [q, setQ] = useState('')
  const [goal, setGoal] = useState('')
  const [recipes, setRecipes] = useState(null)
  const [open, setOpen] = useState(null)
  const [error, setError] = useState('')
  const [people, setPeople] = useState(2)
  const [portions, setPortions] = useState(1)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const goals = settings?.options?.recipeGoals || []

  useEffect(() => {
    if (open == null) return undefined
    return registerOverlayBack(() => { setOpen(null); return true }, 10)
  }, [open])
  useEffect(() => {
    let alive = true
    getJson(`nutrition/recipes?q=${encodeURIComponent(q)}&goal=${encodeURIComponent(goal)}`)
      .then(d => { if (alive) setRecipes(d.recipes || []) })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [q, goal])

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>Rezepte</h2>
      <div className="hh-sub">Gefiltert nach deinen Ausschlüssen. Nicht passende Gerichte werden ausgeblendet.</div></div></div>
    <div className="hh-sf-calc" style={{ marginBottom: 10 }}>
      <div className="hh-sf-calc-block">
        <span className="hh-sf-calc-label">👨‍🍳 Für wie viele Personen kochst du?</span>
        <div className="hh-chips">{PEOPLE_CHOICES.map(([label, n]) => <button key={n} type="button" className={'hh-chip' + (people === n ? ' on' : '')} onClick={() => setPeople(n)}>{label}</button>)}</div>
        <small className="hh-note" style={{ margin: 0 }}>Skaliert die Zutatenmengen für die Einkaufsliste.</small>
      </div>
      <div className="hh-sf-calc-block">
        <span className="hh-sf-calc-label">🍽️ Wie viel davon isst DU selbst?</span>
        <div className="hh-chips">{PORTION_CHOICES.map(([n, label]) => <button key={n} type="button" className={'hh-chip' + (portions === n ? ' on' : '')} onClick={() => setPortions(n)}>{label}</button>)}</div>
        <small className="hh-note" style={{ margin: 0 }}>Deine Kalorien und Makros stehen auf jeder Karte.</small>
      </div>
    </div>
    <label className="hh-field"><span>Suchen</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Gericht oder Zutat" /></label>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      <button type="button" className={'hh-chip' + (goal === '' ? ' on' : '')} onClick={() => setGoal('')}>Alle</button>
      {goals.map(g => <button key={g.id} type="button" className={'hh-chip' + (goal === g.id ? ' on' : '')} onClick={() => setGoal(g.id)}>{g.label}</button>)}
    </div>
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {!recipes && <div className="hh-loading">Rezepte laden…</div>}
    {recipes && recipes.length === 0 && <div className="hh-empty">Kein Rezept passt zu Filter und Ausschlüssen.</div>}
    {msg && <p className="hh-note" role="status">{msg}</p>}
    <div className="hh-sf-recipelist">
      {recipes && recipes.map(r => {
        const mineKcal = Math.round((r.perServing?.kcal || 0) * portions)
        return <div key={r.id} className="hh-sf-recipe">
          <button type="button" className="hh-sf-recipe-head" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
            <span>
              <b>{r.title}</b>
              <small>{fmt(r.perServing?.kcal)} kcal / Portion · P {fmt(r.perServing?.protein_g, 1)} g{r.timeMin ? ` · ${r.timeMin} Min` : ''}</small>
              <small className="hh-sf-mine">Für dich: <b>{fmt(mineKcal)} kcal</b> · P {fmt((r.perServing?.protein_g || 0) * portions, 1)} g</small>
            </span>
            <span className="hh-tile-go" aria-hidden="true">{open === r.id ? '▾' : '›'}</span>
          </button>
          <div className="hh-sf-tags">{(r.tags || []).map(tag => <span key={tag} className="hh-tag">{tag}</span>)}</div>
          <div className="hh-row" style={{ gap: 6, marginTop: 6 }}>
            <button type="button" className="hh-btn secondary" disabled={busy === r.id} onClick={async () => {
              setBusy(r.id); setMsg('')
              try {
                await sendJson(`nutrition/recipes/${encodeURIComponent(r.id)}/log`, 'POST', { day, slot: 'dinner', portions })
                setMsg(`${r.title} · ${portions === 0.5 ? '½' : portions} Portion eingetragen.`)
                onLogged?.()
              } catch (e) { setMsg(e.message) } finally { setBusy('') }
            }}>+ Für mich eintragen</button>
            <button type="button" className="hh-link" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Details schließen' : 'Details & Zutaten'}</button>
          </div>
          {open === r.id && <RecipeDetail recipe={r} day={day} people={people} portions={portions} onLogged={onLogged} onClose={() => setOpen(null)} />}
        </div>
      })}
    </div>
  </div>
}

/* -------------------------------------------------------------- photo scan */

function PhotoScan({ day, onLogged }) {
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
      if (out.meal) onLogged?.()
    } catch (e) { setError(e.message) } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>Foto-Scan</h2>
      <div className="hh-sub">Ein Foto vom Teller, die KI schätzt Gericht, Kalorien und Makros.</div></div></div>
    <div className="hh-form-row">
      <label className="hh-field"><span>Mahlzeit</span>
        <select value={slot} onChange={e => setSlot(e.target.value)}>{SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
      </label>
      <label className="hh-field"><span>Hinweis (optional)</span>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="z. B. mit extra Öl" />
      </label>
    </div>
    <label className="hh-check"><input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} /> Schätzung direkt ins Tagebuch eintragen</label>
    <input ref={fileRef} type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => scan(e.target.files?.[0])} />
    {busy && <div className="hh-note">Foto wird geschätzt…</div>}
    {preview && <img className="hh-sf-photo" src={preview} alt="Dein Essensfoto" />}
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {estimate && <div className="hh-sf-estimate">
      <b>{estimate.dish}</b>
      <div className="hh-sf-totals"><b>{fmt(estimate.kcal)} kcal</b>
        <span>P {fmt(estimate.protein_g)} g · KH {fmt(estimate.carbs_g)} g · F {fmt(estimate.fat_g)} g · Sicherheit {estimate.confidence}</span></div>
      {estimate.items?.length > 0 && <ul className="hh-sf-ingredients">{estimate.items.map((i, n) => <li key={n}><span>{i.name}</span><span>{fmt(i.kcal)} kcal</span></li>)}</ul>}
      {estimate.notes && <p className="hh-note">{estimate.notes}</p>}
    </div>}
  </div>
}

/* ------------------------------------------------------------- shopping */

const WEEKDAY_LABELS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']

export function ShoppingList({ day = todayISO(), withDays = false }) {
  const [week, setWeek] = useState(() => {
    const d = new Date(day + 'T12:00:00Z')
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    return d.toISOString().slice(0, 10)
  })
  const [scope, setScope] = useState('week')
  const [selDay, setSelDay] = useState(day)
  const [items, setItems] = useState([])
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [unit, setUnit] = useState('g')
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    try {
      const q = scope === 'day' ? `&day=${selDay}` : ''
      const out = await getJson(`nutrition/shopping?week=${week}${q}`)
      setItems(Array.isArray(out.items) ? out.items : [])
    } catch (e) { setError(e.message) }
  }, [week, scope, selDay])
  useEffect(() => { load() }, [load])

  const toggle = async item => {
    try {
      await sendJson(`nutrition/shopping/${item.id}`, 'PUT', { checked: !item.checked })
      setItems(list => list.map(i => (i.id === item.id ? { ...i, checked: !i.checked } : i)))
    } catch (e) { setError(e.message) }
  }
  const remove = async item => {
    try {
      await sendJson(`nutrition/shopping/${item.id}`, 'DELETE', {})
      setItems(list => list.filter(i => i.id !== item.id))
    } catch (e) { setError(e.message) }
  }
  const add = async () => {
    const n = name.trim()
    if (!n) return
    try {
      const out = await sendJson('nutrition/shopping', 'POST', {
        week, day: scope === 'day' ? selDay : null, name: n,
        amount: amount === '' ? null : Number(String(amount).replace(',', '.')), unit
      })
      setItems(list => [...list, out.item]); setName(''); setAmount('')
    } catch (e) { setError(e.message) }
  }
  const clearChecked = async () => {
    try {
      await sendJson(`nutrition/shopping/checked?week=${week}`, 'DELETE', {})
      setItems(list => list.filter(i => !i.checked))
    } catch (e) { setError(e.message) }
  }
  const exportList = async () => {
    setMsg('')
    try {
      const out = await getJson(`nutrition/shopping/export?week=${week}`)
      if (navigator.share) {
        await navigator.share({ title: 'Einkaufsliste', text: out.text }).catch(() => {})
        setMsg('Geteilt.')
        return
      }
      const blob = new Blob([out.text], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `einkaufsliste-${week}.txt`; a.click()
      URL.revokeObjectURL(url)
      setMsg('Einkaufsliste gespeichert.')
    } catch (e) { setError(e.message) }
  }
  const open = items.filter(i => !i.checked).length

  return <div className="hh-card">
    <div className="hh-card-head">
      <div className="hh-card-title"><h2>Einkaufsliste</h2><div className="hh-sub">Woche ab {dayLabel(week)} · {open} offen · Abgehakt heißt „hab ich zu Hause / gekauft"</div></div>
      <div className="hh-card-right"><button type="button" className="hh-link" onClick={exportList}>Exportieren</button></div>
    </div>
    <div className="hh-row" style={{ gap: 6, marginBottom: 10 }}>
      <button type="button" className="hh-iconbtn" aria-label="Vorige Woche" onClick={() => setWeek(w => addDays(w, -7))}>‹</button>
      <div className="hh-seg" role="group" aria-label="Umfang" style={{ flex: 1 }}>
        {[['week', '📅 Wöchentlich'], ['day', '📆 Täglich']].map(([id, label]) =>
          <button key={id} type="button" className={'hh-seg-btn' + (scope === id ? ' on' : '')} onClick={() => setScope(id)}>{label}</button>)}
      </div>
      <button type="button" className="hh-iconbtn" aria-label="Nächste Woche" onClick={() => setWeek(w => addDays(w, 7))}>›</button>
    </div>
    {withDays && scope === 'day' && <div className="hh-chips" role="group" aria-label="Tag" style={{ marginBottom: 10 }}>
      {WEEKDAY_LABELS.map((label, i) => {
        const d = addDays(week, i)
        return <button key={d} type="button" className={'hh-chip' + (selDay === d ? ' on' : '')} onClick={() => setSelDay(d)}>{label} {Number(d.slice(8))}.</button>
      })}
    </div>}
    <div className="hh-form-row">
      <label className="hh-field" style={{ flex: '2 1 120px' }}><span>Artikel</span>
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} placeholder="z. B. Haferflocken" /></label>
      <label className="hh-field" style={{ flex: '1 1 60px' }}><span>Menge</span>
        <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label className="hh-field" style={{ flex: '1 1 60px' }}><span>Einheit</span>
        <select value={unit} onChange={e => setUnit(e.target.value)}>{['g', 'kg', 'ml', 'Liter', 'Stück', 'Packung'].map(u => <option key={u} value={u}>{u}</option>)}</select></label>
      <button type="button" className="hh-btn primary" style={{ alignSelf: 'flex-end' }} onClick={add}>+</button>
    </div>
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {items.length === 0 && <div className="hh-empty">Noch nichts auf der Liste. Rezepte oder der KI-Coach füllen sie.</div>}
    <ul className="hh-sf-shoplist">
      {items.map(i => <li key={i.id} className={i.checked ? 'done' : ''}>
        <label className="hh-check" title={i.checked ? 'Erledigt / zu Hause' : 'Zu Hause vorhanden abhaken'}>
          <input type="checkbox" checked={i.checked} onChange={() => toggle(i)} />
          <span>{i.amount != null ? `${fmt(i.amount, 1)} ${i.unit} ` : ''}{i.name}</span>
        </label>
        <button type="button" className="hh-iconbtn" aria-label={`${i.name} löschen`} onClick={() => remove(i)}>✕</button>
      </li>)}
    </ul>
    {items.some(i => i.checked) && <button type="button" className="hh-btn secondary" onClick={clearChecked}>Erledigte löschen</button>}
    {msg && <p className="hh-note" role="status">{msg}</p>}
  </div>
}

/* ------------------------------------------------------------ AI settings */

const PROVIDERS = [['gemini', 'Gemini'], ['openai', 'OpenAI'], ['anthropic', 'Anthropic'], ['custom', 'Eigener']]
const GOAL_MODES = [['cut', 'Abnehmen'], ['bulk', 'Muskelaufbau'], ['recomposition', 'Rekomposition'], ['wellbeing', 'Wohlbefinden']]

export function AiSettingsPanel() {
  const [ai, setAi] = useState(null)
  const [form, setForm] = useState({ provider: 'gemini', model: '', apiKey: '', baseUrl: '', goalMode: 'recomposition' })
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    getJson('nutrition/ai-settings').then(d => {
      const ai = d.ai || {}
      setAi(ai)
      setForm(f => ({ ...f, provider: ai.provider || 'gemini', model: ai.model || '', baseUrl: ai.baseUrl || '', goalMode: ai.goalMode || 'recomposition' }))
    }).catch(e => setError(e.message))
  }, [])

  const save = async () => {
    setMsg(''); setError('')
    try {
      const out = await sendJson('nutrition/ai-settings', 'PUT', {
        provider: form.provider, model: form.model, baseUrl: form.baseUrl, goalMode: form.goalMode,
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {})
      })
      setAi(out.ai); setForm(f => ({ ...f, apiKey: '' }))
      setMsg('Gespeichert.')
    } catch (e) { setError(e.message) }
  }
  const clearKey = async () => {
    try {
      const out = await sendJson('nutrition/ai-settings', 'PUT', { clearKey: true })
      setAi(out.ai); setMsg('Schlüssel entfernt.')
    } catch (e) { setError(e.message) }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>KI-Einstellungen</h2>
      <div className="hh-sub">Für Foto-Scan und KI-Coach. Der Schlüssel bleibt auf deinem Server und wird nie an die App ausgeliefert.</div></div></div>
    <div className="hh-seg" role="group" aria-label="Anbieter" style={{ marginBottom: 10 }}>
      {PROVIDERS.map(([id, label]) => <button key={id} type="button" className={'hh-seg-btn' + (form.provider === id ? ' on' : '')} onClick={() => setForm({ ...form, provider: id })}>{label}</button>)}
    </div>
    <label className="hh-field"><span>Modell</span>
      <input value={form.model} onChange={e => setForm({ ...form, model: e.target.value })}
        placeholder={form.provider === 'gemini' ? 'gemini-3.8-flash' : form.provider === 'anthropic' ? 'claude-3-5-haiku-latest' : 'gpt-4o-mini'} /></label>
    <label className="hh-field"><span>Persönlicher API-Schlüssel</span>
      <input type="password" value={form.apiKey} onChange={e => setForm({ ...form, apiKey: e.target.value })}
        placeholder={ai?.hasKey ? `gespeichert: ${ai.keyHint}` : 'noch keiner gespeichert'} autoComplete="off" /></label>
    {form.provider === 'custom' && <label className="hh-field"><span>Basis-URL</span>
      <input value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://…/v1" /></label>}
    <span className="hh-sf-calc-label">Coach-Ziel</span>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      {GOAL_MODES.map(([id, label]) => <button key={id} type="button" className={'hh-chip' + (form.goalMode === id ? ' on' : '')} onClick={() => setForm({ ...form, goalMode: id })}>{label}</button>)}
    </div>
    <div className="hh-actions">
      <button type="button" className="hh-btn primary" onClick={save}>Speichern</button>
      {ai?.hasKey && <button type="button" className="hh-btn secondary" onClick={clearKey}>Schlüssel entfernen</button>}
    </div>
    {msg && <p className="hh-note" role="status">{msg}</p>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
  </div>
}

/* ------------------------------------------------------- nutrition settings */

export function NutritionSettingsPanel({ day = todayISO(), onSaved }) {
  const [settings, setSettings] = useState(null)
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    getJson('nutrition/settings').then(d => {
      const settings = d.settings || {}
      setSettings(settings)
      setForm({
        kcalTarget: settings.kcalTarget ?? '', proteinTargetG: settings.proteinTargetG ?? '',
        strictMode: !!settings.strictMode, photoProof: !!settings.photoProof,
        exclusions: settings.exclusions || [], preferredProteins: settings.preferredProteins || []
      })
    }).catch(e => setError(e.message))
  }, [])

  if (!form) return <div className="hh-card"><div className="hh-loading">Einstellungen laden…</div>{error && <div className="hh-error small">{error}</div>}</div>
  const toggleIn = (key, value) => setForm(f => ({
    ...f, [key]: f[key].includes(value) ? f[key].filter(v => v !== value) : [...f[key], value]
  }))
  const save = async () => {
    setMsg(''); setError('')
    try {
      const out = await sendJson('nutrition/settings', 'PUT', {
        kcalTarget: form.kcalTarget === '' ? null : Number(form.kcalTarget),
        proteinTargetG: form.proteinTargetG === '' ? null : Number(form.proteinTargetG),
        strictMode: form.strictMode, photoProof: form.photoProof,
        exclusions: form.exclusions, preferredProteins: form.preferredProteins
      })
      setSettings(out.settings)
      setMsg('Gespeichert.')
      onSaved?.(out.settings)
    } catch (e) { setError(e.message) }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>Ernährungseinstellung</h2>
      <div className="hh-sub">Ziele und was auf deinem Teller nie vorkommt.</div></div></div>
    <div className="hh-form-row">
      <label className="hh-field"><span>Tagesziel (kcal, leer = berechnet)</span>
        <input inputMode="decimal" value={form.kcalTarget} onChange={e => setForm({ ...form, kcalTarget: e.target.value })} placeholder="z. B. 2100" /></label>
      <label className="hh-field"><span>Proteinziel (g)</span>
        <input inputMode="decimal" value={form.proteinTargetG} onChange={e => setForm({ ...form, proteinTargetG: e.target.value })} placeholder="z. B. 160" /></label>
    </div>
    <label className="hh-check"><input type="checkbox" checked={form.strictMode} onChange={e => setForm({ ...form, strictMode: e.target.checked })} /> Strenger Abnehm-Modus</label>
    <label className="hh-check"><input type="checkbox" checked={form.photoProof} onChange={e => setForm({ ...form, photoProof: e.target.checked })} /> Täglicher Mahlzeiten-Foto-Nachweis</label>
    <span className="hh-sf-calc-label" style={{ marginTop: 10 }}>Ausschlüsse & Allergien (strikt)</span>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      {(settings?.options?.exclusions || []).map(e => <button key={e.id} type="button" className={'hh-chip' + (form.exclusions.includes(e.id) ? ' on' : '')} onClick={() => toggleIn('exclusions', e.id)}>{e.label}</button>)}
    </div>
    <span className="hh-sf-calc-label">Bevorzugte Proteinquellen</span>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      {(settings?.options?.proteinSources || []).map(p => <button key={p} type="button" className={'hh-chip' + (form.preferredProteins.includes(p) ? ' on' : '')} onClick={() => toggleIn('preferredProteins', p)}>{p}</button>)}
    </div>
    <div className="hh-actions"><button type="button" className="hh-btn primary" onClick={save}>Speichern</button></div>
    {msg && <p className="hh-note" role="status">{msg}</p>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
  </div>
}

/* ------------------------------------------------------------- AI coach */

function AiCoach({ day, settings }) {
  const [prompt, setPrompt] = useState('')
  const [days, setDays] = useState(7)
  const [plan, setPlan] = useState(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const generate = async () => {
    setError(''); setMsg(''); setPlan(null); setBusy(true)
    try {
      const out = await sendJson('nutrition/coach', 'POST', { day, prompt, days })
      setPlan(out.plan)
      setText(out.plan ? '' : out.text)
    } catch (e) {
      // Server weg (unterwegs): der Ernährungs-Coach direkt vom Handy mit dem eigenen
      // Schlüssel. In den Prompt kommen nur Tage, Ausschlüsse und der eigene Wunsch —
      // keine Gesundheitswerte, erst recht keine Krankheits-/Medikamentendaten.
      try {
        const { runDeviceHealthAi, parseJsonText } = await import('../../../frontend/src/lib/health-ai-device.js')
        const exclusions = (settings?.options?.exclusions || [])
          .filter(o => settings?.exclusions?.includes(o.id)).map(o => o.label)
        const text = await runDeviceHealthAi({
          system: 'Du bist ein nüchterner Ernährungscoach. Du hältst Ausschlüsse strikt ein und antwortest auf Deutsch nur mit gültigem JSON.',
          instruction: `Erstelle einen Ernährungsplan für ${days} Tag(e) ab ${day}. Antworte ausschließlich mit JSON in dieser Form: {"summary":"...","days":[{"day":"YYYY-MM-DD","training":"...","meals":[{"slot":"breakfast|lunch|dinner|snack","name":"...","kcal":123}]}]}`,
          payload: { day, days, exclusions, wish: prompt || undefined }
        })
        const parsed = parseJsonText(text)
        if (parsed && Array.isArray(parsed.days)) { setPlan(parsed); setText('') }
        else setText(text)
      } catch (e2) {
        setError(e2.code === 'no-device-key'
          ? 'Server nicht erreichbar und kein eigener API-Schlüssel auf diesem Handy hinterlegt (Einstellungen → Coach).'
          : (e2.message || e.message))
      }
    } finally { setBusy(false) }
  }
  const toShopping = async () => {
    const items = (plan?.shopping || []).map(i => ({ name: i.name, amount: i.amount, unit: i.unit }))
    if (!items.length) { setMsg('Der Plan enthält keine Einkaufsliste.'); return }
    try {
      await sendJson('nutrition/shopping/from-plan', 'POST', { week: day, items })
      setMsg(`${items.length} Zutaten auf der Einkaufsliste.`)
    } catch (e) { setError(e.message) }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>KI-Coach</h2>
      <div className="hh-sub">Ein abgestimmter Ernährungs- und Trainingsplan, mit deinen Ausschlüssen und deinem Ziel.</div></div></div>
    <label className="hh-field"><span>Wunsch (optional)</span>
      <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={2} placeholder="z. B. abwechslungsreich, viel Fisch, 20 Min Frühstück" /></label>
    <div className="hh-form-row">
      <label className="hh-field"><span>Zeitraum</span>
        <select value={days} onChange={e => setDays(Number(e.target.value))}>{[1, 3, 7, 14].map(d => <option key={d} value={d}>{d} Tag{d === 1 ? '' : 'e'}</option>)}</select></label>
      <button type="button" className="hh-btn primary" style={{ alignSelf: 'flex-end' }} disabled={busy} onClick={generate}>{busy ? 'Denkt…' : 'Plan erstellen'}</button>
    </div>
    {settings?.exclusions?.length > 0 && <div className="hh-note">Beachtet: {(settings.options.exclusions || []).filter(e => settings.exclusions.includes(e.id)).map(e => e.label).join(', ')}.</div>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {plan?.summary && <p className="hh-sf-coach-summary">{plan.summary}</p>}
    {plan?.days?.length > 0 && <div className="hh-sf-coach-days">
      {plan.days.map((d, i) => <div key={i} className="hh-sf-coach-day">
        <b>{d.day || `Tag ${i + 1}`}</b>
        {d.training && <small>{d.training}</small>}
        <ul>{...(d.meals || []).map((m, n) => <li key={n}><span>{slotLabel(m.slot)} · {m.name}</span><span>{fmt(m.kcal)} kcal</span></li>)}</ul>
      </div>)}
    </div>}
    {plan?.shopping?.length > 0 && <>
      <span className="hh-sf-calc-label" style={{ marginTop: 10 }}>Einkaufsliste</span>
      <ul className="hh-sf-ingredients">{(plan.shopping || []).map((i, n) => <li key={n}><span>{i.name}</span><span>{i.amount != null ? `${fmt(i.amount, 1)} ${i.unit || ''}` : ''}</span></li>)}</ul>
      <button type="button" className="hh-btn secondary" onClick={toShopping}>Alles auf die Einkaufsliste</button>
    </>}
    {plan?.notes?.length > 0 && <ul className="hh-notes">{plan.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    {text && <pre className="hh-preview">{text.slice(0, 4000)}</pre>}
    {msg && <p className="hh-note" role="status">{msg}</p>}
  </div>
}

/* --------------------------------------------------------------- the view */

export function StayFitView({ day, onDay, action = null }) {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [cacheInfo, setCacheInfo] = useState(null)
  const userId = useStore(s => s.user?.id)
  const [entry, setEntry] = useState(null)
  const [panel, setPanel] = useState('day')

  // A well-formed empty day: the whole view (gauge, meals, panels, medications)
  // renders from this alone, so offline never means blank or stuck on loading.
  const emptyViewSummary = useCallback(() => ({
    day,
    meals: [],
    totals: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
    settings: {},
    intake: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 },
    free: 0, trainingBonus: 0, bmr: 0, rest: 0, activity: 0, training: 0, consumption: 0,
    target: null, series: [], photoProof: null, proofMissing: false
  }), [day])
  const localViewSummary = useCallback(async () => {
    const store = await loadStayFitLocalFile()
    const meals = mealsForDay(store, day)
    if (!meals.length) return null
    const totals = mealTotalsForDay(store, day)
    return {
      ...emptyViewSummary(),
      meals: meals.map(m => ({ ...m, id: m.clientId })),
      totals,
      intake: { kcal: totals.kcal, protein_g: totals.protein_g, carbs_g: totals.carbs_g, fat_g: totals.fat_g, fiber_g: totals.fiber_g },
      _localSavedAt: Math.max(0, ...meals.map(m => m.updatedAt || 0)) || Date.now()
    }
  }, [day, emptyViewSummary])

  const load = useCallback(async () => {
    setError('')
    // The cached stand for this exact day shows instantly (synchronous read);
    // the server answer below still replaces it when it lands.
    const cached0 = readHealthCache()
    if (cached0?.nutrition?.day === day && cacheMatchesAccount(cached0, userId)) {
      setSummary(cached0.nutrition.summary)
      setCacheInfo({ savedAt: cached0.savedAt })
    }
    let settled = false
    // Slow or unreachable server: after a breath, show this phone's own stand
    // (local meals, else zeroes) instead of hanging on the loading line.
    const timer = setTimeout(async () => {
      if (settled) return
      const local = await localViewSummary().catch(() => null)
      if (settled) return
      if (local) {
        const { _localSavedAt, ...rest } = local
        setSummary(prev => prev ?? rest)
        setCacheInfo(prev => prev ?? { savedAt: _localSavedAt, local: true })
      } else {
        setSummary(prev => prev ?? emptyViewSummary())
        setCacheInfo(prev => prev ?? { savedAt: 0, empty: true })
      }
    }, 1200)
    try {
      const data = await getJson(`nutrition/summary?day=${day}`)
      if (!data || !Array.isArray(data.meals)) throw Object.assign(new Error('server unreachable'), { code: 'offline' })
      settled = true
      clearTimeout(timer)
      setSummary(data)
      setError('')
      setCacheInfo(null)
      writeHealthCache({ nutrition: { day, summary: data } })
    } catch (e) {
      settled = true
      clearTimeout(timer)
      // Offline: the cached summary for this exact day first …
      const cached = readHealthCache()
      if (cached?.nutrition?.day === day && cacheMatchesAccount(cached, userId)) {
        setSummary(cached.nutrition.summary)
        setCacheInfo({ savedAt: cached.savedAt })
        return
      }
      // … then the meals logged on this phone itself …
      const local = await localViewSummary().catch(() => null)
      if (local) {
        const { _localSavedAt, ...rest } = local
        setSummary(rest)
        setCacheInfo({ savedAt: _localSavedAt, local: true })
        return
      }
      // … and finally zeroes, so the complete card still renders offline.
      setSummary(prev => prev ?? emptyViewSummary())
      if (e.code === 'offline') {
        setCacheInfo({ savedAt: 0, empty: true })
      } else {
        setError(e.message)
        setCacheInfo(prev => prev ?? { savedAt: 0, empty: true })
      }
    }
  }, [day, userId, emptyViewSummary, localViewSummary])
  useEffect(() => { load() }, [load])

  // A widget deep link (/#/health-hub?sub=nutrition&action=add|scan): scan opens
  // the photo scanner panel at once, add opens the ingredient calculator.
  useEffect(() => {
    if (action === 'scan') setPanel('photo')
    else if (action === 'add') setEntry({ slot: 'lunch' })
  }, [action])

  const settings = summary?.settings || {}
  const totalKcal = Number(summary?.totals?.kcal) || 0
  const bySlot = useMemo(() => {
    const map = Object.fromEntries(SLOTS.map(s => [s.id, { kcal: 0, meals: [] }]))
    for (const m of summary?.meals || []) {
      const row = map[m.slot] || map.snack
      row.kcal += Number(m.kcal) || 0
      row.meals.push(m)
    }
    return map
  }, [summary])

  const removeMeal = async meal => {
    try {
      await sendJson(`nutrition/meals/${meal.id}`, 'DELETE', {})
      load()
    } catch (e) {
      // Offline: tombstone locally (clientId, or srv-<id> for a server meal) so the
      // entry disappears here now and Phase 4 can carry the deletion up.
      try {
        const store = await loadStayFitLocalFile()
        const key = meal.clientId || `srv-${meal.id}`
        await saveStayFitLocalFile(tombstoneEntry(store, 'meals', key, Date.now(),
          { day: meal.day || day, slot: meal.slot || 'lunch', name: meal.name || '', kcal: 0 }))
        load()
      } catch { setError(e.message) }
    }
  }

  const free = summary ? Math.round(summary.free) : 0
  const proof = summary?.photoProof

  return <div className="hh-sf">
    <div className="hh-health-head">
      <div className="hh-titleblock">
        <div className="hh-titleline"><h1>Stay Fit</h1><span className="hh-probadge">Huawei Health Pro</span></div>
        <div className="hh-statusline">{dayLabel(day)} · Kalorien, Makros und Trainingspuffer</div>
      </div>
      <div className="hh-head-actions">
        <button type="button" className="hh-iconbtn" aria-label="Voriger Tag" onClick={() => onDay?.(addDays(day, -1))}>‹</button>
        <button type="button" className="hh-iconbtn" aria-label="Nächster Tag" onClick={() => onDay?.(addDays(day, 1))}>›</button>
      </div>
    </div>

    {error && <div className="hh-error" role="alert">{error}</div>}
    {cacheInfo && <div className="hh-note" role="status">{cacheInfo.empty
      ? <>Offline · keine lokalen Daten vorhanden – verbinde dich mit dem Server oder lies Health Connect ein.</>
      : cacheInfo.local
        ? <>Offline · lokale Handy-Daten, Stand {fmtAgo(cacheInfo.savedAt)} – kein Server nötig, der Sync folgt automatisch.</>
        : <>Offline · zuletzt synchronisiert {fmtAgo(cacheInfo.savedAt)} – Daten vom Handy-Cache, Änderungen werden beim nächsten Sync übertragen.</>}</div>}
    {!summary && !error && <div className="hh-loading">Stay Fit laden…</div>}

    {summary && <>
      <StayFitBuffer day={day} onDay={onDay} fallbackSummary={summary} />

      <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Mahlzeiten</h2>
          <div className="hh-sub">{fmt(totalKcal)} kcal heute aus {summary.meals.length} Einträgen</div></div>
          <div className="hh-card-right"><button type="button" className="hh-link" onClick={() => setEntry({ slot: 'lunch' })}>+ Eintragen</button></div></div>
        <div className="hh-sf-meals">
          {SLOTS.map(s => <div key={s.id} className="hh-sf-meal">
            <div className="hh-sf-meal-head">
              <span><b>{s.icon} {s.label}</b><small>{fmt(bySlot[s.id]?.kcal)} kcal</small></span>
              <button type="button" className="hh-iconbtn" aria-label={`${s.label} hinzufügen`} onClick={() => setEntry({ slot: s.id })}>+</button>
            </div>
            {bySlot[s.id]?.meals.map(m => <div key={m.id} className="hh-sf-meal-row">
              <span>{m.name}</span>
              <span>{fmt(m.kcal)} kcal</span>
              <button type="button" className="hh-iconbtn" aria-label={`${m.name} löschen`} onClick={() => removeMeal(m)}>✕</button>
            </div>)}
          </div>)}
        </div>
      </div>

      <MedicationsSection refreshKey={day} />

      {(settings.strictMode || settings.photoProof) && <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Foto-Nachweis</h2>
          <div className="hh-sub">{settings.strictMode ? 'Strenger Abnehm-Modus: ' : ''}Ein Foto pro Tag hält dich ehrlich.</div></div></div>
        {proof ? <div className="hh-row"><span>Heute hinterlegt · {new Date(proof.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
          <a className="hh-link" href={proof.url} target="_blank" rel="noreferrer">Ansehen</a></div>
          : <PhotoProof day={day} onSaved={load} />}
      </div>}

      <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Diese Woche</h2><div className="hh-sub">Defizit, Aufnahme und Verbrauch von Mo bis So · Ziel-Linie inklusive</div></div></div>
        <HuaweiWeekCharts series={summary.series} targetKcal={summary.target?.kcal} />
      </div>

      <div className="hh-seg" role="tablist" aria-label="Bereich" style={{ marginTop: 4 }}>
        {[['day', 'Heute'], ['recipes', 'Rezepte'], ['photo', 'Foto-Scan'], ['coach', 'KI-Coach'], ['shopping', 'Einkauf']].map(([id, label]) =>
          <button key={id} type="button" role="tab" aria-selected={panel === id} className={'hh-seg-btn' + (panel === id ? ' on' : '')} onClick={() => setPanel(id)}>{label}</button>)}
      </div>

      {panel === 'recipes' && <RecipeBrowser day={day} settings={settings} onLogged={load} />}
      {panel === 'photo' && <PhotoScan day={day} onLogged={load} />}
      {panel === 'coach' && <AiCoach day={day} settings={settings} />}
      {panel === 'shopping' && <ShoppingList day={day} />}
      {panel === 'day' && <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Dein Tag</h2><div className="hh-sub">Ziel und Aufnahme, transparent gerechnet</div></div></div>
        <div className="hh-breakdown">
          <div><span>Grundumsatz</span><b>{fmt(summary.bmr)} kcal</b></div>
          <div><span>Ruhe + Alltag</span><b>{fmt(summary.rest)} kcal</b></div>
          <div><span>Aktivität (Huawei)</span><b>{fmt(summary.activity)} kcal</b></div>
          <div><span>openGym-Training</span><b>+{fmt(summary.training)} kcal</b></div>
          <div><span>Gesamtverbrauch</span><b>{fmt(summary.consumption)} kcal</b></div>
          <div><span>Kalorienziel</span><b>{fmt(summary.target?.kcal)} kcal</b></div>
          <div><span>Protein · KH · Fett</span><b>{fmt(summary.target?.protein_g)} · {fmt(summary.target?.carbs_g)} · {fmt(summary.target?.fat_g)} g</b></div>
        </div>
        <div className="hh-note">{summary.targetSource === 'custom'
          ? 'Dein eigenes Tagesziel aus den Ernährungseinstellungen wird verwendet.'
          : 'Das Ziel ist aus deinem Profil, Gewicht und Fokus berechnet. Eigene Ziele setzt du in Konto → Ernährung.'}</div>
      </div>}
    </>}

    {entry && <MealEntry day={day} slot={entry.slot} defaultKcal={entry.defaultKcal} onClose={() => setEntry(null)} onSaved={load} />}
  </div>
}

function PhotoProof({ day, onSaved }) {
  const fileRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const upload = async file => {
    if (!file) return
    setBusy(true); setError('')
    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
        reader.onerror = () => reject(new Error('Foto konnte nicht gelesen werden.'))
        reader.readAsDataURL(file)
      })
      await sendJson('nutrition/photo-proof', 'POST', { day, dataBase64, mime: file.type || 'image/jpeg' })
      onSaved?.()
    } catch (e) { setError(e.message) } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }
  return <>
    <input ref={fileRef} type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => upload(e.target.files?.[0])} />
    {busy && <div className="hh-note">Foto wird gespeichert…</div>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
  </>
}
