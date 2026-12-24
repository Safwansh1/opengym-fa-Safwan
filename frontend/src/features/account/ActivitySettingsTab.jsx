/* ActivitySettingsTab – Aktivitäten-Einstellungen Tab für AccountView
 * Enthält Einstellungen für Aktivitäten und Tracking
 * Nutzt existente Components und State aus AccountView
 * Card title/sub Syntax ist im Codebase belegt
 */

import { useStore } from '../../store/useStore.js'
import { fmtAgo, isoOf } from '../../lib/format.js'

// --- Render: Aktivitäten-Einstellungen ---

<Card title="Aktivitäten-Einstellungen" sub="Einstellungen für Aktivitäten und Tracking.">
  <p>
    Hier finden Sie Einstellungen für die Aktivitäten-Verfolgung, die zuvor unter
    Health Hub → Aktivitäten verfügbar waren.
  </p>
  <div className="hh-settings-group">
    <div className="hh-setting">
      <span>Schritt-Ziel</span>
      <input
        type="number"
        step="100"
        value={goalForm.stepTarget ?? 10000}
        onChange={e =>
          setGoalForm({ ...goalForm, stepTarget: Number(e.target.value) })
        }
      />
    </div>
    <div className="hh-setting">
      <span>Aktivitäts-Tracking</span>
      {/* Placeholder für Aktivitäts-Logik */}
    </div>
    <div className="hh-setting">
      <span>Trainings-Erinnerung</span>
      {/* Placeholder für Erinnerung-Logik */}
    </div>
  </div>
</Card>
</ActivitySettingsTab>