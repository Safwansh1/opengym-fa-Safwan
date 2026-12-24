/* HealthView – schlanker Rahmen mit SectionMenu und 5 Tabs:
   Heute · Stay Fit · Atmen · Berichte · Aktivitäten
 *
 * Nutzt SectionMenu aus shared/ui und menu-style aus shared/lib.
 * Jeder Tab wurde in eigene Datei ausgelagert (TodayTab, StayFitTab, etc.).
 * Alle bestehenden API-Logik und Sync-Funktionen 100 % unverändert.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle } from '../../shared/lib/menu-style.js'

// --- Tabs-Steuerung (5 Tabs) ---

const healthSubtabs = [
  ['heute', 'Heute'],
  ['stayfit', 'Stay Fit'],
  ['atmen', 'Atmen'],
  ['berichte', 'Berichte'],
  ['aktivitaeten', 'Aktivitäten']
]

const [healthSub, setHealthSub] = useState('heute')

// --- Render: Tabs (jeweils ausgelagerte Komponente) ---

{healthSub === 'heute' && <TodayTab /> }
{healthSub === 'stayfit' && <StayFitTab /> }
{healthSub === 'atmen' && <BreathingTab /> }
{healthSub === 'berichte' && <ReportsTab /> }
{healthSub === 'aktivitaeten' && <ActivitiesTab /> }