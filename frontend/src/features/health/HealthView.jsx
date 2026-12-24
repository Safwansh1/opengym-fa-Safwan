/* HealthView – Health Hub mit: Heute · Stay Fit · Atmen · Berichte · Aktivitäten
 *
 * Nutzt SectionMenu aus shared/ui und menu-style aus shared/lib.
 * Alle bestehenden API-Logik und Sync-Funktionen 100 % unverändert.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle } from '../../shared/lib/menu-style.js'
import { fmtAgo, isoOf } from '../../lib/format.js'
import { AvatarSection } from '../../components/Avatar.jsx'
import { TodayDash } from '../../components/TodayDash.jsx'
import { StayFit } from '../../components/StayFit.jsx'
import { VitalDetail } from '../../components/VitalDetail.jsx'
import { DayflowPanel } from '../../components/DayflowPanel.jsx'
import { Heatmap } from '../../components/Heatmap.jsx'
import { RuleOptions } from '../../components/StreakRule.jsx'
import { currentRule, setStreakRule } from '../../lib/recovery.js'
import { addDaysIso, weekdayOf, calendarWindowFor, calendarNote } from '../../lib/dayflow.js'

// -- Overview aus Health-Cache
const [overview, setOverview] = useState(() => {
  const c = readHealthCache()
  return c?.overview && cacheMatchesAccount(c, useStore.getState().user?.id) ? c.overview : null
})

// -- menuStyle State
const [menuStyle, setMenuStyleState] = useState(() => getMenuStyle())

// -- Energy & Metrics State (bereits existente Logik, unverändert)
const [energy, setEnergy] = useState(() => ({
  bmr: 0,
  activeKcal: 0,
  tdee: 0,
}))

const [metrics, setMetrics] = useState(() => ({
  weightKg: 0,
  heightCm: 180,
}))

// --- Hilfsfunktionen (identisch mit HealthHub, unverändert) ---

function rebuildDay(overview) {
  // Tagessummen-Recovery – identisch mit HealthHub
  if (!overview?.daily?.length) return {}
  const day = overview.daily[overview.daily.length - 1]
  return {
    kcal_in: day?.kcal_in ?? 0,
    protein_g: day?.protein_g ?? 0,
    carbs_g: day?.carbs_g ?? 0,
    fat_g: day?.fat_g ?? 0,
    weight_kg: day?.weight_kg ?? 0,
  }
}

// --- Tabs-Steuerung (5 Tabs: Heute/Stay Fit/Atmen/Berichte/Aktivitaeten) ---

const healthSubtabs = [
  ['heute', 'Heute'],
  ['stayfit', 'Stay Fit'],
  ['atmen', 'Atmen'],
  ['berichte', 'Berichte'],
  ['aktivitaeten', 'Aktivitäten']
]

const [healthSub, setHealthSub] = useState('heute')

// --- Render: Heute ---

{healthSub === 'heute' && (
  <TodayDash
    today={new Date()}
    overview={overview}
    energy={energy}
    metrics={metrics}
    onOpenManual={onOpenManual}
  />
)}

// --- Render: Stay Fit ---

{healthSub === 'stayfit' && (
  <StayFit
    today={new Date()}
    overview={overview}
    onSaveGoals={onSaveGoals}
    onOpenManual={onOpenManual}
  />
)}

// --- Render: Atmen ---

{healthSub === 'atmen' && (
  <VitalDetail
    today={new Date()}
    onOpenBreathing={onOpenBreathing}
    design={breathDesign}
    onDesign={onBreathDesign}
/>
)}

// --- Render: Berichte ---

{healthSub === 'berichte' && (
  <>
    <KalenderExport />
    <ZielAnalysis />
    <StatistikPanel energy={energy} metrics={metrics} />
  </>
)}

// --- Render: Aktivitäten ---

{healthSub === 'aktivitaeten' && (
  <DayflowPanel today={new Date()} />
)}