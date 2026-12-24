// The six switchable glass themes (Health Hub Konto → App-Einstellungen → Design):
// 'standard' keeps the app's own light/dark design untouched; the other six put
// their id on documentElement as data-theme (and data-glass) and restyle the
// surfaces through the --glass-* variables in index.css. The choice is this
// device's own (localStorage), applied live by App.jsx on every boot and by the
// picker the moment it is tapped. The base light/dark choice underneath is kept
// in data-glass-base so switching back to Standard restores it exactly, accent
// inks included (they are computed against the base theme, see lib/accent.js).

export const GLASS_THEME_KEY = 'opengym-glass-theme'

export const GLASS_THEMES = [
  {
    id: 'standard', label: 'Standard', base: 'standard', meta: '#000000',
    hint: 'Aktuelles OpenGym-Design',
    gradient: 'linear-gradient(135deg,#2c2c2e,#0e0e10)'
  },
  {
    id: 'light-champagne', label: 'Champagner Gold', base: 'light', meta: '#e9e2d2',
    hint: 'Warme Hell-Glas · Milchglas',
    gradient: 'radial-gradient(120% 90% at 12% 0%,rgba(251,191,36,.5),transparent 55%),radial-gradient(120% 90% at 88% 8%,rgba(163,230,53,.35),transparent 55%),linear-gradient(160deg,#f3efe6,#e4dfd3 55%,#d4d3cf)'
  },
  {
    id: 'light-ice', label: 'Eisblau Glas', base: 'light', meta: '#dbe7f2',
    hint: 'Kühles Hell-Glas · Frost',
    gradient: 'radial-gradient(120% 90% at 12% 0%,rgba(56,189,248,.45),transparent 55%),radial-gradient(120% 90% at 88% 8%,rgba(129,140,248,.4),transparent 55%),linear-gradient(160deg,#edf5fc,#dce9f5 55%,#cfdbe8)'
  },
  {
    id: 'light-sage', label: 'Salbei Mint', base: 'light', meta: '#d9e9dd',
    hint: 'Natürliches Hell-Glas · Mint',
    gradient: 'radial-gradient(120% 90% at 12% 0%,rgba(52,211,153,.45),transparent 55%),radial-gradient(120% 90% at 88% 8%,rgba(163,230,53,.35),transparent 55%),linear-gradient(160deg,#eef6f1,#dbeae0 55%,#cbdbd0)'
  },
  {
    id: 'dark-neon', label: 'Neon Dark', base: 'dark', meta: '#070b0e',
    hint: 'Dunkelglas · Lime & Sky',
    gradient: 'radial-gradient(120% 90% at 12% 0%,rgba(163,230,53,.4),transparent 55%),radial-gradient(120% 90% at 88% 8%,rgba(56,189,248,.4),transparent 55%),linear-gradient(160deg,#0a1116,#070b0e 60%,#05080a)'
  },
  {
    id: 'dark-midnight', label: 'Midnight Ozean', base: 'dark', meta: '#0b1120',
    hint: 'Dunkelglas · Nachtblau',
    gradient: 'radial-gradient(120% 90% at 12% 0%,rgba(56,189,248,.45),transparent 55%),radial-gradient(120% 90% at 88% 8%,rgba(168,85,247,.4),transparent 55%),linear-gradient(160deg,#101a30,#0b1120 55%,#090e1a)'
  },
  {
    id: 'dark-obsidian', label: 'Obsidian Gold', base: 'dark', meta: '#161311',
    hint: 'Dunkelglas · Warme Goldtöne',
    gradient: 'radial-gradient(120% 90% at 12% 0%,rgba(251,191,36,.4),transparent 55%),radial-gradient(120% 90% at 88% 8%,rgba(244,63,94,.35),transparent 55%),linear-gradient(160deg,#1d1917,#161311 55%,#0c0a09)'
  }
]

export const glassThemeById = id => GLASS_THEMES.find(t => t.id === id) || null

const defaultStorage = () => {
  try { return globalThis.localStorage } catch { return null }
}

/** The stored glass choice, or null (Standard / nothing stored / junk). */
export function storedGlassTheme(storage = defaultStorage()) {
  try {
    const v = storage?.getItem(GLASS_THEME_KEY)
    return v && v !== 'standard' && glassThemeById(v) ? v : null
  } catch { return null }
}

/**
 * Puts a glass theme on an element (the document root): data-glass names it for
 * the CSS variables, data-theme carries the same id so the whole app follows.
 * The light/dark base underneath is remembered in data-glass-base; 'standard'
 * (or anything unknown) clears the glass attributes and restores that base.
 * Returns the applied theme definition or null.
 */
export function applyGlassTheme(el, id) {
  if (!el?.dataset) return null
  const t = id && id !== 'standard' ? glassThemeById(id) : null
  if (!t) {
    const base = el.dataset.glassBase
    delete el.dataset.glass
    delete el.dataset.glassBase
    if (base === 'light' || base === 'dark') el.dataset.theme = base
    return null
  }
  if (el.dataset.theme === 'light' || el.dataset.theme === 'dark') el.dataset.glassBase = el.dataset.theme
  else if (!el.dataset.glassBase) el.dataset.glassBase = t.base === 'light' ? 'light' : 'dark'
  el.dataset.glass = t.id
  el.dataset.theme = t.id
  return t
}

export const GLASS_THEME_EVENT = 'opengym-glass-theme-change'

/** Persists the choice on this device and applies it to the live page root. */
export function persistGlassTheme(id, storage = defaultStorage()) {
  try {
    if (!id || id === 'standard') storage?.removeItem(GLASS_THEME_KEY)
    else storage?.setItem(GLASS_THEME_KEY, id)
  } catch { /* private mode: the theme still applies until the next reload */ }
  const el = typeof document !== 'undefined' ? document.documentElement : null
  const applied = applyGlassTheme(el, id)
  // Other mounted pickers (Plan header, Konto → Design) follow the new choice at once.
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(GLASS_THEME_EVENT))
  return applied
}
