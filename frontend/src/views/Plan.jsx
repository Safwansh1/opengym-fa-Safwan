import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { DAYN, DAYS, weekOrder, weekStartOf, weekDayOffset, startOfWeek, isoOf, uid, exCount, routineCount, todayISO, fmtDate } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { nameIn, said } from '../lib/a11y-name.js'
import {
  dayAssignSheet, starterPlanSheet, confirmSheet, menuSheet,
  planHasRoutines, exportPlanFile, printWholePlan, importPlanFile,
} from '../sheets.jsx'
import Icon from '../components/Icon.jsx'
import EmptyState from '../components/EmptyState.jsx'
import { SeasonDeco } from '../components/Seasonal.jsx'
import { Button, Row, Section, Segmented, Switch } from '../components/ui.jsx'
import SwipeRow from '../components/SwipeRow.jsx'
import { copyRoutine, deleteRoutine, restoreRoutine, routineSnapshot } from '../lib/routines.js'
import MiniBodyMap from '../components/MiniBodyMap.jsx'
import { workoutControls } from '../lib/workout-controls.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { useListReorder, moved } from '../lib/use-list-reorder.js'
import { glyphOf, DEFAULT_GLYPH } from '../lib/glyphs.js'
import { DEMO } from '../lib/demo.js'
import { MOBILE } from '../lib/mobile.js'
import { coachAvailable } from '../lib/coach.js'
import { queueOf, queueView } from '../lib/queue.js'
import { deriveSessionName } from '../lib/session-merge.js'
import { programmeChip } from '../lib/programmes.js'
import { markUndone, undoMarks } from '../lib/sync-merge.js'
import {
  scheduleModeOf, queueRecovery, rotationIds, saveRotation, startNewPass, startPass, stopPass,
  chooseRotation, chooseFixedWeek, sequenceOf, isSimpleSequence, segmentAt, REST,
} from '../lib/rotation.js'
import { isOn } from '../lib/modules.js'
import { groupRoutines, folderOpen, setFolderOpen, folderOf } from '../lib/routine-folders.js'
import { isFavRoutine } from '../lib/routine-favs.js'
import { routineFromWorkoutSheet } from '../components/RoutineFromWorkout.jsx'
import { routineSources } from '../lib/session-routines.js'
import { planWindow, routinesWindow, windowLabel, fmtHHMM } from '../lib/training-window.js'
import { calendarWindowFor, calendarNote, addDaysIso } from '../lib/dayflow.js'
import { exportPlanIcs, GOOGLE_CALENDAR_IMPORT_URL } from '../lib/calendar-export.js'
import { indoorSlots, indoorGroup, addIndoorRoutine, indoorNotifyOn } from '../lib/indoor-routines.js'
import { autoMovesForWeek, moveNote } from '../lib/calendar-plan.js'
import { startOrPreview } from '../components/StartSheets.jsx'
import { aiProgramSheet } from '../components/AiProgramStudio.jsx'
import { NutritionPlanView, PlanShoppingView } from '../components/PlanNutrition.jsx'
import '../features/plan/plan-redesign.css'
import '../components/PlanNutrition.css'

/* Plan has two views (v1.3.11): Schedule (how you train, and when) and Routines (what you
// train). The last one you looked at comes back: a per-device convenience, never synced, so it
// lives in this browser's storage and not in S.
export const PLAN_VIEW_KEY = 'gym_plan_view'
const readView = () => {
  try { return localStorage.getItem(PLAN_VIEW_KEY) === 'routines' ? 'routines' : 'schedule' } catch { return 'schedule' }
}

/* Undo for Plan's two removals (v1.3.11). Both go through the store's normal update, so sync
   sees an ordinary edit (a routine put back clears its own removal stamp, lib/sync-merge.js). */

/** Deletes a routine with an Undo toast in place of a confirm: the toast puts it back exactly,
 *  list place, weekdays, reschedules and loop included (lib/routines.js routineSnapshot). */
export function deleteRoutineWithUndo(id) {
  const st = useStore.getState()
  const snap = routineSnapshot(st.S, id)
  if (!snap) return false
  const before = st.S
  st.update(s => { deleteRoutine(s, id) })
  // What the removal moved (weekdays, reschedules, the loop), for the Undo to mark as put back:
  // a change another device made to one of them before it saw the removal then still wins.
  snap.marks = undoMarks(before, useStore.getState().S)
  useUI.getState().toast(t('“{0}” gone.', snap.routine.name), { action: t('Undo'), onAction: () => undoDeleteRoutine(snap) })
  return true
}
export function undoDeleteRoutine(snap) {
  let ok = false
  useStore.getState().update(s => { ok = restoreRoutine(s, snap); if (ok && snap.marks) markUndone(s, snap.marks) })
  // False when a sync brought it back first (another device's Undo, or its later edit).
  if (!ok) useUI.getState().toast(t('It’s already back.'))
  return ok
}

/*== Step F2: Plan-Design-Umbau ==*/
/* Neue CSS-Datei für das reduzierte Design */
/*== Ende Step F2 ==*/

const loopMark = S => JSON.stringify([S.rotation ?? null, S.queue ?? null, S.scheduleModeOf(S)]);

/** Takes a routine out of the loop (the swipe and the edit-mode minus), with an Undo. The removal
 *  is the editor's own (`setSeq`), which may sweep the routine's future pins or roll a finished
 *  round over; so while the loop is still what the removal left, Undo puts the loop, the round and
 *  the swept pins back as they were. Once something else changed the loop, it just slots the
 *  routine back in at its old place, through the same save an edit uses. */
