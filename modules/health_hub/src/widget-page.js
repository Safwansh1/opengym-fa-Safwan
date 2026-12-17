/* The finished HTML widget page at GET /health-hub/widgets?range=week|month&token=...
 * It renders the same three dark widgets the Konto previews show (trainings heatmap,
 * Stay Fit gauge with its two quick actions, compact health box) as one self-contained
 * page a phone browser or a WebView widget can open directly, instead of raw JSON.
 * Pure string building over a phoneWidgetSummary result; nothing here reads the
 * database, so the page is covered by unit tests beside it. */

const LEVEL_COLORS = ['#23262d', '#3f6212', '#65a30d', '#a3e635']

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fmt = (value, digits = 0) => value == null || !Number.isFinite(Number(value))
  ? '–' : Number(value).toLocaleString('de-DE', { maximumFractionDigits: digits })
const sleepText = minutes => minutes == null ? '–'
  : `${Math.floor(Number(minutes) / 60)}h ${String(Math.round(Number(minutes) % 60)).padStart(2, '0')}m`
const tempText = value => value == null ? '–' : `${fmt(value, 1).replace('.', ',')} °C`

const CSS = `
body { margin: 0; background: #0b0d10; color: #e8ecdf; font-family: -apple-system, system-ui, "Segoe UI", Roboto, sans-serif; }
main { max-width: 430px; margin: 0 auto; padding: 14px 12px 24px; display: flex; flex-direction: column; gap: 12px; }
h1 { font-size: 18px; margin: 4px 2px 0; }
.range { display: flex; gap: 8px; align-items: center; }
.range a { color: #c6d4ae; text-decoration: none; border: 1px solid #2a3320; background: #141810; padding: 6px 12px; border-radius: 999px; font-size: 13px; }
.range a.on { background: #a3e635; color: #101216; font-weight: 700; border-color: #a3e635; }
.card { background: #101216; border: 1px solid #23262d; border-radius: 16px; padding: 14px; }
.card h2 { font-size: 15px; margin: 0 0 10px; }
.head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-weight: 700; margin-bottom: 10px; }
.sub { color: #9aa48f; font-size: 13px; }
.heat { display: grid; gap: 3px; margin-bottom: 8px; }
.heat.week { grid-template-columns: repeat(7, 1fr); }
.heat.month { grid-template-columns: repeat(10, 1fr); }
.cell { aspect-ratio: 1; border-radius: 4px; display: block; }
.gauge { display: block; margin: 0 auto; }
.gauge text { fill: #f2f5e6; font-size: 15px; font-weight: 700; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.actions a { color: #d9f99d; text-decoration: none; border: 1px solid #3a4726; background: #171a20; padding: 8px 14px; border-radius: 999px; font-size: 14px; }
.tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.tile { background: #171a20; border-radius: 10px; padding: 8px 6px; text-align: center; }
.tile .top { font-size: 10px; color: #9aa48f; }
.tile b { font-size: 15px; }
.link { color: #a3e635; font-size: 13px; text-decoration: none; }
.off { color: #9aa48f; font-size: 13px; margin: 0; }
footer { color: #6b7561; font-size: 12px; text-align: center; }
`

/**
 * The whole page as one HTML string. `summary` is a phoneWidgetSummary result,
 * `settings` the account's widget switches; `token` is echoed into the range
 * links so switching Woche/Monat stays on the same authorized page.
 */
