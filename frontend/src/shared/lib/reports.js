/* reports.js – Gemeinsame Bericht-Funktionen (DRY)
 * Wird von ReportChart und DataTable sowie Start/Stats-Komponenten genutzt.
 */

export function buildPeriodReport(data, period) {
  if (!data?.length) return { period, values: [], total: 0, average: 0 }

  let values = []
  let total = 0

  switch (period) {
    case 'day':
      values = data.map(d => d.value ?? 0)
      total = values.reduce((sum, v) => sum + v, 0)
      break
    case 'week':
      // Woche zusammenfassen (7 Tage pro Woche)
      const weekly = {}
      data.forEach(d => {
        const day = d.day ?? 0
        const w = Math.floor((day - 1) / 7) + 1
        if (!weekly[w]) weekly[w] = 0
        weekly[w] += d.value ?? 0
      })
      values = Object.values(weekly).map(v => v ?? 0)
      total = values.reduce((sum, v) => sum + v, 0)
      break
    case 'month':
      // Monat zusammenfassen (vereinfacht: alle Werte addieren)
      values = data.map(d => d.value ?? 0)
      total = values.reduce((sum, v) => sum + v, 0)
      break
    case 'year':
      values = data.map(d => d.value ?? 0)
      total = values.reduce((sum, v) => sum + v, 0)
      break
  }

  const average = total / values.length || 0
  return { period, values, total, average }
}

export function formatPeriodLabel(period, dateValue) {
  const date = new Date(dateValue)
  switch (period) {
    case 'day':
      return `${date.getDate().toString().padStart(2, '0')}.${(date.getMonth() + 1).toString().padStart(2, '0')}.${date.getFullYear()}`
    case 'week':
      return `KW ${date.getWeek()} ${date.getFullYear()}`
    case 'month':
      return `${date.toLocaleString('de-DE', { month: 'long' })} ${date.getFullYear()}`
    case 'year':
      return date.getFullYear().toString()
  }
}

export function calculateAverage(values) {
  if (!values?.length) return 0
  return values.reduce((sum, v) => sum + (v ?? 0), 0) / values.length
}

export function formatNumberWithUnit(value, unit) {
  if (value == null) return '--'
  const num = Number(value)
  if (isNaN(num)) return '--'
  return `${num} ${unit}`
}