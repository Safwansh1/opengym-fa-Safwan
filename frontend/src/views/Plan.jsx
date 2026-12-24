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

// Plan has two views (v1.3.11): Schedule (how you train, and when) and Routines (what you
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
  useUI.getState().toast(t('“{0}” is out of the loop.', name), { action: t('Undo'), onAction: () => undoTakeOut({ id, at, label, snap, mark, marks }) })
  return true
}
// What the loop looked like right after a removal: the saved loop, the pass and the mode switch.
const loopMark = S => JSON.stringify([S.rotation ?? null, S.queue ?? null, S.scheduleMode ?? null])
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
    const ours = scheduleModeOf(s) === 'rotation' && (!s.queue || (!!q && !!s.rotation && q.rotationId === s.rotation.id))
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
  const [view, setViewState] = useState(readView)
  const setView = v => {
    setViewState(v)
    try { localStorage.setItem(PLAN_VIEW_KEY, v) } catch { /* private mode: the view just isn't remembered */ }
  }

  /* The Coach's way in from Plan: its own button in the header (a banner over the week was too
     loud, the last entry of the share menu too hidden). Gated by the same predicate every other
     Coach surface uses, so an instance without the feature sees exactly the header it would have
     without it. */
  const showCoach = isOn(S, 'coach') && coachAvailable(config, user, { demo: DEMO, mobile: MOBILE, coachMode })

  // Share, print, import and starter plans: one menu behind the header button, so the
  // two views below are only about the plan itself.
  const openMenu = () => {
    const has = planHasRoutines(S)
    menuSheet({
      title: t('Plan'),
      subtitle: has ? null : t('Add an exercise to a routine first. An empty plan has nothing to share.'),
      items: [
        { icon: 'share', label: t('Export plan file'), sub: t('A small file a friend can import into their own openGym. Routines only, none of your workouts or weigh-ins.'), disabled: !has, onClick: exportPlanFile },
        { icon: 'note', label: t('Print / Save as PDF'), disabled: !has, onClick: printWholePlan },
        { icon: 'download', label: t('Import a plan file'), onClick: () => fileRef.current?.click() },
        { icon: 'qr', label: t('Scan a QR code'), sub: t('A routine from a friend’s phone, the website or the poster by the squat rack.'), onClick: () => import('../components/ScanCode.jsx').then(m => m.scanQrCode()) },
        { icon: 'clipboard', label: t('Load starter plan'), onClick: starterPlanSheet },
        { icon: 'calendar', label: t('Calendar file (.ics)'), sub: t('Every training day and its window, for Apple Calendar, Outlook or Google.'), disabled: !has, onClick: () => { exportPlanIcs(S); useUI.getState().toast(t('Calendar file saved.')) } },
        { icon: 'calendar', label: t('Import into Google Calendar'), sub: t('Saves the file, then opens Google Calendar’s import page.'), disabled: !has, onClick: () => { exportPlanIcs(S); if (typeof window !== 'undefined') window.open(GOOGLE_CALENDAR_IMPORT_URL, '_blank', 'noopener') } },
        { icon: 'history', label: t('Routine from a past workout'), disabled: !routineSources(S.workouts, 1).length, onClick: () => routineFromWorkoutSheet(id => nav('/plan/r/' + id)) },
        { icon: 'calendar', label: t('Programmes'), sub: t('Your routines as a block of weeks, with starter programmes to try.'), onClick: () => nav('/plan/programmes') },
      ],
    })
  }
  const pickFile = ev => { const f = ev.target.files[0]; ev.target.value = ''; importPlanFile(f) }

  const [planTab, setPlanTab] = useState('training')
  const mode = scheduleModeOf(S)
  // A running programme wrote the schedule below (lib/programmes.js); the strip says whose it is.
  const progChip = programmeChip(S)

  return <div className="narrow plan">
    <div className="hdr plan-hdr">
      <SeasonDeco spot="header-bats" />
      <div><h1>{t('Plan')}</h1><div className="sub">Deine Routinen, Ernährung &amp; Einkaufsliste</div></div>
      <div className="hdr-actions">
        <button type="button" className="ai-pill" onClick={() => aiProgramSheet()}>✨ KI Coach</button>
        {showCoach && <Button size="sm" variant="tinted" icon="sparkles" onClick={() => nav('/coach')}>{t('Coach')}</Button>}
        <button className="iconbtn" data-tour="plan-menu" onClick={openMenu} aria-label={t('Plan options')} title={t('Plan options')}><Icon name="share" /></button>
      </div>
    </div>
    {/* Three tappable overview tiles jump straight into their tab and show live state. */}
    <div className="plan-overview">
      <button type="button" className={'plan-tile tile-train' + (planTab === 'training' ? ' on' : '')}
        onClick={() => setPlanTab('training')}>
        <span className="plan-tile-glow" aria-hidden="true"><Icon name="dumbbell" size={22} /></span>
        <span className="plan-tile-text"><b>Trainingsplan</b><small>{training ? training.text : 'Kein Training geplant'}</small></span>
        <i className="plan-tile-dot" aria-hidden="true" />
      </button>
      <button type="button" className={'plan-tile tile-nutrition' + (planTab === 'nutrition' ? ' on' : '')}
        onClick={() => setPlanTab('nutrition')}>
        <span className="plan-tile-glow" aria-hidden="true"><span className="plan-tile-emoji">🍜</span></span>
        <span className="plan-tile-text"><b>Ernährung</b><small>{nutrition.text}</small></span>
        <i className="plan-tile-dot" aria-hidden="true" />
      </button>
      <button type="button" className={'plan-tile tile-shopping' + (planTab === 'shopping' ? ' on' : '')}
        onClick={() => setPlanTab('shopping')}>
        <span className="plan-tile-glow" aria-hidden="true"><Icon name="cart" size={22} /></span>
        <span className="plan-tile-text"><b>Einkaufsliste</b><small>{shopOpenCount} offen · Nach Mahlzeiten</small></span>
        <i className="plan-tile-dot" aria-hidden="true" />
      </button>
    </div>
    <input ref={fileRef} type="file" accept="application/json,.json" onChange={pickFile} hidden />
    {/* Three views under Plan: the training plan as before, and the two the KI program brings
        over, the week's meals and the checkable shopping list. */}
    <Segmented className="plan-ai-views" value={planTab} onChange={setPlanTab}
      options={[{ value: 'training', label: '🏋️ Trainingsplan' }, { value: 'nutrition', label: '🥗 Ernährungsplan (Mo–So)' }, { value: 'shopping', label: '🛒 Einkaufsliste' }]} />
    {planTab === 'shopping' ? <PlanShoppingView />
      : planTab === 'nutrition' ? <NutritionPlanView />
        : <>
          <Segmented className="plan-views" tour="plan-views" value={view} onChange={setView}
            options={[{ value: 'schedule', label: t('Schedule') }, { value: 'routines', label: t('Routines') }]} />
          {progChip && <button type="button" className="prog-strip" onClick={() => nav('/plan/programmes')}>
            <Icon name="calendar" /><span className="grow">{S.programmes?.[S.programme?.id]?.name || t('Programme')}</span><span className="tag acc">{progChip}</span>
          </button>}
          {view === 'routines'
            ? <Routines S={S} update={update} nav={nav} />
            : <Schedule S={S} update={update} nav={nav} mode={mode} />}
        </>}
  </div>
}

