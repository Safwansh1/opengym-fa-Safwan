// The glass themes (lib/glass-theme.js): the stored choice, the data-theme
// the picker puts on the page root, and the way back to Standard.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { GLASS_THEMES, GLASS_THEME_KEY, applyGlassTheme, glassThemeById, storedGlassTheme } from './glass-theme.js'

const fakeStorage = (v = null) => ({
  v,
  getItem () { return this.v },
  setItem (k, val) { this.v = val },
  removeItem () { this.v = null },
})

describe('glass themes', () => {
  it('offers Standard plus the six glass themes with their bases', () => {
    expect(GLASS_THEMES.map(t => t.id)).toEqual([
      'standard', 'light-champagne', 'light-ice', 'light-sage',
      'dark-neon', 'dark-midnight', 'dark-obsidian'
    ])
    expect(glassThemeById('light-ice').base).toBe('light')
    expect(glassThemeById('dark-neon').base).toBe('dark')
    expect(glassThemeById('nope')).toBeNull()
  })

  it('reads only a known stored choice', () => {
    expect(storedGlassTheme(fakeStorage('dark-neon'))).toBe('dark-neon')
    expect(storedGlassTheme(fakeStorage('standard'))).toBeNull()
    expect(storedGlassTheme(fakeStorage('junk'))).toBeNull()
    expect(storedGlassTheme(fakeStorage(null))).toBeNull()
    expect(storedGlassTheme(null)).toBeNull()
  })

  it('puts the glass id on data-theme and restores the base for Standard', () => {
    const el = { dataset: { theme: 'light' } }
    const applied = applyGlassTheme(el, 'light-champagne')
    expect(applied.id).toBe('light-champagne')
    expect(el.dataset.theme).toBe('light-champagne')
    expect(el.dataset.glass).toBe('light-champagne')
    expect(el.dataset.glassBase).toBe('light')
    expect(applyGlassTheme(el, 'standard')).toBeNull()
    expect(el.dataset.theme).toBe('light')
    expect(el.dataset.glass).toBeUndefined()
    expect(el.dataset.glassBase).toBeUndefined()
  })

  it('keeps the first base when switching between glass themes', () => {
    const el = { dataset: { theme: 'dark' } }
    applyGlassTheme(el, 'dark-neon')
    applyGlassTheme(el, 'light-ice')
    expect(el.dataset.glassBase).toBe('dark')
    applyGlassTheme(el, 'standard')
    expect(el.dataset.theme).toBe('dark')
  })
})

