import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWidgetPage } from '../src/widget-page.js'

const SUMMARY = {
  range: 'week',
  day: '2026-12-17',
  generatedAt: '2026-12-17T10:00:00.000Z',
  streakWeeks: 4,
  trainings: 3,
  heatmap: [
    { date: '2026-12-11', level: 0, trainings: 0, trainingMin: 0 },
    { date: '2026-12-17', level: 3, trainings: 2, trainingMin: 75 }
  ],
  stayFit: { intakeKcal: 1800, burnKcal: 2400, deficitKcal: 600, targetKcal: 2200, proteinG: 140 },
  health: { heartRateBpm: 74, sleepMinutes: 405, spo2Pct: 98, skinTempC: 31.2, weightKg: 81.5, stressScore: 32 }
}
const SETTINGS = { trainings: true, stayFit: true, health: true, range: 'week', extraWeight: false, extraStress: false }

test('the HTML widget page renders all three dark widgets with their deep links', () => {
  const html = renderWidgetPage({ summary: SUMMARY, settings: SETTINGS, range: 'week', token: 'tok123' })
  assert.match(html, /^<!doctype html>/)
  assert.match(html, />Woche \(7 Tage\)</)
  assert.match(html, />Monat \(30 Tage\)</)
  // Trainings heatmap: streak line, count, the limettengruen top level.
  assert.match(html, /🔥 4 Wochen Serie/)
  assert.match(html, /3 Trainings/)
  assert.match(html, /#a3e635/)
  assert.ok(html.includes('/#/statistik?tab=gym'))
  // Stay Fit gauge and quick actions.
  assert.match(html, /Stay Fit/)
  assert.ok(html.includes('/#/health-hub?sub=nutrition&amp;action=add'))
  assert.ok(html.includes('/#/health-hub?sub=nutrition&amp;action=scan'))
  assert.match(html, /\+ Essen/)
  assert.match(html, /📷 Foto-Scan/)
  assert.match(html, /1\.800/)
  // Health box: the four values in phone format.
  assert.match(html, /Herzfrequenz/)
  assert.match(html, /74 bpm/)
  assert.match(html, /6h 45m/)
  assert.match(html, /98 %/)
  assert.match(html, /31,2 °C/)
  assert.ok(html.includes('/#/health-hub'))
})

test('the page honours the switches and the optional extra tiles', () => {
  const off = renderWidgetPage({ summary: SUMMARY, settings: { ...SETTINGS, trainings: false }, range: 'week', token: '' })
  assert.match(off, /Widget ausgeschaltet/)
  const extra = renderWidgetPage({ summary: SUMMARY, settings: { ...SETTINGS, extraWeight: true, extraStress: true }, range: 'month', token: '' })
  assert.match(extra, /81,5 kg/)
  assert.match(extra, /class="heat month"/)
})
