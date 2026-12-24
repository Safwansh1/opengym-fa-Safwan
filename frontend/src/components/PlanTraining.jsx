/* Day-centric Trainingsplan tab in Plan: weekday strip, collapsible training window,
 * today's session and indoor routines, plus the seven glass cards of "Diese Woche (Mo–So)".
 * The original Schedule/Routines screens stay reachable below in "Weitere Plan-Optionen". */
import { useState } from 'react'
import { DE_DAYS, DE_DAYS_SHORT, moveWeekdayTo } from '../lib/plan-overview.js'
import { exCount, isoOf, startOfWeek, weekDayOffset, weekOrder, weekStartOf, todayISO, uid } from '../lib/format.js'
import { t } from '../lib/i18n.js'
import { addDaysIso, calendarNote } from '../lib/dayflow.js'
import { daySessionsStatus } from '../lib/day-sessions.js'
import { deriveSessionName } from '../lib/session-merge.js'
import { planWindow, windowForDay, windowLabel, fmtHHMM } from '../lib/training-window.js'
import { indoorSlots, indoorGroup, addIndoorRoutine, indoorNotifyOn } from '../lib/indoor-routines.js'
import { startOrPreview } from './StartSheets.jsx'
import { menuSheet, dayAssignSheet } from '../sheets.jsx'
import { useUI } from '../store/useUI.js'
import Icon from './Icon.jsx'
import { Button, Row, Section, Switch } from './ui.jsx'
import { DEFAULT_GLYPH } from '../lib/glyphs.js'

function newRoutine(update, nav) {
  const r = { id: uid(), name: t('New routine'), emoji: DEFAULT_GLYPH, ex: [] }
  update(s => { s.routines.push(r) })
  nav('/plan/r/' + r.id)
}

