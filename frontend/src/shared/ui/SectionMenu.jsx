/* SectionMenu – wiederverwendbarer Menü-Baustein
 * Rendert exakt EINE Variante basierend auf getMenuStyle():
   'standard' → kompakte Tab-Leiste
   'tiles'    → Glas-Kacheln mit Glow (Desktop 3-spaltig, Handy < 640px kompakt)
 *
 * Nutzt ausschließlich Styles aus:
   – frontend/src/shared/styles/menu-styles.css
   – frontend/src/shared/styles/tokens.css
 */

import { getMenuStyle } from '../lib/menu-style.js'

export function SectionMenu({ items, onSelect }) {
  const menuStyle = getMenuStyle()

  // ---- Standard: kompakte Tab-Leiste ----
  if (menuStyle === 'standard') {
    return (
      <div className="hh-tabs" role="tablist" aria-label="Plan-Menü">
        {items.map((item, i) => (
          <button
            key={i}
            type="button"
            className="hh-tab"
            onClick={() => onSelect && onSelect(item.id)}
            aria-selected={item.active}
            aria-label={item.label}
          >
            <Icon name={item.icon} size="sm" />
            <span className="hh-tab-text">{item.label}</span>
          </button>
        ))}
      </div>
    )
  }

  // ---- Tiles: halbtransparente Glas-Kacheln mit Glow ----
  if (menuStyle === 'tiles') {
    return (
      <div className="plan-overview" role="grid" aria-label="Plan-Übersicht">
        {items.map((item, i) => (
          <div
            key={i}
            className="plan-tile"
            role="button"
            onClick={() => onSelect && onSelect(item.id)}
            aria-label={item.label}
            tabindex={0}
          >
            <div className="plan-tile-glow" />
            <Icon name={item.icon} size="lg" className="plan-tile-icon" />
            <div className="plan-tile-info">{item.info}</div>
          </div>
        ))}
        {/* Desktop: 3-spaltig, Handy < 640px wird via menu-styles.css behandelt */}
      </div>
    )
  }

  // Fallback – sollte nicht eintreten
  return null
}

/*– constant: Item-Format
{
  id:        string,       // eindeutige ID der Sektion
  label:     string,       // Anzeigetext (kurz!)
  icon:      string,       // Icon-Name für <Icon name="" />
  info?:     string,       // max. 1 kurze Infos-Zeile (Tiles)
  active?:   boolean,      // aktuell selektiert (Standard)
}–*/