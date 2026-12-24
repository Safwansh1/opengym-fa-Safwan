/* StatsView – Rahmen mit SectionMenu und 2 Haupt-Sektionen (Health | Bewegung)
 * Nutzt SectionMenu aus ../../shared/ui/SectionMenu.jsx und menu-style aus ../../shared/lib/menu-style.js.
 * Alle relativen Imports sauber (kein ../..//-Doppel-Schrägstrich).
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle } from '../../shared/lib/menu-style.js'  // Korrigiert: ../../ (nicht ../..//)

const statsSubtabs = [
  ['health', 'Health'],
  ['movement', 'Bewegung']
]

const [sub, setSub] = useState('health')

// --- Render: Tabs ---

{sub === 'health' && <HealthStatsOverview />}
{sub === 'movement' && <MovementStatsOverview />}
</StatsView>