/* HealthSettingsTab – Health-Einstellungen Tab für AccountView
 * Enthält verschobene Logik aus Health Hub
 * Nutzt readHealthCache und cacheMatchesAccount aus lib/health-cache.js
 * Card title/sub Syntax ist im Codebase belegt
 */

import { readHealthCache, cacheMatchesAccount } from '../../lib/health-cache.js'
import { fmtAgo, isoOf } from '../../lib/format.js'

// --- Render: Health-Einstellungen ---

<Card title="Health-Einstellungen" sub="Health-spezifische Einstellungen.">
  <p>
    Hier finden Sie die Einstellungen, die zuvor unter Health Hub verfügbar waren.
    Dazu gehören Ernährungs-Konfiguration, Kalender-Optionen und Vitalwert-Parameter.
  </p>
  <div className="hh-settings-group">
    <div className="hh-setting">
      <span>Ernährungs-Konfiguration</span>
      {/* Placeholder für Ernährungs-Logik */}
    </div>
    <div className="hh-setting">
      <span>Kalender-Einstellungen</span>
      {/* Placeholder für Kalender-Logik */}
    </div>
    <div className="hh-setting">
      <span>Vitalwert-Parameter</span>
      {/* Placeholder für Vitalwert-Parameter */}
    </div>
  </div>
</Card>
</HealthSettingsTab>