export function renderWidgetPage({ summary, settings = {}, range = 'week', token = '' } = {}) {
  const month = range === 'month'
  const heat = Array.isArray(summary?.heatmap) ? summary.heatmap : []
  const sf = summary?.stayFit || {}
  const health = summary?.health || {}
  const arcLen = Math.PI * 34
  const arcPct = sf.burnKcal > 0 ? Math.min(1, Math.max(0, (sf.intakeKcal || 0) / sf.burnKcal)) : 0
  const qs = r => `?range=${r}${token ? `&amp;token=${esc(token)}` : ''}`
  const tile = (icon, label, value) => `<div class="tile"><div class="top">${icon} ${esc(label)}</div><b>${esc(value)}</b></div>`

  const trainingsCard = settings.trainings === false
    ? `<section class="card"><h2>🟩 Trainings-Aktivitäten</h2><p class="off">Widget ausgeschaltet (Konto → Handy-Widgets).</p></section>`
    : `<section class="card">
        <h2>🟩 Trainings-Aktivitäten</h2>
        <div class="head"><span>🔥 ${fmt(summary?.streakWeeks)} Wochen Serie</span><span>${fmt(summary?.trainings)} Trainings</span></div>
        <div class="heat ${month ? 'month' : 'week'}">${heat.map(d => `<span class="cell" style="background:${LEVEL_COLORS[d.level] || LEVEL_COLORS[0]}" title="${esc(d.date)} · ${fmt(d.trainings)}"></span>`).join('')}</div>
        <div class="sub">${month ? 'Monat (30 Tage)' : 'Woche (7 Tage)'} · dunkel bis Limettengrün nach Trainingsintensität</div>
        <div class="actions"><a href="/#/statistik?tab=gym">Statistik öffnen</a></div>
      </section>`

  const stayFitCard = settings.stayFit === false
    ? `<section class="card"><h2>🥗 Stay Fit · Ernährung</h2><p class="off">Widget ausgeschaltet (Konto → Handy-Widgets).</p></section>`
    : `<section class="card">
        <h2>🥗 Stay Fit · Ernährung</h2>
        <svg class="gauge" viewBox="0 0 84 50" width="170" role="img" aria-label="Defizit ${fmt(sf.deficitKcal)} kcal">
          <path d="M8 46 A34 34 0 0 1 76 46" fill="none" stroke="#23262d" stroke-width="7" stroke-linecap="round"/>
          <path d="M8 46 A34 34 0 0 1 76 46" fill="none" stroke="#a3e635" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(arcLen * arcPct).toFixed(1)} ${arcLen.toFixed(1)}"/>
          <text x="42" y="40" text-anchor="middle">${fmt(sf.deficitKcal)}</text>
        </svg>
        <div class="sub" style="text-align:center">Defizit (kcal) · Aufnahme ${fmt(sf.intakeKcal)} kcal · Verbrauch ${fmt(sf.burnKcal)} kcal${sf.targetKcal != null ? ` · Ziel ${fmt(sf.targetKcal)} kcal` : ''} · Protein ${fmt(sf.proteinG, 1)} g</div>
        <div class="actions">
          <a href="/#/health-hub?sub=nutrition&amp;action=add">+ Essen</a>
          <a href="/#/health-hub?sub=nutrition&amp;action=scan">📷 Foto-Scan</a>
        </div>
      </section>`

  const healthCard = settings.health === false
    ? `<section class="card"><h2>❤️ Health Kompakt-Box</h2><p class="off">Widget ausgeschaltet (Konto → Handy-Widgets).</p></section>`
    : `<section class="card">
        <h2>❤️ Health Kompakt-Box</h2>
        <div class="tiles">
          ${tile('❤️', 'Herzfrequenz', health.heartRateBpm == null ? '–' : `${fmt(health.heartRateBpm)} bpm`)}
          ${tile('🌙', 'Schlaf', sleepText(health.sleepMinutes))}
          ${tile('🫧', 'SpO₂', health.spo2Pct == null ? '–' : `${fmt(health.spo2Pct)} %`)}
          ${tile('🌡️', 'Hauttemperatur', tempText(health.skinTempC))}
          ${settings.extraWeight ? tile('⚖️', 'Gewicht', health.weightKg == null ? '–' : `${fmt(health.weightKg, 1)} kg`) : ''}
          ${settings.extraStress ? tile('😌', 'Stress', health.stressScore == null ? '–' : fmt(health.stressScore)) : ''}
        </div>
        <div class="actions"><a href="/#/health-hub">Health Hub öffnen</a></div>
      </section>`

  const generated = summary?.generatedAt
    ? new Date(summary.generatedAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : ''

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>openGym Widgets</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <h1>openGym Widgets</h1>
  <nav class="range">
    <a href="${qs('week')}"${month ? '' : ' class="on"'}>Woche (7 Tage)</a>
    <a href="${qs('month')}"${month ? ' class="on"' : ''}>Monat (30 Tage)</a>
  </nav>
  ${trainingsCard}
  ${stayFitCard}
  ${healthCard}
  <footer>Stand: ${esc(generated)} · openGym Health Hub</footer>
</main>
</body>
</html>
`
}
