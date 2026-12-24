/* The small six-colour glass theme switcher in Plan's header.
 * Standard keeps the app's own light/dark design; the six glass themes apply live
 * through lib/glass-theme.js and stay in sync with Konto → App-Einstellungen → Design. */
import { useEffect, useState } from 'react'
import { GLASS_THEMES, GLASS_THEME_EVENT, persistGlassTheme, storedGlassTheme } from '../lib/glass-theme.js'

export default function PlanThemeSwitcher() {
  const [active, setActive] = useState(() => storedGlassTheme() || 'standard')
  useEffect(() => {
    const sync = () => setActive(storedGlassTheme() || 'standard')
    window.addEventListener('storage', sync)
    window.addEventListener(GLASS_THEME_EVENT, sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener(GLASS_THEME_EVENT, sync)
    }
  }, [])
  const pick = id => {
    persistGlassTheme(id)
    setActive(id)
  }
  return <div className="plan-theme-switcher" role="group" aria-label="Design wählen">
    {GLASS_THEMES.map(theme => <button key={theme.id} type="button"
      className={'plan-theme-dot' + (active === theme.id ? ' on' : '')}
      data-theme-id={theme.id} title={theme.label} aria-label={theme.label}
      aria-pressed={active === theme.id}
      style={{ background: theme.gradient }}
      onClick={() => pick(theme.id)} />)}
  </div>
}
