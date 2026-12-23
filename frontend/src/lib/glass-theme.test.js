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
})
