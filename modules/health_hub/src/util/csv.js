/* A small CSV reader. Health Sync writes comma, semicolon or tab separated files depending on the
 * locale, some fields quoted and some with line breaks inside quotes, so the split has to carry
 * its own state instead of using text.split(). */

function detectDelimiter(text) {
  const first = text.split(/\r?\n/).find(line => line.trim()) || ''
  const counts = [',', ';', '\t'].map(d => {
    let n = 0, quoted = false
    for (let i = 0; i < first.length; i++) {
      const ch = first[i]
      if (ch === '"') quoted = !quoted
      else if (!quoted && ch === d) n++
    }
    return { d, n }
  })
  counts.sort((a, b) => b.n - a.n)
  return counts[0].n > 0 ? counts[0].d : ','
}

function rowsOf(text, delimiter) {
  const rows = []
  let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ }
        else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"') { quoted = true; continue }
    if (ch === delimiter) { row.push(field); field = ''; continue }
    if (ch === '\r') continue
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue }
    field += ch
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(c => String(c).trim() !== ''))
}

/** Lowercase, strip accents and punctuation: "Ruhepuls (bpm)" -> "ruhepulsbpm". */
export function normKey(s) {
  return String(s ?? '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

export function parseCsv(text) {
  const clean = String(text ?? '').replace(/^\uFEFF/, '')
  const delimiter = detectDelimiter(clean)
  const rows = rowsOf(clean, delimiter)
  if (!rows.length) return { delimiter, header: [], keys: [], rows: [] }
  const header = rows[0].map(h => String(h).trim())
  const keys = header.map(normKey)
  const out = []
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i]
    const byKey = {}
    const raw = {}
    for (let c = 0; c < keys.length; c++) {
      const key = keys[c]
      if (!key) continue
      const value = String(cells[c] ?? '').trim()
      raw[header[c]] = value
      if (byKey[key] === undefined || byKey[key] === '') byKey[key] = value
    }
    if (Object.values(byKey).some(v => v !== '')) out.push({ index: i, byKey, raw })
  }
  return { delimiter, header, keys, rows: out }
}

/** The first column matching any alias: exact first, then a longer substring. */
export function findColumn(keys, aliases) {
  for (const alias of aliases) {
    const exact = keys.indexOf(normKey(alias))
    if (exact >= 0) return exact
  }
  for (const alias of aliases) {
    const a = normKey(alias)
    if (a.length < 5) continue
    const at = keys.findIndex(k => k.includes(a))
    if (at >= 0) return at
  }
  return -1
}

/** Case/space tolerant number: "1 234,5" and "1,234.5" both work. */
export function toNumber(value) {
  if (value == null) return null
  let s = String(value).trim().replace(/\u00a0|\u202f/g, ' ')
  if (!s) return null
  s = s.replace(/[^0-9.,+\-eE]/g, '')
  if (!s) return null
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
    else s = s.replace(/,/g, '')
  } else if (lastComma >= 0) {
    const decimals = s.length - lastComma - 1
    if (decimals > 0 && decimals <= 2) s = s.replace(',', '.')
    else s = s.replace(/,/g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