export default function PlanTraining({ S, update, nav, advanced }) {
  const today = todayISO()
  const ws = weekStartOf(S)
  const order = weekOrder(ws)
  const [weekOffset, setWeekOffset] = useState(0)
  const [selDow, setSelDow] = useState(() => new Date().getDay())
  const [windowOpen, setWindowOpen] = useState(false)
  const [skipped, setSkipped] = useState({})
  const [indoorMove, setIndoorMove] = useState(null)
  const [moreOpen, setMoreOpen] = useState(false)

  const weekStartIso = addDaysIso(isoOf(startOfWeek(today, ws)), weekOffset * 7)
  const isoForDow = d => addDaysIso(weekStartIso, weekDayOffset(d, ws))
  const selIso = isoForDow(selDow)
  const pos = weekDayOffset(selDow, ws)
  const stepDay = delta => {
    const nextPos = pos + delta
    if (nextPos < 0) { setWeekOffset(w => w - 1); setSelDow(order[6]) }
    else if (nextPos > 6) { setWeekOffset(w => w + 1); setSelDow(order[0]) }
    else setSelDow(order[nextPos])
  }
  const skipKey = 'train:' + selIso
  const skippedTrain = !!skipped[skipKey]
  const setSkip = (key, on) => setSkipped(s => ({ ...s, [key]: on }))

  const sessions = daySessionsStatus(S, selIso)
  const globalWin = planWindow(S, selIso)
  const dayWin = windowForDay(S, selIso, today)
  const shownWin = dayWin || globalWin || { start: 1050, end: 1140 }
  const winLabel = windowLabel(shownWin)
  const winNote = calendarNote(dayWin, selIso)
  const todayDow = new Date().getDay()
  const isToday = selDow === todayDow && weekOffset === 0

  const setWindowTime = (key, value) => {
    if (!value) return
    update(s => {
      const w = planWindow(s, selIso) || { start: 1050, end: 1140 }
      s.trainWindow = key === 'start' ? { start: value, end: fmtHHMM(w.end) } : { start: fmtHHMM(w.start), end: value }
    })
  }

  const moveSession = (ids, name) => menuSheet({
    title: 'Verschieben',
    subtitle: `${name} auf einen anderen Tag legen`,
    items: [
      ...order.filter(d => d !== selDow).map(d => ({
        icon: 'calendar',
        label: `${DE_DAYS[d]} (${DE_DAYS_SHORT[d]})`,
        sub: `${isoForDow(d)}`,
        onClick: () => {
          update(s => moveWeekdayTo(s, selDow, d, selIso, isoForDow(d)))
          setSkip(skipKey, false)
          useUI.getState().toast(`${name} auf ${DE_DAYS[d]} verschoben`)
        },
      })),
      { icon: 'swap', label: 'Tag neu zuweisen…', sub: 'Routine oder Ruhetag für diesen Tag wählen', onClick: () => dayAssignSheet(selDow) },
    ],
  })

  const start = slot => {
    if (slot.builtIn) update(s => { addIndoorRoutine(s, slot.slot) })
    const routine = useStoreRoutine(S, slot.routineId)
    if (routine && (routine.ex || []).length) startOrPreview([slot.routineId])
    else nav('/plan/r/' + slot.routineId)
  }
  const setIndoorTime = (slot, key, value) => value && update(s => {
    const cur = s.indoorTimes?.[slot.slot] || { start: slot.start, end: slot.end }
    s.indoorTimes = { ...(s.indoorTimes || {}), [slot.slot]: { ...cur, [key]: value } }
    const routine = s.routines.find(r => r.id === slot.id)
    if (routine) { if (key === 'start') routine.winStart = value; else routine.winEnd = value }
  })

  const indoor = indoorSlots(S)
  const trainReminderOn = !!S.reminder?.on
  const setTrainReminder = v => update(s => { s.reminder = { ...(s.reminder || { on: false, time: '08:00' }), on: v } })

  return <div className="plan-training">
    {/* Weekday strip with today marked, arrows step through the week. */}
    <div className="plan-daynav">
      <button type="button" className="plan-arrow" aria-label="Vorheriger Tag" onClick={() => stepDay(-1)}><Icon name="chevronLeft" size={16} /></button>
      <div className="plan-daystrip" role="tablist" aria-label="Wochentag">
        {order.map(d => {
          const dayIso = isoForDow(d)
          const has = daySessionsStatus(S, dayIso).some(s => s.routines.length)
          return <button key={d} type="button" role="tab" aria-selected={selDow === d}
            className={'plan-daychip' + (selDow === d ? ' on' : '') + (d === todayDow && weekOffset === 0 ? ' today' : '') + (has ? ' active' : '')}
            onClick={() => setSelDow(d)}>
            <span>{DE_DAYS_SHORT[d]}</span>
            <small>{dayIso.slice(8)}.</small>
            {d === todayDow && weekOffset === 0 && <i className="plan-today-mark" aria-label="Heute" />}
          </button>
        })}
      </div>
      <button type="button" className="plan-arrow" aria-label="Nächster Tag" onClick={() => stepDay(1)}><Icon name="chevronRight" size={16} /></button>
    </div>

    {/* Collapsible training window with live Von / Bis inputs. */}
    <div className="plan-window-card card">
      <button type="button" className="plan-window-toggle" aria-expanded={windowOpen} onClick={() => setWindowOpen(o => !o)}>
        <span className="plan-window-ico"><Icon name="clock" size={18} /></span>
        <span className="plan-window-text"><b>⏱ Fenster {winLabel || '17:30–19:00'}</b>
          <small>{DE_DAYS[selDow]}{isToday ? ' (Heute)' : ''} · {isoForDow(selDow)}</small></span>
        <span className="plan-caret" aria-hidden="true">{windowOpen ? '▴' : '▾'}</span>
      </button>
      {windowOpen && <div className="plan-window-fields">
        <label>Von <input type="time" className="timef" value={fmtHHMM(shownWin.start)} aria-label="Von"
          onChange={e => setWindowTime('start', e.target.value)} /></label>
        <label>Bis <input type="time" className="timef" value={fmtHHMM(shownWin.end)} aria-label="Bis"
          onChange={e => setWindowTime('end', e.target.value)} /></label>
        <button type="button" className="plan-textlink" onClick={() => nav('/health-hub/account?sub=tagesablauf')}>
          ⏰ Tagesablauf &amp; Kalender
        </button>
      </div>}
      {winNote && <div className="plan-win-note">{winNote}</div>}
    </div>

    {/* Selected day's training sessions. */}
    {sessions.length > 0 && !skippedTrain ? sessions.map((session, i) => {
      const name = deriveSessionName(session.routines.map(r => r.name))
      const totalEx = session.routines.reduce((n, r) => n + (r.ex || []).length, 0)
      const ids = session.ids
      return <div key={ids.join('+') + ':' + i} className="plan-session-card card">
        <div className="plan-session-top">
          <span className="plan-session-ico"><Icon name="dumbbell" size={20} /></span>
          <div className="plan-session-main">
            <div className="plan-session-title">{name}{isToday ? ' (Heute)' : ''}</div>
            <div className="plan-session-sub">{exCount(totalEx)}{winLabel ? ` · ${winLabel} Uhr` : ''}</div>
          </div>
          <button type="button" className="plan-play" aria-label={`Los: ${name}`} onClick={() => startOrPreview(ids)}>▶ Los</button>
        </div>
        <div className="plan-card-actions">
          <button type="button" className="plan-action" onClick={() => moveSession(ids, name)}>Verschieben</button>
          <button type="button" className="plan-action" onClick={() => setSkip(skipKey, true)}>Heute keine Lust</button>
          <label className="plan-remind"><Switch checked={trainReminderOn} onChange={setTrainReminder} /><span>Erinnerung</span></label>
        </div>
      </div>
    }) : <div className="plan-session-card card is-rest">
      <div className="plan-session-top">
        <span className="plan-session-ico rest"><Icon name="moon" size={20} /></span>
        <div className="plan-session-main">
          <div className="plan-session-title">Ruhetag{isToday ? ' (Heute)' : ''}</div>
          <div className="plan-session-sub">{skippedTrain ? 'Keine Lust, morgen wieder.' : 'Kein Training an diesem Tag geplant'}</div>
        </div>
        {skippedTrain
          ? <button type="button" className="plan-undo-btn" onClick={() => setSkip(skipKey, false)}>Doch machen</button>
          : <button type="button" className="plan-action" onClick={() => dayAssignSheet(selDow)}>+ Training planen</button>}
      </div>
    </div>}

    {/* Indoor morning & evening routines, every day of the week. */}
    {indoor.map(slot => {
      const key = `indoor:${slot.slot}:${selIso}`
      const isSkipped = !!skipped[key]
      return <div key={slot.slot} className={'plan-indoor-card card' + (isSkipped ? ' skipped' : '')}>
        <div className="plan-session-top">
          <span className="plan-session-ico indoor">{slot.emoji === 'sunrise' ? '☀️' : '🌙'}</span>
          <div className="plan-session-main">
            <div className="plan-session-title">{slot.title.replace(/^[^\s]+\s/, '')}{isToday ? ' (Heute)' : ''}</div>
            <div className="plan-session-sub">{slot.start}–{slot.end} Uhr · {slot.minutes} Min. · {slot.focus}</div>
          </div>
          {!isSkipped && <button type="button" className="plan-play" aria-label={`Los: ${slot.title}`} onClick={() => start(slot)}>▶ Los</button>}
        </div>
        {isSkipped
          ? <div className="plan-card-actions"><button type="button" className="plan-undo-btn" onClick={() => setSkip(key, false)}>Doch machen</button></div>
          : <div className="plan-card-actions">
            <button type="button" className="plan-action" aria-expanded={indoorMove === slot.slot}
              onClick={() => setIndoorMove(m => m === slot.slot ? null : slot.slot)}>Verschieben</button>
            <button type="button" className="plan-action" onClick={() => setSkip(key, true)}>Heute keine Lust</button>
            <label className="plan-remind"><Switch checked={indoorNotifyOn(S)} onChange={v => update(s => { s.indoorNotify = v })} /><span>Erinnerung</span></label>
          </div>}
        {indoorMove === slot.slot && !isSkipped && <div className="plan-window-fields">
          <label>Von <input type="time" className="timef" value={slot.start} aria-label={`${slot.title} Von`}
            onChange={e => setIndoorTime(slot, 'start', e.target.value)} /></label>
          <label>Bis <input type="time" className="timef" value={slot.end} aria-label={`${slot.title} Bis`}
            onChange={e => setIndoorTime(slot, 'end', e.target.value)} /></label>
        </div>}
      </div>
    })}

    <h3 className="plan-block-h">Diese Woche (Mo–So)</h3>
    <div className="plan-week-grid">
      {order.map(d => {
        const dayIso = isoForDow(d)
        const daySessions = daySessionsStatus(S, dayIso)
        const active = daySessions.filter(s => s.routines.length)
        const names = active.map(s => deriveSessionName(s.routines.map(r => r.name))).join(' + ')
        const dow = d === todayDow && weekOffset === 0
        const firstIds = active.flatMap(s => s.ids)
        return <div key={d} className={'plan-week-card card tap-host' + (active.length ? ' active' : ' rest') + (selDow === d ? ' sel' : '')}>
          <button type="button" className="plan-week-main tap-main" onClick={() => setSelDow(d)}>
            <div className="plan-week-day">{DE_DAYS_SHORT[d]} {dow && <small>(Heute)</small>}</div>
            <div className="plan-week-name">{active.length ? names : 'Ruhetag'}</div>
          </button>
          <div className="plan-week-foot">
            <span>{active.length ? `${active.length} ${active.length === 1 ? 'Einheit' : 'Einheiten'}` : 'Erholung'}</span>
            {active.length > 0 && <button type="button" className="plan-week-play" aria-label={`Los: ${names}`}
              onClick={() => startOrPreview(firstIds)}>▶ Los</button>}
          </div>
        </div>
      })}
    </div>

    {/* The original Schedule/Routines screens stay mounted inside a visually collapsed panel,
        so every advanced option works exactly as before once opened. */}
    <div className="plan-more">
      <button type="button" className="plan-more-toggle" aria-expanded={moreOpen}
        onClick={() => setMoreOpen(o => !o)}>
        Weitere Plan-Optionen <span aria-hidden="true">{moreOpen ? '▾' : '▸'}</span>
      </button>
      <div className={'plan-more-body' + (moreOpen ? '' : ' shut')}>
        <div className="plan-more-row">
          <span>Feste Woche | Rotation</span>
          <span className="plan-more-hint">Modus, Fenster, Routinen &amp; Kalender</span>
        </div>
        <div className="plan-more-row">
          <span>Übersicht</span>
          <Button size="sm" variant="tinted" icon="plus" onClick={() => newRoutine(update, nav)}>+ Neue Routine</Button>
        </div>
        {advanced}
      </div>
    </div>
  </div>
}

const useStoreRoutine = (S, id) => (S.routines || []).find(r => r.id === id)

/** The original Indoor section (custom indoor routines + reminder), kept for the advanced view. */
export function IndoorSection({ S, update, nav }) {
  const slots = indoorSlots(S)
  const custom = indoorGroup(S).filter(x => !x.builtIn)
  const start = slot => {
    if (slot.builtIn) update(s => { addIndoorRoutine(s, slot.slot) })
    const id = slot.routineId
    const routine = useStoreRoutine(S, id)
    if (routine && (routine.ex || []).length) startOrPreview([id])
    else nav('/plan/r/' + id)
  }
  const setTime = (slot, key, value) => value && update(s => {
    const cur = s.indoorTimes?.[slot.slot] || { start: slot.start, end: slot.end }
    s.indoorTimes = { ...(s.indoorTimes || {}), [slot.slot]: { ...cur, [key]: value } }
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
