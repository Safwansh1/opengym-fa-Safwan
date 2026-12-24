/* StartView – schlanker Rahmen mit Header, ActivityRingsOverview, QuickReportsCard und Settings-Zahnrad
 * Nutzt SectionMenu aus shared/ui und menu-style aus shared/lib.
 * Bestehende Einstellungen-Verknüpfung bleibt erhalten.
 */

import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle } from '../../shared/lib/menu-style.js'
import { t } from '../../lib/i18n.js'
import { ActivityRingsOverview } from './ActivityRingsOverview.jsx'
import { QuickReportsCard } from './QuickReportsCard.jsx'

// State
const [view, setView] = useState('overview')
const [menuStyle, setMenuStyle] = useState(() => getMenuStyle())

// --- Header ---

<div className="hdr">
  <h1>{t('Start')}</h1>
  <div className="sub">Willkommen zurück – Ihre Übersicht</div>
</div>

// --- SectionMenu mit 3 Tabs ---

<SectionMenu
  items={[
    { id: 'overview', label: 'Übersicht', icon: 'dashboard' },
    { id: 'reports', label: 'Berichte', icon: 'chart' },
    { id: 'settings', label: 'Einstellungen', icon: 'settings' }
  ]}
  onSelect={id => setView(id)}
  menuStyle={menuStyle}
/>

// --- Tab-Inhalte ---

{view === 'overview' && <ActivityRingsOverview />}

// QuickReportsCard immer sichtbar unterhalb der Tabs, aber nur bei view='reports' aktiv
{view === 'reports' && <QuickReportsCard />}

// Settings erhalten bleiben – hier als Platzhalter, weiterleitung zur eigentlichen Settings-App
{view === 'settings' && (
  <div className="hh-settings-shortcut">
    <p>Einstellungen öffnen in der App:</p>
    <a className="hh-btn secondary hh-linkbtn" href="#/settings">Zur App-Einstellungen</a>
  </div>
)}
</StartView>