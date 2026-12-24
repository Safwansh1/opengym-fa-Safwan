/* PlanView – schlanker Rahmen mit Header, SectionMenu und Tab-Wechsel
 * Nutzt SectionMenu aus shared/ui und getMenuStyle aus shared/lib.
 * MenuStyle 'standard' → kompakte Tab-Leiste, 'tiles' → Icon-Kacheln-Menü.
 * Nie doppelt: menuStyle steuert primär, beide Varianten immer im DOM.
 */

import { useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { SeasonDeco } from '../../components/Seasonal.jsx'
import { Button } from '../../components/ui.jsx'
import { Icon } from '../../components/Icon.jsx'
import { aiProgramSheet } from '../../components/AiProgramStudio.jsx'
import { scheduleModeOf } from '../../lib/rotation.js'
import { isOn } from '../../lib/modules.js'
import { coachAvailable } from '../../lib/coach.js'
import { DEMO } from '../../lib/demo.js'
import { MOBILE } from '../../lib/mobile.js'
import { SectionMenu } from '../../shared/ui/SectionMenu.jsx'
import { getMenuStyle } from '../../shared/lib/menu-style.js'
import { t } from '../../lib/i18n.js'

// State
const [planTab, setPlanTab] = useState('training')
const [view, setView] = useState('schedule')
const mode = scheduleModeOf(S)
const showCoach = isOn(S, 'coach') && coachAvailable(config, user, { demo: DEMO, mobile: MOBILE, coachMode })

// --- Header ---

<div className="hdr-plan">
  <SeasonDeco spot="header-bats" />
  <div>
    <h1>{t('Plan')}</h1>
    {/* Untertitel entfernt – Plan steht für sich selbst */}
    {/* <div className="sub">{mode === 'rotation' ? t('Your routines in a loop') : t('Your weekly routine')}</div> */}
  </div>
  <div className="hdr-actions">
    <button type="button" className="ai-pill" onClick={() => aiProgramSheet()}>✨ Plan mit KI erstellen / anpassen</button>
    {showCoach && <Button size="sm" variant="tinted" icon="sparkles" onClick={() => nav('/coach')}>{t('Coach')}</Button>}
    <button className="iconbtn" data-tour="plan-menu" onClick={openMenu} aria-label={t('Plan options')} title={t('Plan options')}><Icon name="share" /></button>
  </div>
</div>

// --- SectionMenu + Tab-Wechsel ---

<SectionMenu
  items={[
    { id: 'training', label: '🏋️ Trainingsplan', icon: 'dumbbell' },
    { id: 'nutrition', label: '🥗 Rezepte', icon: 'salad' },
    { id: 'shopping', label: 'Rezeptliste', icon: 'shopping-cart' }
  ]}
  onSelect={id => setPlanTab(id)}
  menuStyle={getMenuStyle()}
/>

// --- Tab-Inhalte ---

{planTab === 'training' && <TrainingPlanTab />}
{planTab === 'nutrition' && <NutritionTab />}
{planTab === 'shopping' && <ShoppingListTab />}
</div>
</PlanView>