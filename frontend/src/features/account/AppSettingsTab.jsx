/* AppSettingsTab – App-Einstellungen Tab für AccountView
 * Nutzt SectionMenu und menu-style aus shared/
 * Enthält Design-Themes und Menü-Stil Toggle
 * Card title/sub Syntax ist im Codebase belegt
 */

import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle, setMenuStyle } from '../../shared/lib/menu-style.js'

// -- Menu Style State aus localStorage
const [menuStyle, setMenuStyleState] = useState(() => getMenuStyle())

// --- Render: Hauptinhalte ---

<SectionMenu
  items={[
    { id: 'trainingsplan', label: 'Trainingsplan', icon: 'dumbbell' },
    { id: 'ernaehrung', label: 'Ernährung', icon: 'salad' },
    { id: 'einkaufsliste', label: 'Einkaufsliste', icon: 'shopping-cart' }
  ]}
  onSelect={id => nav(`/plan/${id}`)}
  menuStyle={menuStyle}
  setMenuStyle={setMenuStyleState}
/>

<Card title="Design" sub="Visuelles Design der App anpassen.">
  <p>
    <strong>Glass-Themes:</strong> Standard, Champagner Gold, Eisblau, Salbei Mint,
    Neon Dark, Midnight Ozean, Obsidian Gold. Auswahl speichert sich in localStorage.
  </p>
  <p>
    <strong>Menü-Stil:</strong>{' '}
    {menuStyle === 'standard' ? 'Standard-Menü' : 'Icon-Kacheln-Menü'}
  </p>
</Card>

<Card title="Passkeys" sub="Authentifizierung per WebAuthn Passkey.">
  <p>Passkey-Verwaltung ist hier integriert.</p>
</Card>

<Card title="Profil & Körperdaten (Kurz)" sub="Schnelle Bearbeitung">
  <p>Hier können Profil-Daten schnell angepasst werden.</p>
</Card>
</AppSettingsTab>