describe('glass theme styles', () => {
  const indexCss = readFileSync(fileURLToPath(new URL('../index.css', import.meta.url)), 'utf8')
  const hubCss = readFileSync(fileURLToPath(new URL('../../../modules/health_hub/ui/health-hub.css', import.meta.url)), 'utf8')

  it('defines every glass theme with its page gradient stops', () => {
    for (const [id, stops] of [
      ['light-champagne', ['#f3efe6', '#e4dfd3', '#d4d3cf', '251,191,36']],
      ['light-ice', ['#edf5fc', '#dce9f5', '#cfdbe8', '56,189,248', '129,140,248']],
      ['light-sage', ['#eef6f1', '#dbeae0', '52,211,153']],
      ['dark-neon', ['#070b0e', 'rgba(12,18,28,.62)', '163,230,53']],
      ['dark-midnight', ['#0b1120', '#090e1a', '168,85,247']],
      ['dark-obsidian', ['#161311', '#0c0a09', '251,191,36', '244,63,94']],
    ]) {
      const rule = indexCss.slice(indexCss.indexOf(`:root[data-glass="${id}"]`))
      const block = rule.slice(0, rule.indexOf('}'))
      for (const stop of stops) expect(block, `${id} ${stop}`).toContain(stop)
    }
    expect(GLASS_THEME_KEY).toBe('opengym-glass-theme')
  })

  it('carries the unified hover/touch motion in the hub and the tab bar', () => {
    for (const needle of [
      'cubic-bezier(0.22,1,0.36,1)', 'scale(1.03) translateY(-2px)',
      'scale(1.07) translateY(-2px)', 'scale(.96)', 'z-index: 20'
    ]) {
      expect(hubCss, needle).toContain(needle)
    }
    expect(indexCss).toContain('#tabbar button:not(.start):hover{transform:scale(1.06) translateY(-2px);z-index:20}')
    expect(indexCss).toContain('#tabbar button:not(.start):active{transform:scale(.96)}')
  })

  it('contrast audit: no dark card fill survives without the glass variable', () => {
    const waterCss = readFileSync(fileURLToPath(new URL('../../../modules/health_hub/ui/WaterGlass.css', import.meta.url)), 'utf8')
    const sfCss = readFileSync(fileURLToPath(new URL('../components/StayFitBuffer.css', import.meta.url)), 'utf8')
    const loopCss = readFileSync(fileURLToPath(new URL('../components/HealthLoop.css', import.meta.url)), 'utf8')
    // Every card fill that used to be a fixed dark rgba now goes through the
    // theme variable (the dark value survives only as the Standard fallback).
    const stripped = hubCss.replaceAll('var(--glass-card, rgba(22,27,34,.88))', '').replaceAll('var(--glass-card, rgba(22,27,34,.9))', '')
      .replaceAll('var(--glass-card, rgba(22,27,34,.92))', '').replaceAll('var(--glass-card, rgba(10,14,20,.92))', '')
    for (const line of stripped.split('\n')) {
      if (/background[^;]*rgba\(22,27,34/.test(line) || /background[^;]*rgba\(10,14,20/.test(line)) {
        expect(line, line.trim()).toContain('var(--glass-card')
      }
    }
    // Water card uses --surface fallback instead of hardcoded rgba bluish tint.
    expect(waterCss).toContain('background: var(--glass-card, var(--surface, #1c1c1e))')
    // Stay Fit card uses --surface fallback instead of hardcoded #141920.
    expect(sfCss).toContain('background: var(--glass-card, var(--surface, #1c1c1e))')
    // The undefined --label-1 token (white fallback on light glass) is gone.
    expect(loopCss).not.toContain('--label-1')
    expect(loopCss).toContain('.hl-ringnum { fill: var(--label);')
    // Week-check traffic lights and the status line have light-glass inks.
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-wday.due')
    expect(hubCss).toContain('#92400e')
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-statuspill')
  })

  it('contrast audit round 2: glass text tokens, konto scope, seg tail, widget previews', () => {
    const loopCss = readFileSync(fileURLToPath(new URL('../components/HealthLoop.css', import.meta.url)), 'utf8')
    expect(indexCss).toContain('--glass-text:#1f1b16')
    expect(indexCss).toContain('--glass-text:#0f172a')
    expect(indexCss).toContain('--glass-text:#f5f8fa')
    // The konto cards re-tint their labels from the glass text tokens, so every
    // konto subpage (Profil, KI, Einkaufsliste, Tagesablauf, Widgets) follows.
    expect(hubCss).toContain('--label: var(--glass-text, #f2f5fa)')
    expect(hubCss).not.toContain('.hh-konto .hh-card-title h2 { color: #fff; }')
    // Segmented controls restated after the dark rules: white glass thumb.
    expect(indexCss).toContain(':root[data-glass^="light-"] .seg-sel {\n  background: rgba(255,255,255,.88);')
    // Plan indoor rows wrap the times onto their own line.
    expect(indexCss).toContain('.plan-indoor-row { flex-wrap: wrap; align-items: flex-start; }')
    // Phone widget previews and breathing rhythms use theme ink, not fixed pale.
    expect(hubCss).toContain('background: var(--glass-card, #101216)')
    expect(hubCss).toContain('background: var(--glass-field, #171a20)')
    expect(hubCss).toContain('color: var(--label-2); border-radius: 999px; padding: 3px 9px;')
    // The Aktiv badge sits in-flow above the theme name, never over it.
    expect(hubCss).toContain('align-self: flex-start; order: -1; margin-bottom: 4px;')
    expect(loopCss).toContain('.hl-day.today .hl-daynum { color: var(--acc-ink);')
  })

  it('contrast audit round 3: empty ring tracks and selection boxes read on light glass', () => {
    const loopJsx = readFileSync(fileURLToPath(new URL('../components/HealthLoop.jsx', import.meta.url)), 'utf8')
    const tzJsx = readFileSync(fileURLToPath(new URL('../../../modules/health_hub/ui/Tagesziele.jsx', import.meta.url)), 'utf8')
    // Every glass theme carries a visible grey ring track.
    for (const [id, track] of [
      ['light-champagne', 'rgba(51,39,15,.15)'],
      ['light-ice', 'rgba(15,23,42,.12)'],
      ['light-sage', 'rgba(18,46,30,.14)'],
      ['dark-neon', 'rgba(255,255,255,.13)'],
      ['dark-midnight', 'rgba(255,255,255,.13)'],
      ['dark-obsidian', 'rgba(255,255,255,.13)'],
    ]) {
      const rule = indexCss.slice(indexCss.indexOf(`:root[data-glass="${id}"]`))
      expect(rule.slice(0, rule.indexOf('}')), id).toContain(`--ring-track:${track}`)
    }
    // Big and mini ring tracks carry the class that paints the token.
    expect(loopJsx).toContain('className="hl-ring-track"')
    expect(tzJsx).toContain('className="hh-ring-track"')
    expect(hubCss).toContain('.hh-ring-track { stroke: var(--ring-track, rgba(255,255,255,.1)); }')
    // Tagesziele bar track + tinted pill surfaces on light glass.
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-tzpillbar { background-color: var(--ring-track); }')
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-tzpill { background-color: rgba(15,23,42,.06); }')
    // Breathing design cards: theme ink, grey-sep edge, accent frame when active.
    expect(hubCss).toContain('color: var(--glass-text, #f2f5fa); border: 1px solid var(--glass-sep, rgba(255,255,255,.09));')
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-design { border-color: var(--glass-sep); }')
    // Widget tiles sit on a visible grey tint in light glass.
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-phone-tile {\n  background: rgba(15,23,42,.07); border-color: var(--glass-sep);\n}')
  })

  it('widget previews: soft gauge track, clipped tiles, white toggle knob', () => {
    const hubJsx = readFileSync(fileURLToPath(new URL('../../../modules/health_hub/ui/HealthHub.jsx', import.meta.url)), 'utf8')
    // The Stay Fit widget gauge track carries the ring-track class (soft grey),
    // not only its hardcoded dark presentation attribute.
    expect(hubJsx).toContain('<path d="M8 46 A34 34 0 0 1 76 46" className="hh-ring-track"')
    // Short tile labels + clipping keep long words inside their box.
    expect(hubJsx).toContain("tile('❤️', 'Herz',")
    expect(hubJsx).toContain("tile('🌡️', 'Hauttemp.',")
    expect(hubCss).toContain('min-width: 0; overflow: hidden; }')
    expect(hubCss).toContain('white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--glass-text-2, #9aa48f);')
    // Preview boxes step off the card; the on-toggle knob is white with shadow.
    expect(hubCss).toContain(':root[data-glass^="light-"] .hh-phone-widget {\n  background: rgba(15,23,42,.06); border-color: var(--glass-sep);')
    expect(hubCss).toContain(':root[data-glass^="dark-"] .hh-phone-widget {\n  background: rgba(0,0,0,.28); border-color: var(--glass-sep);')
    expect(hubCss).toContain('.hh-toggle.on span { transform: translateX(16px); background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.35); }')
  })

  it('universal hover pulse and the capped health-hub column', () => {
    expect(indexCss).toContain('@keyframes theme-hover-pulse')
    expect(indexCss).toContain('.card.tappable:hover,.tile.tappable:hover')
    expect(indexCss).toContain('animation: theme-hover-pulse 1.8s ease-in-out infinite')
    expect(indexCss).toContain('.btn:active,.chip:active,.seg button:active')
    expect(hubCss).toContain('width: 100%; max-width: 980px; margin-inline: auto;')
    expect(hubCss).toContain('@media (min-width: 768px) {\n  .health-hub { gap: 8px; }')
  })

  it('touch feedback: the tap glow animation exists and is wired to presses', () => {
    expect(indexCss).toContain('@keyframes theme-tap-glow')
    expect(indexCss).toContain('animation: theme-tap-glow .28s cubic-bezier(0.22,1,0.36,1)')
    expect(hubCss).toContain('animation: theme-tap-glow .28s cubic-bezier(0.22,1,0.36,1)')
    expect(hubCss).toContain('var(--glass-hover, rgba(163,230,53,.45))')
  })
})