export function takeOutOfLoop(idOrAt, setSeq, seq, label) {
  // By position: a loop may hold a routine twice, or several rest days (#536). An id means its
  // first place, as before.
  const at = typeof idOrAt === 'number' ? idOrAt : seq.indexOf(idOrAt)
  if (at < 0 || at >= seq.length) return false
  const id = seq[at]
  const before = useStore.getState().S
  const snap = structuredClone({ rotation: before.rotation ?? null, queue: before.queue ?? null, dayPlan: before.dayPlan ?? {} })
  setSeq(seq.filter((x, i) => i !== at))
  const after = useStore.getState().S
  const mark = loopMark(after)
  const marks = undoMarks(before, after)
  const name = id === REST ? t('Rest day') : before.routines.find(r => r.id === id)?.name ?? id
  useUI.getState().toast(t('“{0}” gone.', snap.routine.name), { action: t('Undo'), onAction: () => undoTakeOut({ id, at, label, snap, mark, marks }) })
  return true
}
export function undoTakeOut({ id, at, label, snap, mark, marks }) {
  if (id !== REST && !useStore.getState().S.routines.some(r => r.id === id)) {
    useUI.getState().toast(t('Too late, that one’s gone'))
    return false
  }
  useStore.getState().update(s => {
    if (loopMark(s) === mark) {
      s.rotation = snap.rotation
      s.queue = snap.queue
      const pins = Object.entries(snap.dayPlan).filter(([iso]) => s.dayPlan?.[iso] == null)
      if (pins.length) s.dayPlan = { ...(s.dayPlan || {}), ...Object.fromEntries(pins) }
      // Put back exactly: a reorder another device made before it saw the removal still wins.
      if (marks) markUndone(s, marks)
      return
    }
    // Only a loop that is still this app's and still running gets a pass written. After "Fixed
    // week", or with a coach's or planner's queue in charge, a new pass would quietly take over
    // again, so the routine just goes back into the saved loop for the next time it starts.
    const q = queueOf(s)
    const ours = scheduleModeOf(s) === 'rotation' && (!!q && !!s.rotation && q.rotationId === s.rotation.id)
    if (!ours) {
      const seq = Array.isArray(s.rotation?.sequence) ? s.rotation.sequence : null
      if (seq && (id === REST || !isSimpleSequence(seq) || !seq.includes(id))) {
        const next = seq.slice()
        next.splice(Math.min(at, next.length), 0, id)
        s.rotation = { ...s.rotation, sequence: next }
      }
      return
    }
    const full = sequenceOf(s)
    const looped = full.length && !isSimpleSequence(full)
    const ids = looped ? full : q?.ids ?? rotationIds(s)
    if (!looped && id !== REST && ids.includes(id)) return
    const next = ids.slice()
    next.splice(Math.min(at, next.length), 0, id)
    saveRotation(s, next, s.queue?.label || s.rotation?.label || label)
  })
  return true
}

// The flash a row lands with when a swipe brought it (a duplicate, an undo): one per new value.
let flashSeq = 0

export default function Plan() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const config = useStore(s => s.config)
  const coachMode = useStore(s => s.coachLocal?.mode)
  const user = useStore(s => s.user)
  const fileRef = useRef(null)

  // Step F2: Design state
  const [planTab, setPlanTab] = useState('training')

  return (
    <div>
      // --- Header (reduziert, kein Untertitel, Theme-Punkte entfernt) ---

      <div className="hdr-plan">
        <SeasonDeco spot="header-bats" />
        <div>
          <h1>{t('Plan')}</h1>
          {/* Untertitel entfernt – Plan steht für sich selbst */}
          {/* <div className="sub">{mode === 'rotation' ? t('Your routines in a loop') : t('Your weekly routine')}</div> */}
        </div>
        <div className="hdr-actions">
          <button type="button" className="ai-pill" onClick={() => aiProgramSheet()}>✨ Plan mit KI erstellen / anpassen</button>
          <Button size="sm" variant="tinted" icon="sparkles" onClick={() => nav('/coach')}>{t('Coach')}</Button>
          <button className="iconbtn" data-tour="plan-menu" onClick={openMenu} aria-label={t('Plan options')} title={t('Plan options')}><Icon name="share" /></button>
        </div>
      </div>

      // --- Oberes Menü: 3 Glow-Kacheln (Handy-kompakt) ---
      // Die alte 3er-Tab-Leiste darunter ist auskommentiert und wird später
      // per Customize-Einstellung "Standard-Tabs | Icon-Kacheln" wieder zuschaltbar sein.

      <div className="hh-menu-glow">
        <div className="hh-menu-kachel">
          <Icon name="dumbbell" className="hh-menu-icon" />
          <span className="hh-menu-label">Training</span>
        </div>
        <div className="hh-menu-kachel">
          <Icon name="salad" className="hh-menu-icon" />
          <span className="hh-menu-label">Rezepte</span>
        </div>
        <div className="hh-menu-kachel">
          <Icon name="shopping-cart" className="hh-menu-icon" />
          <span className="hh-menu-label">Rezeptliste</span>
        </div>
      </div>

      // --- SectionMenu + Tab-Wechsel (3 Tabs: Training, Rezepte, Rezeptliste) ---

      <SectionMenu
        items={[
          { id: 'training', label: '🏋️ Trainingsplan', icon: 'dumbbell' },
          { id: 'nutrition', label: '🥗 Rezepte', icon: 'salad' },
          { id: 'shopping', label: 'Rezeptliste', icon: 'shopping-cart' }
        ]}
        onSelect={id => setPlanTab(id)}
        menuStyle={getMenuStyle()}
      />

      {planTab === 'training' && <TrainingPlanTab />}
      {planTab === 'nutrition' && <NutritionTab />}
      {planTab === 'shopping' && <ShoppingListTab />}
    </div>
  )
}
