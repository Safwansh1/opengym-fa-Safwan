/* The WHO BMI calculator and reference table.
 *
 * Used twice: in the first onboarding step and in Health Hub → Gewicht & Waage. It is the same
 * arithmetic the server's prognosis uses (weight / height²), only here it is live. The table is
 * deliberately collapsible, because the number and the healthy range are the answer and the
 * matrix is the reference.
 */
import { useEffect, useMemo, useState } from 'react'
import { bmiFor, whoStage, healthyWeightRange, bmiMatrix, ownCell, WHO_STAGES } from '../lib/bmi.js'

const fmt = (v, digits = 1) => (v == null || !Number.isFinite(Number(v))
  ? '-'
  : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const asNumber = v => (v === '' || v == null ? null : Number(String(v).replace(',', '.')))

export default function WhoBmi({
  heightCm: seedHeight = '', weightKg: seedWeight = '', onChange, showInputs = true, defaultOpen = false
}) {
  const [height, setHeight] = useState(seedHeight ?? '')
  const [weight, setWeight] = useState(seedWeight ?? '')
  const [open, setOpen] = useState(defaultOpen)

  useEffect(() => { setHeight(seedHeight ?? '') }, [seedHeight])
  useEffect(() => { setWeight(seedWeight ?? '') }, [seedWeight])

  const set = patch => {
    if (patch.heightCm !== undefined) setHeight(patch.heightCm)
    if (patch.weightKg !== undefined) setWeight(patch.weightKg)
    onChange?.({
      heightCm: patch.heightCm !== undefined ? patch.heightCm : height,
      weightKg: patch.weightKg !== undefined ? patch.weightKg : weight
    })
  }

  const h = asNumber(height)
  const w = asNumber(weight)
  const bmi = bmiFor(w, h)
  const stage = whoStage(bmi)
  const range = healthyWeightRange(h)
  const matrix = useMemo(() => bmiMatrix(), [])
  const own = ownCell(h, w)

  return <div className="hh-bmi">
    {showInputs && <div className="hh-form-row">
      <label className="hh-field"><span>Größe (cm)</span>
        <input inputMode="decimal" value={height} onChange={e => set({ heightCm: e.target.value })} placeholder="z. B. 178" />
      </label>
      <label className="hh-field"><span>Gewicht (kg)</span>
        <input inputMode="decimal" value={weight} onChange={e => set({ weightKg: e.target.value })} placeholder="z. B. 80" />
      </label>
    </div>}

    <div className="hh-bmi-result" aria-live="polite">
      <div>
        <span>Dein BMI</span>
        <b style={{ color: stage?.color || 'var(--label)' }}>{fmt(bmi)}</b>
      </div>
      <div>
        <span>WHO-Einordnung</span>
        <b style={{ color: stage?.color || 'var(--label)' }}>{stage?.label || '-'}</b>
      </div>
      <div>
        <span>Normalgewicht bei {fmt(h, 0)} cm</span>
        <b>{range ? `${fmt(range.minKg)} – ${fmt(range.maxKg)} kg` : '-'}</b>
      </div>
    </div>

    <div className="hh-bmi-legend" aria-hidden="true">
      {WHO_STAGES.map(s => <span key={s.id}><i style={{ background: s.color }} />{s.short}</span>)}
    </div>

    <button type="button" className="hh-link hh-bmi-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
      {open ? 'WHO-Tabelle schließen' : 'WHO-Tabelle 1,50 – 2,00 m · 45 – 130 kg anzeigen'}
    </button>

    {open && <div className="hh-bmi-tablewrap">
      <table className="hh-bmi-table" aria-label="WHO BMI-Tabelle nach Größe und Gewicht">
        <thead>
          <tr>
            <th scope="col">Größe</th>
            {matrix.weights.map(weight => <th key={weight} scope="col">{fmt(weight, 0)}</th>)}
          </tr>
        </thead>
        <tbody>
          {matrix.rows.map(row => <tr key={row.height} className={own && row.height === own.height ? 'own' : ''}>
            <th scope="row">{fmt(row.height, 0)} cm</th>
            {row.cells.map(cell => <td key={cell.weight}
              className={own && row.height === own.height && cell.weight === own.weight ? 'pick' : ''}
              style={{ background: cell.stage?.tint }}
              aria-label={`${fmt(row.height, 0)} cm, ${fmt(cell.weight, 0)} kg: BMI ${fmt(cell.bmi)}, ${cell.stage?.short || ''}`}
              title={`${fmt(row.height, 0)} cm · ${fmt(cell.weight, 0)} kg: BMI ${fmt(cell.bmi)} (${cell.stage?.short || '-'})`} />)}
          </tr>)}
        </tbody>
      </table>
    </div>}
    <p className="hh-note">WHO-Klassifikation für Erwachsene. Die Tabelle ist ein Orientierungsraster, kein Urteil: Muskelmasse, Alter und Herkunft verschieben die Einordnung. Spalten in 5-kg-Schritten, deine Zelle ist markiert.</p>
  </div>
}