/* ================================ Schedule ================================ */

// An empty routine, opened in its editor. From the Routines tab's header, and from the Schedule's
// empty state: "Build my own plan" on Home lands there, and it said "Make one" without a way to.
function newRoutine(update, nav) {
  const r = { id: uid(), name: t('New routine'), emoji: DEFAULT_GLYPH, ex: [] }
  update(s => { s.routines.push(r) })
  nav('/plan/r/' + r.id)
}

function Schedule({ S, update, nav, mode }) {
  const [editLoop, setEditLoop] = useState(false)
  /* The rotation editor. What it shows is the live pass when there is one, otherwise the saved
     sequence — S.rotation is only a definition, so the pass is the truth whenever it exists.
     Every edit writes straight through saveRotation: an edit IS the save (and, for a queue
     somebody else wrote, the adoption), so there is no half-edited state to lose. `since` and
     `startsOn` carry over, so progress already logged survives a reorder. */
  const liveQ = queueOf(S)
  // A loop with rest days or a routine twice (#536) is edited as the whole saved sequence; its
  // pass is only the running segment of it. A simple loop shows its pass, as it always has.
  const fullSeq = sequenceOf(S)
  const ownLoop = !liveQ || (!!S.rotation && liveQ.rotationId === S.rotation.id)
  const looped = ownLoop && fullSeq.length > 0 && !isSimpleSequence(fullSeq)
  const seq = looped ? fullSeq : liveQ?.ids ?? rotationIds(S)
  const seg = looped && liveQ ? segmentAt(fullSeq, S.rotation?.at) : null
  // A loop the app makes has no name of its own: Home shows it as 'Rotation' in the language on
  // screen. Stored as text, it stayed in the language it was made in (QA 2026-10-06).
  const seqLabel = liveQ?.label || S.rotation?.label || ''
  // Ownership, not presence: a planner's queue has no rotationId, or one that does not match the
  // saved rotation here — that's what makes it someone else's to write, not this app's.
  const managed = !!liveQ && !!S.rotation && liveQ.rotationId === S.rotation.id
  const external = !!liveQ && !managed
  const recovery = queueRecovery(S)
  const qv = liveQ ? queueView(S, todayISO()) : null

  // "How you train" is the same switch as Settings' (lib/rotation.js chooseRotation /
  // chooseFixedWeek), on the same keys. Leaving a running loop asks first: its progress goes,
  // the loop itself and the weekdays stay. With nothing running there is nothing to lose.
  const setMode = v => {
    if (v === mode) return
    if (v === 'rotation') { update(s => { chooseRotation(s) }); return }
    if (!liveQ) { update(s => { chooseFixedWeek(s) }); return }
    confirmSheet({
      title: t('Back to a fixed week?'),
      message: t('The loop stops. Your weekdays stay as they are, and the loop is saved for later.'),
      confirmText: t('Use Fixed Week'),
      onConfirm: () => update(s => { chooseFixedWeek(s) }),
    })
  }

  const setSeq = ids => update(s => {
    // Emptying the sequence stops the pass but stays on Rotation with an empty loop ('No rotation
    // yet'), so taking out the last routine to swap it for another never throws you onto the
    // weekday grid. Leaving the rotation is the 'How you train' switch's job.
    if (ids.length) saveRotation(s, ids, seqLabel)
    else {
      stopPass(s)
      if (s.rotation) s.rotation = { ...s.rotation, sequence: [] }
      s.scheduleMode = 'rotation'
    }
  })
  const loopReorder = useListReorder(seq.length, (from, to) => setSeq(moved(seq, from, to)))
  const takeOut = at => takeOutOfLoop(at, setSeq, seq, seqLabel)
  const swipe = workoutControls(S).swipeSets && !external
  // Any routine, also one already in the loop (A → B → C → B), and rest days (#536).
  const addToSeq = () => menuSheet({
    title: t('Add to the rotation'),
    items: [
      ...(seq.length ? [{ icon: 'moon', label: t('Rest day'), sub: t('A day off before the next one'), onClick: () => setSeq([...seq, REST]) }] : []),
      ...S.routines.map(r => ({
        icon: glyphOf(r.emoji), label: r.name, sub: seq.includes(r.id) ? t('Already in the loop: adds it again') : undefined, onClick: () => setSeq([...seq, r.id]),
      })),
    ],
  })
  // The only path from a coach-written queue into a managed one: behind a confirmation that says
  // what happens — the coach gives up control: this app owns the queue and refills it itself, and a
  // later week written by the coach's app simply replaces it (the whole queue object, token and all).
  // The rotation takes a name of its own here rather than the planner's (e.g. "US W1") — that
  // name is this one pass's, and refillAfter would otherwise repeat it on every pass after it.
  // A loop of your own saved here is overwritten by the adoption, so the confirm says so.
  const ownSeq = S.rotation?.sequence || []
  const replacesOwn = ownSeq.length > 0 && (ownSeq.length !== seq.length || ownSeq.some((id, i) => id !== seq[i]))
  const adopt = () => confirmSheet({
    title: t('Use this rotation?'),
    message: t('Your coach gives up control of this week: openGym owns the queue from here on and repeats these sessions by itself once they are all done. A new week from the coach’s app would replace this rotation.')
      + (replacesOwn ? ' ' + t('Your own loop gets replaced.') : ''),
    confirmText: t('Use this rotation'),
    onConfirm: () => update(s => saveRotation(s, seq, '')),
  })

  const ws = weekStartOf(S)
  const weekStartIso = isoOf(startOfWeek(todayISO(), ws))
  const todayDow = new Date().getDay()
  const routineOf = id => S.routines.find(x => x.id === id)
  const dayRoutines = d => [].concat(S.week[d] || []).map(routineOf).filter(Boolean)
  // One weekday: what is on it at a glance, and a tap to change it (dayAssignSheet picks one
  // routine, several for a combined day, or a rest day).
  const dayRow = (d, rs = dayRoutines(d)) => {
    const iso = addDaysIso(weekStartIso, weekDayOffset(d, ws))
    const base = rs.length ? routinesWindow(rs, planWindow(S, iso)) : null
    // A calendar event moves the window here exactly as it does on Home (lib/dayflow.js).
    const win = base ? calendarWindowFor(S.schedule, S.calendar?.events, iso, base) : null
    const note = calendarNote(win, iso)
    const meta = rs.length
      ? [rs.length === 1 ? exCount(rs[0].ex.length) : routineCount(rs.length), win ? windowLabel(win) : null].filter(Boolean).join(' · ')
      : t('Tap to plan something')
    return <div key={d} className="item plan-day" data-day={d} aria-label={t(DAYN[d])} {...tappable(() => dayAssignSheet(d))}>
      <span className={'plan-day-n' + (d === todayDow ? ' today' : '')} aria-hidden="true">{t(DAYS[d])}</span>
      <span className={'lrow-i' + (rs.length ? '' : ' rest')}><Icon name={rs.length ? glyphOf(rs[0].emoji) : 'moon'} /></span>
      <div className="grow">
        <div className="tt">{rs.length ? deriveSessionName(rs.map(r => r.name)) : t('Rest day')}</div>
        <div className="ss">{meta}</div>
        {note && <div className="ss" style={{ color: 'var(--orange-ink)' }}>{note}</div>}
      </div>
      {rs.length > 0 && <MiniBodyMap routines={rs} body={S.body} tour="plan-body" />}
      <Icon name="chevronRight" className="chev" />
    </div>
  }
  // Beside a loop, a weekday shows only what it adds to it: a routine that is in the loop already
  // is the loop's session, the same rule Home follows (effectiveRoutineIds, history.js).
  const extraRoutines = d => dayRoutines(d).filter(r => !seq.includes(r.id))
  const plannedDays = weekOrder(ws).filter(d => extraRoutines(d).length)
  const doneCount = qv ? qv.items.filter(i => i.state === 'done').length : 0
  const stateWord = item => item.state === 'pinned' ? fmtDate(item.on, true)
    : { done: t('Done'), next: t('Up next'), later: t('Later') }[item.state]
  const editing = editLoop && !external

  return <>
    <Section className="plan-mode" tour="plan-mode" footer={mode === 'rotation'
      ? t('Routines in a loop. Whatever is next stays next until you train it, whatever the day.')
      : t('The same routines on the same weekdays, every week.')}>
      <Row icon="repeat" iconTint="var(--orange)" title={t('How you train')}>
        {/* A planner's own queue is not this app's to switch off: text, not a control. */}
        {external
          ? <span className="small dim plan-mode-locked">{t('Rotation')} · {t('Externally managed')}</span>
          : <Segmented className="seg-inline" value={mode} onChange={setMode}
              options={[{ value: 'week', label: t('Fixed Week') }, { value: 'rotation', label: t('Rotation') }]} />}
      </Row>
      {/* a cobweb in the card's empty top corner, in season (components/Seasonal.jsx) */}
      <SeasonDeco spot="plan-card" />
    </Section>

    {/* When the plan happens (lib/training-window.js): Home shows it under today's row and
        reminds you inside it, and the .ics export writes it onto every event. */}
    <Section className="plan-window" tour="plan-window"
      footer={S.schedule?.employment === 'work'
        ? 'An Arbeitstagen richten sich die Fenster automatisch nach deinen Arbeitszeiten. Ändern kannst du sie in Konto → Tagesablauf & Kalender.'
        : undefined}>
      <Row icon="clock" iconTint="var(--teal)" title={t('Training window')}
        subtitle={windowLabel(planWindow(S, todayISO()) || { start: 1050, end: 1140 })}>
      </Row>
      <Row icon="sunrise" iconTint="var(--orange)" title={t('From')}>
        <input type="time" className="timef" value={fmtHHMM((planWindow(S) || { start: 1050 }).start)}
          aria-label={t('Training window') + ' · ' + t('From')}
          onChange={e => e.target.value && update(s => {
            const w = planWindow(s) || { start: 1050, end: 1140 }
            s.trainWindow = { start: e.target.value, end: fmtHHMM(w.end) }
          })} />
      </Row>
      <Row icon="moon" iconTint="var(--indigo)" title={t('To')}>
        <input type="time" className="timef" value={fmtHHMM((planWindow(S) || { end: 1140 }).end)}
          aria-label={t('Training window') + ' · ' + t('To')}
          onChange={e => e.target.value && update(s => {
            const w = planWindow(s) || { start: 1050, end: 1140 }
            s.trainWindow = { start: fmtHHMM(w.start), end: e.target.value }
          })} />
      </Row>
      <Row icon="calendar" iconTint="var(--blue)" title="⏰ Tagesablauf & Kalender" accessory="chevron"
        subtitle="Arbeitszeiten, Kalendertermine, Schrittziel und Alltagsimpulse"
        onClick={() => nav('/health-hub/account?sub=tagesablauf')} />
    </Section>

    <IndoorSection S={S} update={update} nav={nav} />

    {!S.routines.length && <EmptyState className="plan-empty" icon="clipboard" title={t('No routines yet.')} text={t('Make one, or grab the starter plan to get going.')}>
      <Button variant="tinted" icon="clipboard" onClick={starterPlanSheet}>{t('Load starter plan')}</Button>
      <Button variant="plain" icon="plus" onClick={() => newRoutine(update, nav)}>{t('New routine')}</Button>
      {/* Workouts but no routines, an imported history mostly (#1010): start from those. */}
      {routineSources(S.workouts, 1).length > 0 && <Button variant="plain" icon="history" onClick={() => routineFromWorkoutSheet(id => nav('/plan/r/' + id))}>{t('From a past workout')}</Button>}
    </EmptyState>}

    {/* A queue payload that arrived unusable: a fix-up, shown whichever way you train. Giving it
        up also gives up S.scheduleMode='rotation', or the loop would sit there with no queue. */}
    {recovery && <div className="empty">
      {t('This rotation couldn’t be read. Another device may have written it.')}
      <div style={{ marginTop: 10 }}>
        <Button size="sm" variant="tinted" aria-label={t('Discard it')} onClick={() => update(s => { s.queue = null; s.scheduleMode = 'week' })}>{t('Discard it')}</Button>
      </div>
    </div>}

    {mode === 'week' ? <>
      <h4 className="sec">{t('This week')}</h4>
      <div className="list plan-week" data-tour="plan-week">{weekOrder(ws).map(d => dayRow(d))}</div>
      <p className="sect-f">{t('Want two routines on one day? Tap the day and pick both.')}</p>
    </> : <div className="rotation">
      <div className="row between plan-sec-h">
        <h4 className="sec">{t('The loop')}{external && <span className="tag" style={{ marginInlineStart: 8 }}>{t('Externally managed')}</span>}</h4>
        {/* A coach's own queue is read-only here: the one way to change what it holds is to
            adopt it first ("Use this rotation" below), never a tap on one of its rows. */}
        {!external && <div className="row plan-sec-acts" style={{ gap: 6 }}>
          {seq.length > 0 && <button className="plan-textbtn" aria-pressed={editLoop} onClick={() => setEditLoop(e => !e)}>{editLoop ? t('Done') : t('Edit')}</button>}
          <Button size="sm" variant="tinted" icon="plus" data-tour="plan-loop-add" aria-label={t('Add routine to the rotation')}
            disabled={!S.routines.length} onClick={addToSeq}>{t('Add')}</Button>
        </div>}
      </div>
      {seq.length ? <div className="list plan-loop" ref={loopReorder.listRef}>
        {seq.map((id, i) => {
          const rest = id === REST
          const r = rest ? null : routineOf(id)
          // In a loop with rests or repeats the pass is the running segment: only its rows have
          // a state, the rest of the loop is still ahead.
          const item = seg ? (i >= seg.start && i < seg.start + seg.ids.length ? qv?.items[i - seg.start] : null) : qv?.items[i]
          const key = looped ? i + ':' + id : id
          // The loop's swipe is remove-only (v1.3.11): a routine is in the loop once, so there is
          // nothing to copy. The row the reorder measures is the swipe's outer element.
          const reorderProps = { 'data-reorder-row': '', style: loopReorder.rowStyle(i) }
          const name = rest ? t('Rest day') : r?.name ?? id
          // A loop may hold a routine or a rest day more than once: its place tells them apart (P4).
          const sayName = seq.filter(x => x === id).length > 1 ? `${i + 1}. ${name}` : name
          const row = <div key={swipe ? undefined : key} {...(swipe ? {} : reorderProps)} className={'item rotation-row' + (item?.state === 'done' ? ' is-done' : '') + (rest ? ' is-rest' : '')}>
            {editing && <button className="plan-minus" aria-label={t('Remove {0}', said(sayName))} title={t('Remove')}
              onClick={() => takeOut(i)}><Icon name="minus" /></button>}
            <span className={'plan-order' + (item?.state === 'next' ? ' next' : '')}>{item?.state === 'done' ? <Icon name="check" /> : i + 1}</span>
            <span className={'lrow-i' + (rest ? ' rest' : '')}><Icon name={rest ? 'moon' : glyphOf(r?.emoji)} /></span>
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="tt">{name}</div>
              <div className="ss">{item ? stateWord(item) : rest ? t('A day off before the next one') : r ? exCount(r.ex.length) : ''}</div>
            </div>
            {r && !rest && !editing && <MiniBodyMap routines={[r]} body={S.body} />}
            {editing && seq.length > 1 && <button className="plan-handle" aria-label={t('Move {0}', said(sayName))} title={t('Drag to reorder')}
              {...loopReorder.handle(i)}><Icon name="chevronsUpDown" /></button>}
          </div>
          return swipe
            ? <SwipeRow key={key} {...reorderProps} className="swrow-item" deleteLabel={t('Remove')} deleteName={t('Remove {0}', said(sayName))} deleteIcon="minus"
              onDelete={() => takeOut(i)}>{row}</SwipeRow>
            : row
        })}
      </div> : <div className="empty">{t('No rotation yet. Add routines in the order you want to train them. The first one you haven’t logged stays up next.')}</div>}
      {seq.length > 0 && <p className="sect-f">
        {qv ? (qv.waiting ? (looped ? t('Rest day. The loop goes on {0}.', fmtDate(qv.startsOn, true)) : t('Next round starts {0}.', fmtDate(qv.startsOn, true))) : t('{0} of {1} done this round.', doneCount, qv.items.length)) + ' ' : ''}
        {external ? '' : editing ? t('Drag to reorder. Tap the minus to take one out.') : t('Trained out of order? Just pick another routine on Home.')}
      </p>}
      <div className="row" style={{ gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
        {external && <Button size="sm" variant="tinted" aria-label={t('Use this rotation')} onClick={adopt}>{t('Use this rotation')}</Button>}
        {/* Throws the current round away and starts the saved loop again today; nothing logged
            before this moment counts for it (startNewPass, the strict pass). */}
        {!!liveQ && !external && <Button size="sm" icon="reset" aria-label={t('Start the loop over')}
          onClick={() => update(s => startNewPass(s))}>{t('Start the loop over')}</Button>}
        {/* Rotation chosen and a loop saved, but no round running (it was stopped elsewhere). */}
        {!liveQ && !recovery && seq.length > 0 && <Button size="sm" variant="tinted" icon="play" aria-label={t('Start the loop')}
          onClick={() => update(s => startPass(s))}>{t('Start the loop')}</Button>}
      </div>
      {/* The weekday routines ride along beside a loop (effectiveRoutineIds, history.js) and feed
          the same tally (weekTally, queue.js), so the days that still add one stay in sight; a
          day whose only routines are in the loop already adds nothing and is left out. */}
      {plannedDays.length > 0 && <>
        <h4 className="sec">{t('Also on fixed days')}</h4>
        <div className="list plan-week">{plannedDays.map(d => dayRow(d, extraRoutines(d)))}</div>
        <p className="sect-f">{t('These count on top of the loop. Tap a day to change or clear it.')}</p>
      </>}
    </div>}

    {/* One-click calendar sync (lib/calendar-export.js): the whole plan as an .ics, plus the
        Google Calendar import page for the file just downloaded. Also in the header menu. */}
    {S.routines.length > 0 && <Section className="plan-calendar" tour="plan-calendar">
      <Row icon="calendar" iconTint="var(--blue)" title={t('Calendar file (.ics)')} subtitle={t('Every training day and its window, for Apple Calendar, Outlook or Google.')}
        accessory="chevron" onClick={() => { exportPlanIcs(S); useUI.getState().toast(t('Calendar file saved.')) }} />
      <Row icon="globe" iconTint="var(--blue)" title={t('Import into Google Calendar')} subtitle={t('Saves the file, then opens Google Calendar’s import page.')}
        accessory="chevron" onClick={() => { exportPlanIcs(S); if (typeof window !== 'undefined') window.open(GOOGLE_CALENDAR_IMPORT_URL, '_blank', 'noopener') }} />
    </Section>}

    <CalendarMoves S={S} />

    {/* Weekly muscle volume is analysis: it moved to Stats, next to Muscle balance. Stats only
        shows that card once there is a routine, so the link waits for one too. */}
    {S.routines.length > 0 && <Section className="plan-link">
      <Row icon="chart" iconTint="var(--indigo)" title={t('Weekly muscle volume')} subtitle={t('Now in Stats, next to Muscle balance')}
        accessory="chevron" onClick={() => nav('/stats?focus=weekly-volume')} />
    </Section>}
  </>
}

/* ============================== Indoor routines ============================== */

// The daily morning and evening routine (lib/indoor-routines.js). They are not weekday sessions:
// they happen every day, need no equipment, and their times live here, apart from `week`. The
// first Start writes the routine into S.routines, so its sets and history begin there; until
// then the plan only shows it.
function IndoorSection({ S, update, nav }) {
  const slots = indoorSlots(S)
  const custom = indoorGroup(S).filter(x => !x.builtIn)
  const start = slot => {
    if (slot.builtIn) update(s => { addIndoorRoutine(s, slot.slot) })
    const id = slot.routineId
    const routine = useStore.getState().S.routines.find(r => r.id === id)
    if (routine && (routine.ex || []).length) startOrPreview([id])
    else nav('/plan/r/' + id)
  }
  const setTime = (slot, key, value) => value && update(s => {
    const cur = s.indoorTimes?.[slot.slot] || { start: slot.start, end: slot.end }
    s.indoorTimes = { ...(s.indoorTimes || {}), [slot.slot]: { ...cur, [key]: value } }
    // A routine already started keeps its window here too, so the plan, the .ics export and the
    // reminder all read the same time.
    const routine = s.routines.find(r => r.id === slot.id)
    if (routine) { if (key === 'start') routine.winStart = value; else routine.winEnd = value }
  })
  return <Section className="plan-indoor" tour="plan-indoor"
    title="🏠 Routine · Indoor (Zuhause, ohne Geräte)"
    footer="Jeden Tag, ohne Geräte. Die Zeiten kannst du frei anpassen; die Erinnerung auf dem Handy folgt ihnen.">
    {slots.map(slot => <div key={slot.slot} className="item plan-indoor-row">
      <span className="lrow-i"><Icon name={slot.emoji} /></span>
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="tt">{slot.title}</div>
        <div className="ss">{slot.focus} · {slot.minutes} Min.</div>
      </div>
      <div className="row plan-indoor-times">
        <input type="time" className="timef" value={slot.start} aria-label={slot.title + ' · von'}
          onChange={e => setTime(slot, 'start', e.target.value)} />
        <input type="time" className="timef" value={slot.end} aria-label={slot.title + ' · bis'}
          onChange={e => setTime(slot, 'end', e.target.value)} />
      </div>
      <Button size="sm" variant="tinted" icon="play" aria-label={t('Start {0}', slot.title)} onClick={() => start(slot)}>{t('Start')}</Button>
    </div>)}
    {custom.map(r => <Row key={r.id} icon="house" iconTint="var(--teal)" title={r.title}
      subtitle={r.start ? r.start + (r.end ? ' bis ' + r.end : '') : 'Indoor · ohne Geräte'}
      accessory="chevron" onClick={() => nav('/plan/r/' + r.id)} />)}
    <Row icon="bell" iconTint="var(--indigo)" title="Erinnerung für die Routinen"
      subtitle="Morgens und abends zur eingestellten Zeit auf dem Handy">
      <Switch checked={indoorNotifyOn(S)} onChange={v => update(s => { s.indoorNotify = v })} />
    </Row>
  </Section>
}

// What the imported calendar does to the week (lib/calendar-plan.js): a blocked day is moved to
// the next free one, and the row says where it went. Importing is in Konto → Tagesablauf.
function CalendarMoves({ S }) {
  const moves = autoMovesForWeek(S, todayISO())
  if (!moves.length) return null
  return <Section className="plan-moves" title="📅 Kalender & Verschiebungen"
    footer="Belegte Tage werden beim Kalender-Import automatisch übersprungen und das Training auf den nächsten freien Tag gelegt.">
    {moves.map((m, i) => <Row key={m.from + ':' + i} icon="calendar" iconTint="var(--orange)"
      title={(m.names || []).join(' + ') || t('Training')} subtitle={moveNote(m)} />)}
  </Section>
}

/* ================================ Routines ================================ */

function Routines({ S, update, nav }) {
  const [edit, setEdit] = useState(false)
  const [flash, setFlash] = useState(null)
  // Which folders are open on this device (lib/routine-folders.js), keyed by lower-case name.
  const [openFolders, setOpenFolders] = useState({})
  const toggleFolder = (f, open) => { setFolderOpen(f, open); setOpenFolders(o => ({ ...o, [f.toLowerCase()]: open })) }
  const swipe = workoutControls(S).swipeSets
  const routines = S.routines
  // The order of this list is the order of `S.routines`, and every other screen reads the same
  // array (the Start screen, the day sheets, the routine pickers), so moving a routine here moves
  // it everywhere (#142). Reordering lives behind Edit, like on an iPhone.
  const reorder = useListReorder(routines.length, (from, to) => update(s => {
    if (to < 0 || to >= s.routines.length) return
    const [m] = s.routines.splice(from, 1)
    s.routines.splice(to, 0, m)
  }))

  const addRoutine = () => newRoutine(update, nav)
  // The same delete as RoutineEdit's "Delete routine" button (lib/routines.js), with an Undo in
  // place of its confirm (v1.3.11): the swipe and the edit-mode minus both land here.
  const remove = r => deleteRoutineWithUndo(r.id)
  // The swipe's other side: a copy right below the original, named the way "Copy routine" names
  // one, and staying on this list rather than opening it.
  const duplicate = r => {
    const copy = copyRoutine(r, t('Copy'))
    update(s => {
      const at = s.routines.findIndex(x => x.id === r.id)
      s.routines.splice(at < 0 ? s.routines.length : at + 1, 0, copy)
    })
    setFlash({ id: copy.id, n: ++flashSeq })
    // With its own Undo: the toast takes the place of any Undo still showing (one toast at a
    // time), so the newest swipe is at least the one you can take back.
    useUI.getState().toast(t('Copied as “{0}”.', copy.name), { action: t('Undo'), onAction: () => {
      update(s => { if (s.routines.some(x => x.id === copy.id)) deleteRoutine(s, copy.id) })
    } })
  }
  // The weekdays a routine is on, short, in the order the week runs.
  const order = weekOrder(weekStartOf(S))
  const daysOf = id => order.filter(d => [].concat(S.week[d] || []).includes(id)).map(d => t(DAYS[d]))
  // A routine a trainer assigned or changed says who (docs/TRAINERS.md, `_by`).
  const sub = r => [exCount(r.ex.length), daysOf(r.id).join(', '), r._by?.kind === 'trainer' && r._by.name ? t('from {0}', r._by.name) : null, edit ? folderOf(r) : null].filter(Boolean).join(' · ')

  return <>
    <div className="row between plan-sec-h plan-routines-bar">
      {routines.length > 0
        ? <button className="plan-textbtn" aria-pressed={edit} onClick={() => setEdit(e => !e)}>{edit ? t('Done') : t('Edit')}</button>
        : <span />}
      <Button size="sm" variant="tinted" icon="plus" data-tour="plan-new" onClick={addRoutine}>{t('New routine')}</Button>
    </div>
    {routines.length ? <>
      {edit
        ? <div className="list routine-list plan-routines is-editing" ref={reorder.listRef}>{routines.map((r, i) =>
          <div key={r.id} data-reorder-row className="item plan-routine" style={reorder.rowStyle(i)}>
            <button className="plan-minus" aria-label={t('Delete {0}', r.name)} title={t('Delete routine')} onClick={() => remove(r)}><Icon name="minus" /></button>
            <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
            <div className="grow"><div className="tt">{r.name}</div><div className="ss">{sub(r)}</div></div>
            {routines.length > 1 && <button className="plan-handle" aria-label={t('Move {0}', r.name)} title={t('Drag to reorder')}
              {...reorder.handle(i)}><Icon name="chevronsUpDown" /></button>}
          </div>)}</div>
        // Starred routines first, under Favourites (#327, lib/routine-favs.js): out of their
        // folder while starred, so each routine shows once. Edit still orders S.routines itself.
        : [...(routines.some(isFavRoutine) ? [{ folder: '', fav: true, routines: routines.filter(isFavRoutine) }] : []),
          ...groupRoutines(routines.filter(r => !isFavRoutine(r)))].map(g => {
          if (!g.routines.length) return null
          const open = !g.folder || (openFolders[g.folder.toLowerCase()] ?? folderOpen(g.folder))
          const list = open && <div key={'l' + (g.fav ? '*' : g.folder)} className="list routine-list plan-routines" data-folder={g.folder || undefined} data-favs={g.fav || undefined}>{g.routines.map(r => {
          const row = <div key={r.id} className="item plan-routine" {...tappable(() => nav('/plan/r/' + r.id))}>
            <span className="lrow-i"><Icon name={glyphOf(r.emoji)} /></span>
            <div className="grow"><div className="tt">{isFavRoutine(r) && <Icon name="starFill" className="fav-star" />}{r.name}</div><div className="ss">{sub(r)}</div></div>
            <MiniBodyMap routines={[r]} body={S.body} />
            <Icon name="chevronRight" className="chev" /></div>
          // Swipe (v1.3.11, Settings → Swipe actions): toward the start deletes with an Undo,
          // toward the end duplicates. Edit's minus and the routine's own page stay the way in
          // for a keyboard and a screen reader.
          return swipe
            ? <SwipeRow key={r.id} className="swrow-item" copyLabel={t('Duplicate')} deleteName={t('Delete {0}', said(r.name))} copyName={nameIn(r.name, t('Duplicate'))}
              onDelete={() => remove(r)} onCopy={() => duplicate(r)}
              flash={flash?.id === r.id ? flash.n : 0}>{row}</SwipeRow>
            : row
        })}</div>
          if (g.fav) return <div key="favs" className="plan-folder-sect plan-favs">
            <h4 className="sec plan-favs-h"><Icon name="starFill" className="fav-star" />{t('Favourites')}</h4>
            {list}
          </div>
          if (!g.folder) return list
          // A folder's header folds its routines away; where it was left is remembered here.
          return <div key={'f' + g.folder} className="plan-folder-sect">
            <button type="button" className="plan-folder" aria-expanded={open} onClick={() => toggleFolder(g.folder, !open)}>
              <Icon name="folder" /><span className="grow">{g.folder}</span><span className="n">{g.routines.length}</span>
              <Icon name="chevronRight" className="chev" />
            </button>
            {list}
          </div>
        })}
      <p className="sect-f">{edit ? t('Drag to reorder. Tap the minus to delete.') : t('Tap a routine to edit it. Reorder and delete are behind Edit.')}</p>
    </> : <>
      <EmptyState icon="clipboard" title={t('No routines yet.')} text={t('Make one, or grab the starter plan to get going.')}>
        <Button variant="tinted" icon="clipboard" onClick={starterPlanSheet}>{t('Load starter plan')}</Button>
      </EmptyState>
    </>}
  </>
}
