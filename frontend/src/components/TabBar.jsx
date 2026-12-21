import { useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { effectiveRoutineIds, effectiveRoutines } from '../lib/history.js'
import { todayISO } from '../lib/format.js'
import { dayApart, nextSessionIds } from '../lib/day-sessions.js'
import { t } from '../lib/i18n.js'
import { DEMO } from '../lib/demo.js'
import { offlineBuild, healthHubAvailable } from '../lib/build-caps.js'
import { MOBILE } from '../lib/mobile.js'
import { hasHealthCache } from '../lib/health-cache.js'
import Icon from './Icon.jsx'
import Elapsed from './Elapsed.jsx'
import { useUI } from '../store/useUI.js'
import { Button, Row } from './ui.jsx'
import { useConnectionTrouble } from './SyncBanner.jsx'
import { retapTab } from '../lib/scroll-top.js'
import { startOrPreview } from './StartSheets.jsx'
import { addIndoorRoutine, losGroups } from '../lib/indoor-routines.js'
import { glyphOf } from '../lib/glyphs.js'

// Module scope, not TabBar's render body. Declared inside it, `Tab` was a new function on every
// render, so React saw a different component type each time and threw the button away and built a
// fresh one — on a bar that is fixed on screen, and once a second for the whole of a rest. The
// state it took with it is the DOM node itself: focus, the :active tint, any in-flight transition.
function Tab({ active, icon, label, onClick, dot, tour }) {
  return (
    <button className={active ? 'on' : ''} onClick={onClick} data-tour={tour} aria-label={dot ? label + ', ' + t('Connection problem') : undefined}>
      <span className="tab-ic"><Icon name={icon} />{dot && <span className="tab-dot" aria-hidden="true" />}</span><span>{label}</span>
    </button>
  )
}

// How long a press on Start is held before it opens the picker instead (#930).
export const START_HOLD_MS = 450

/* The quick-start sheet behind a tap on Los (with no session running). Routines and training sit
 * on their own sides (lib/indoor-routines.js losGroups): the daily indoor routines, morning and
 * evening without equipment, and the gym/outdoor sessions planned for today, plus GPS, breathing,
 * sleep and a manual Health Hub entry. A long press still opens the workout picker, and with a
 * session running Los resumes it directly. */
export function QuickStartSheet({ close, onOutdoor, nav, today = todayISO() }) {
  const S = useStore(s => s.S)
  const go = path => () => { close(); nav(path) }
  const { indoor, training } = losGroups(S, today)
  // A built-in routine is written into the plan on its first start, so its history begins with
  // the session that actually ran. Custom indoor routines are already real routines.
  const startIndoor = slot => {
    close()
    if (slot.builtIn) useStore.getState().update(s => { addIndoorRoutine(s, slot.slot) })
    startOrPreview([slot.routineId])
  }
  return <>
    <h3>Schnellstart</h3>
    <h4 className="sec">🏠 Routinen <span className="dim">· Indoor, Zuhause, ohne Geräte</span></h4>
    <div className="list menu-list" style={{ marginBottom: 14 }}>
      {indoor.map(slot => <Row key={slot.id} icon={glyphOf(slot.emoji)} iconTint="var(--teal)"
        title={slot.short || slot.title}
        subtitle={[slot.start && (slot.end ? `${slot.start} bis ${slot.end} Uhr` : `${slot.start} Uhr`), slot.minutes ? `${slot.minutes} Min.` : null, slot.builtIn ? null : 'Eigene Routine'].filter(Boolean).join(' · ')}
        accessory="chevron" onClick={() => startIndoor(slot)} />)}
    </div>
    <h4 className="sec">🏋️ / 🏃 Trainings <span className="dim">· Fitnessstudio & Outdoor</span></h4>
    <div className="list menu-list" style={{ marginBottom: 14 }}>
      {training.map(slot => <Row key={slot.id} icon={glyphOf(slot.emoji)} iconTint="var(--acc)"
        title={slot.title} subtitle={slot.subtitle} accessory="chevron"
        onClick={() => { close(); startOrPreview(slot.routineIds) }} />)}
      <Row icon="figureRun" iconTint="var(--green)" title="Outdoor-Training & GPS" accessory="chevron" onClick={onOutdoor} />
    </div>
    <h4 className="sec">Health Hub</h4>
    <div className="list menu-list" style={{ marginBottom: 14 }}>
      <Row icon="heart" iconTint="var(--red)" title="Atemübung starten" accessory="chevron" onClick={go('/health-hub/breathing')} />
      <Row icon="moon" iconTint="var(--indigo)" title="Schlaf aufzeichnen" accessory="chevron" onClick={go('/health-hub/sleep')} />
      <Row icon="plus" iconTint="var(--acc)" title="Vitalwert / Mahlzeit eintragen" accessory="chevron" onClick={go('/health-hub/manual')} />
      <Row icon="flame" iconTint="var(--orange)" title="Stay Fit · Kalorien & Puffer" accessory="chevron" onClick={go('/health-hub/stayfit')} />
    </div>
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

export default function TabBar({ onStart, onPick }) {
  const nav = useNavigate()
  const hold = useRef(null)
  const loc = useLocation()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const isGuest = useStore(s => s.isGuest())
  // With the connection banner switched off, a sync problem shows as a dot on Home, the tab
  // Settings lives under (#369, #330).
  const trouble = useConnectionTrouble()
  if (!user && !isGuest) return null
  const cur = loc.pathname.split('/')[1] || 'home'
  // A screen without a tab of its own lights the tab it is opened from (Muscles from both).
  const PARENT = { history: 'stats', 'structural-balance': 'stats', tools: 'stats', 'progress-photos': 'stats', measurements: 'stats', settings: 'home', checkin: 'home', muscles: 'library', trainer: 'home' }
  const parent = cur === 'muscles' && loc.state?.from === '/stats' ? 'stats' : PARENT[cur]
  const on = k => cur === k || parent === k

  // Root tabs are peers, not another level to unwind with Android Back. The tab you are already
  // on takes you to the top of its page instead (lib/scroll-top.js).
  const switchTab = path => {
    if (loc.pathname !== path || loc.search) nav(path, { replace: true })
    else retapTab(path)
  }

  // Health Hub (modules/health_hub) is its own container, so it only exists where there is a
  // server to run it: the demo and the offline build leave the tab out, exactly as they leave
  // the Settings row out. The name stays English like the module's own screen. Its Account
  // tab (profile, goals, connections) is the seventh bar item, so with three tabs on each
  // side the Start button sits exactly in the middle, as in Huawei Health.
  const syncServer = useStore(s => s.sync?.server)
  const showHealth = !DEMO && healthHubAvailable({ mobile: MOBILE, user, syncServer, hasCache: hasHealthCache() })
  const onAccount = loc.pathname.startsWith('/health-hub/account')
  const running = !!S.active && cur !== 'workout' && !S.active.editingWorkoutId && !S.active.backfill && S.active.start > 0
  const startWorkout = () => {
    // The press was held: the picker is open already, and this click is its release.
    if (hold.current === 'fired') { hold.current = null; return }
    if (!S.active) {
      // Settings → Workout → Start button (#930): every tap asks which workout.
      if (S.startPick === 'ask' && onPick) { onPick(); return }
      // A day trained separately (#908) starts its next session not done yet.
      if (dayApart(S, todayISO())) {
        const ids = nextSessionIds(S, todayISO())
        if (ids) { onStart(ids); return }
      // A weekday can hold several routines; start the combined session if any of them has
      // exercises, otherwise fall through to the picker.
      } else if (effectiveRoutines(S, todayISO()).some(r => r.ex.length)) { onStart(effectiveRoutineIds(S, todayISO())); return }
    }
    nav('/workout')
  }
  // A long press on Start opens the picker (#930): today's plan on top, everything else below.
  // A tap still does what Start always did. Only with no workout running.
  const holdStart = () => {
    if (S.active || !onPick) return
    clearTimeout(hold.current)
    hold.current = setTimeout(() => {
      hold.current = 'fired'
      try { navigator.vibrate?.(10) } catch { /* no vibration here */ }
      onPick()
    }, START_HOLD_MS)
  }
  const holdEnd = () => { if (hold.current !== 'fired') { clearTimeout(hold.current); hold.current = null } }
  // A tap with nothing running opens the quick-start sheet; with a session
  // running Los keeps resuming it, exactly as before.
  const tapStart = () => {
    if (hold.current === 'fired') { hold.current = null; return }
    if (S.active) { startWorkout(); return }
    useUI.getState().openSheet(close => (
      <QuickStartSheet close={close} nav={nav} onOutdoor={() => { close(); startWorkout() }} />
    ))
  }

  return (
    <nav id="tabbar">
      <Tab active={on('home')} icon="house" label={t('Home')} dot={trouble} onClick={() => switchTab('/home')} tour="tab-home" />
      <Tab active={on('plan')} icon="calendar" label={t('Plan')} onClick={() => switchTab('/plan')} tour="tab-plan" />
      <Tab active={on('stats')} icon="chart" label={t('Stats')} onClick={() => switchTab('/stats')} tour="tab-stats" />
      {/* On the workout screen itself there is nothing to resume, so the button reads as the
          tab it is and stays lit (#29); anywhere else it brings you back to the exercise you
          were on — the marker is kept in S.active.cur and never moves on its own (#21). The
          glyph is always play: start and resume are one concept, and an exercise is a dumbbell.
          A live session you stepped away from shows its running time instead of a word, the
          button still named Resume; a past workout being edited or logged after the fact has no
          clock to run. */}
      <button data-tour="start" className={'start' + (S.active ? ' rec' : '') + (S.active && cur === 'workout' ? ' on' : '')} onClick={tapStart}
        onPointerDown={holdStart} onPointerUp={holdEnd} onPointerLeave={holdEnd} onPointerCancel={holdEnd}
        onContextMenu={e => { if (!S.active && onPick) e.preventDefault() }}
        aria-label={running ? t('Resume') : undefined}>
        <span className="cir"><Icon name="play" /></span>
        {running ? <span className="tab-time"><Elapsed start={S.active.start} pausedAt={S.active.pausedAt} /></span>
          : <span>{S.active ? (cur === 'workout' ? t('Workout') : S.active.editingWorkoutId ? t('Edit workout') : t('Resume')) : t('Start')}</span>}
      </button>
      <Tab active={on('library')} icon="dumbbell" label={t('Exercises')} onClick={() => switchTab('/library')} tour="tab-library" />
      {showHealth && <Tab active={on('health-hub') && !onAccount} icon="heart" label="Health" onClick={() => switchTab('/health-hub')} tour="tab-health" />}
      {showHealth && <Tab active={onAccount} icon="person" label={t('Account')} onClick={() => switchTab('/health-hub/account')} tour="tab-account" />}
    </nav>
  )
}
