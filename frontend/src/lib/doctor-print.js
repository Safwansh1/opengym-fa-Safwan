// The doctor-appointment printout (one page, for the practice visit): the last 7/14/30 days of
// illness days and symptoms, the medications active in that window, and the vital averages
// (sleep, resting/average heart rate, SpO2, steps) from the Health Hub. Pure HTML building
// here (the summary arrives from GET /health-hub/api/doctor-summary); the page shell and the
// printing are lib/print-doc.js, like every other printout.
import { esc, printShell, printDocument, paperDate } from './print-doc.js'
import { t } from './i18n-core.js'
import { fmtNum } from './format.js'

const DOCTOR_CSS = `
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6pt; }
  .card { border: 1px solid var(--rule); border-radius: 6pt; padding: 5pt 8pt; min-width: 0; }
  .c-l { font-size: 7pt; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); font-weight: 700; }
  .c-v { font-size: 13pt; font-weight: 700; letter-spacing: -.01em; margin-top: 1pt; white-space: nowrap; }
  .c-v small { font-size: 8pt; font-weight: 500; color: var(--muted); margin-inline-start: 2pt; }
  .sect-h { font-size: 10pt; font-weight: 700; margin: 7pt 0 2pt; }
  .sect-h.keep-next { break-after: avoid; page-break-after: avoid; }
  .row-line { font-size: 8pt; padding: 1.5pt 0; border-bottom: 1px solid var(--rule); break-inside: avoid; }
  .row-line small { display: block; font-size: 8pt; color: var(--muted); }
  .empty { font-size: 9pt; color: var(--muted); padding: 3pt 0; }
`

const num = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const heartText = v => { const n = num(v); return n == null ? '–' : `${fmtNum(Math.round(n))} <small>bpm</small>` }
const spo2Text = v => { const n = num(v); return n == null ? '–' : `${fmtNum(Math.round(n * 10) / 10)} <small>%</small>` }
const stepsText = v => { const n = num(v); return n == null ? '–' : fmtNum(Math.round(n)) }
const sleepText = minutes => {
  const n = num(minutes)
  if (n == null || n <= 0) return '–'
  const h = Math.floor(n / 60), m = Math.round(n - h * 60)
  return h > 0 ? `${fmtNum(h)} <small>h</small> ${fmtNum(m)} <small>min</small>` : `${fmtNum(m)} <small>min</small>`
}
const freqLabel = f => ({ daily: t('daily'), weekly: t('weekly'), monthly: t('monthly'), as_needed: t('as needed') }[f] || String(f || ''))
const periodText = (m, to) => [m.start_day ? paperDate(m.start_day) : '', m.end_day ? paperDate(m.end_day) : paperDate(to)]
  .filter(Boolean).join(' – ')

const card = (label, value) => `<div class="card"><div class="c-l">${esc(label)}</div><div class="c-v">${value}</div></div>`

/** The one-page doctor summary as a full print HTML page (printShell). */
export function doctorPrintHtml(summary = {}, { owner = '', date = summary.to || '' } = {}) {
  const v = summary.vitals || {}
  const cards = [
    card(t('Sleep'), sleepText(v.sleepAvgMin)),
    card(t('Resting heart rate'), heartText(v.restingHrAvg)),
    card(t('Heart rate'), heartText(v.hrAvg)),
    card('SpO2', spo2Text(v.spo2Avg)),
    card(t('Steps'), stepsText(v.stepsAvg)),
    card(t('Days with data'), v.daysWithData != null ? fmtNum(v.daysWithData) : '–')
  ].join('')
  const meds = (summary.medications || []).map(m => {
    const bits = [m.dose, m.schedule, freqLabel(m.frequency), periodText(m, summary.to)].filter(Boolean)
    return `<div class="row-line"><b>${esc(m.name)}</b>${bits.length ? ' · ' + esc(bits.join(' · ')) : ''}`
      + `${m.notes ? `<small>${esc(m.notes)}</small>` : ''}</div>`
  }).join('')
  const illness = (summary.illness || []).map(d => {
    const bits = [...(d.symptoms || []), d.cause, d.meds].filter(Boolean)
    return `<div class="row-line"><b>${esc(paperDate(d.day))}</b>${bits.length ? ' · ' + esc(bits.join(' · ')) : ''}`
      + `${d.notes ? `<small>${esc(d.notes)}</small>` : ''}</div>`
  }).join('')
  const body = `<section class="keep"><div class="sect-h">${esc(t('Vitals (average)'))}</div><div class="cards">${cards}</div></section>`
    // The two lists may break across pages (a dense month otherwise jumps as one block):
    // each row stays whole, the heading with the first row via .keep-next in PRINT_CSS.
    + `<section><div class="sect-h keep-next">${esc(t('Medications'))}</div>`
    + (meds || `<div class="empty">${esc(t('No medications recorded.'))}</div>`) + `</section>`
    + `<section><div class="sect-h keep-next">${esc(t('Illness days'))}</div>`
    + (illness || `<div class="empty">${esc(t('No illness days in this period.'))}</div>`) + `</section>`
  const facts = [`${paperDate(summary.from)} – ${paperDate(summary.to)}`, `${summary.days || ''} ${t('days')}`.trim()]
  return printShell({
    title: t('Doctor summary'), facts, owner, date,
    body, css: DOCTOR_CSS
  })
}

/** Print the doctor summary (see printDocument): dialog on web, print sheet on the phone. */
export function printDoctorSummary(summary, opts = {}) {
  return printDocument(doctorPrintHtml(summary, opts), t('Doctor summary'))
}
