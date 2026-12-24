/* AccountView – schlanker Rahmen mit SectionMenu und 4 Tabs:
   Profil & Körperdaten · App-Einstellungen · Health-Einstellungen · Aktivitäten-Einstellungen
 *
 * Nutzt SectionMenu aus shared/ui und menu-style aus shared/lib.
 * Jeder Tab wurde in eigene Date ausgelagert (ProfileTab, AppSettingsTab, etc.).
 * Alle bestehenden API-Logik und Sync-Funktionen 100 % unverändert.
 */

import { useStore } from '../../store/useStore.js'
import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle, setMenuStyle } from '../../shared/lib/menu-style.js'

// --- Tabs-Steuerung (4 Tabs) ---

const accountSubtabs = [
  ['profil', 'Profil & Körperdaten'],
  ['app', 'App-Einstellungen'],
  ['health', 'Health-Einstellungen'],
  ['aktivitaeten', 'Aktivitäten-Einstellungen']
]

const [sub, setSub] = useState('profil')

// --- Render: Tabs (jeweils ausgelagerte Komponente) ---

{sub === 'profil' && <ProfileTab /> }
{sub === 'app' && <AppSettingsTab /> }
{sub === 'health' && <HealthSettingsTab /> }
{sub === 'aktivitaeten' && <ActivitySettingsTab /> }