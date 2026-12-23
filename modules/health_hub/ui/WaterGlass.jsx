/* The water card on Today: a progress ring with the exact amount, the big glass
 * that fills by 250 ml per tap, and the row of small glasses (goal / 250 ml each).
 * Purely presentational — the parent owns the millilitres and the saving. */
import { useId } from 'react'
import './WaterGlass.css'

export default function WaterGlass({ ml = 0, goalMl = 2000, onAdd }) {
  const gid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const goal = Number(goalMl) > 0 ? Number(goalMl) : 2000
  const amount = Math.max(0, Number(ml) || 0)
  const pct = Math.min(1, amount / goal)
  const glasses = Math.max(1, Math.round(goal / 250))
  const filled = Math.min(glasses, Math.floor(amount / 250))
  const R = 34
  const C = 2 * Math.PI * R
  return <section className="hh-watercard" id="hh-water-card" aria-label="Wasser trinken">
    <div className="hh-water-head">
      <span className="hh-water-title"><span aria-hidden="true">💧</span>Wasser trinken</span>
      <span className="hh-water-badge">{filled} / {glasses} Gläser</span>
    </div>
    <p className="hh-water-sub">Tippe auf das große Glas für +250 ml</p>
    <div className="hh-water-main">
      <div className="hh-water-ring" role="img" aria-label={`${Math.round(pct * 100)} Prozent, ${amount} von ${goal} ml`}>
        <svg viewBox="0 0 84 84">
          <circle cx="42" cy="42" r={R} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="7" />
          <circle cx="42" cy="42" r={R} fill="none" stroke="#38bdf8" strokeWidth="7" strokeLinecap="round"
            strokeDasharray={`${C * pct} ${C}`} transform="rotate(-90 42 42)" />
        </svg>
        <span className="hh-water-pct">{Math.round(pct * 100)}%</span>
        <span className="hh-water-ml">{amount.toLocaleString()} / {goal.toLocaleString()} ml</span>
      </div>
      <button type="button" className="hh-water-glassbtn" onClick={() => onAdd?.(250)}
        disabled={amount >= goal} aria-label="+250 ml Wasser hinzufügen">
        <svg viewBox="0 0 72 96" aria-hidden="true">
          <defs>
            <clipPath id={`wg${gid}`}>
              <path d="M14 12 L20 84 Q21 90 27 90 L45 90 Q51 90 52 84 L58 12 Z" />
            </clipPath>
          </defs>
          <g clipPath={`url(#wg${gid})`}>
            {pct > 0 && <path d={`M10 ${92 - pct * 76} Q24 ${86 - pct * 76} 36 ${91 - pct * 76} T62 ${92 - pct * 76} L62 92 L10 92 Z`} fill="#38bdf8" fillOpacity="0.85" />}
          </g>
          <path d="M14 12 L20 84 Q21 90 27 90 L45 90 Q51 90 52 84 L58 12 Z" fill="none" stroke="#7dd3fc" strokeWidth="3" strokeLinejoin="round" />
          <text x="36" y={52 + (1 - pct) * 6} textAnchor="middle" className="hh-water-glasstext">+250</text>
          <text x="36" y={66 + (1 - pct) * 6} textAnchor="middle" className="hh-water-glasstext small">ml</text>
        </svg>
      </button>
    </div>
    <div className="hh-water-minis" aria-hidden="true">
      {Array.from({ length: glasses }, (_, i) => <span key={i} className={'hh-water-mini' + (i < filled ? ' filled' : '')} />)}
    </div>
  </section>
}
