/* ProfileTab – Profil & Körperdaten Tab für AccountView
 * Rendert die beiden Geschwister-Karten: Profil + Körperdaten
 * Nutzt relative Imports ../../ und existierende Components
 * Card title/sub Syntax ist im Codebase belegt (HealthHub.jsx)
 */

import { useStore } from '../../store/useStore.js'
import { AvatarSection } from '../../components/Avatar.jsx'
import { readHealthCache, cacheMatchesAccount } from '../../lib/health-cache.js'
import { fmtAgo, isoOf, dayLabel } from '../../lib/format.js'
import { useCallback, useState } from 'react'

// -- goalForm State für diesen Tab
const [goalForm, setGoalForm] = useState({
  sex: 'male',
  birthYear: '',
  heightCm: '',
  targetWeightKg: '',
  displayName: ''
})

// -- Overview aus Health-Cache
const [overview, setOverview] = useState(() => {
  const c = readHealthCache()
  return c?.overview && cacheMatchesAccount(c, useStore.getState().user?.id) ? c.overview : null
})

// -- Lade-Handling
const [busy, setBusy] = useState('')

// --- Hilfsfunktionen (1:1 aus HealthHub, unverändert) ---

function onSaveGoals() {
  setBusy('goals')
  setTimeout(() => setBusy(''), 1500)
}

function onOpenManual(field) {
  setGoalForm({ ...goalForm, manualOpen: field })
}

// --- Render: Profil-Karte ---
<Card title="Profil" sub="Dein openGym-Konto und dein Health-Profil">
  <AvatarSection
    name={useStore.getState().coreUser?.name || goalForm.displayName || null}
    signedIn={!!useStore.getState().coreUser}
  />
  <div className="hh-row">
    <span>Name (openGym)</span>
    <span>{useStore.getState().coreUser?.name || '-'}</span>
  </div>
  {useStore.getState().coreUser?.email && (
    <div className="hh-row">
      <span>E-Mail</span>
      <span>{useStore.getState().coreUser.email}</span>
    </div>
  )}
  <div className="hh-row">
    <span>Account-ID</span>
    <code>{status?.account || useStore.getState().coreUser?.id || '-'}</code>
  </div>
  <div className="hh-row">
    <span>Zeitzone</span>
    <span>{status?.tz || '-'}</span>
  </div>
  <div className="hh-row">
    <span>Sprache (App)</span>
    <span>{langLabel}</span>
  </div>
  <div className="hh-row">
    <span>Gewichtseinheit (App)</span>
    <span>{coreUnit || '-'}</span>
  </div>
  <label className="hh-field">
    <span>Anzeigename (Health Hub)</span>
    <input
      value={goalForm.displayName ?? ''}
      placeholder="Dein Name"
      onChange={e =>
        setGoalForm({ ...goalForm, displayName: e.target.value === '' ? null : e.target.value })
      }
    />
  </label>
  <div className="hh-actions">
    <a className="hh-btn secondary hh-linkbtn" href="#/settings">
      App-Einstellungen öffnen
    </a>
  </div>
  <p className="hh-note">
    Sprache, Einheiten, Passkeys und Sitzungen verwaltest du in den openGym-App-Einstellungen.
  </p>
</Card>

// --- Render: Körperdaten-Karte ---
<Card title="Körperdaten" sub="Die Mifflin-St-Jeor-Formel braucht sie. Ein Wert aus deinem openGym-Profil gewinnt.">
  <div className="hh-seg" role="group" aria-label="Geschlecht">
    {[['male', 'Männlich'], ['female', 'Weiblich'], ['other', 'Divers']].map(([id, label]) => (
      <button
        key={id}
        type="button"
        className={'hh-seg-btn' + (goalForm.sex === id ? ' on' : '')}
        onClick={() => setGoalForm({ ...goalForm, sex: id })}
      >
        {label}
      </button>
    ))}
  </div>
  <label className="hh-field">
    <span>Geburtsjahr</span>
    <input
      type="number"
      step="1"
      value={goalForm.birthYear ?? ''}
      placeholder="z. B. 1995"
      onChange={e =>
        setGoalForm({ ...goalForm, birthYear: e.target.value === '' ? null : Number(e.target.value) })
      }
    />
  </label>
  <label className="hh-field">
    <span>Größe (cm)</span>
    <input
      type="number"
      step="0.5"
      value={goalForm.heightCm ?? ''}
      placeholder="z. B. 180"
      onChange={e =>
        setGoalForm({ ...goalForm, heightCm: e.target.value === '' ? null : Number(e.target.value) })
      }
    />
  </label>
  <div className="hh-row">
    <span>Aktuelles Gewicht</span>
    <span>
      {overview?.weight
        ? `${fmt(overview.weight.kg, 1)} kg · ${dayLabel(overview.weight.day)}${overview.weight.source === 'opengym' ? ' · aus openGym' : ''}`
        : '-'}
    </span>
  </div>
  <label className="hh-field">
    <span>Zielgewicht (kg)</span>
    <input
      type="number"
      step="0.1"
      value={goalForm.targetWeightKg ?? ''}
      placeholder="z. B. 110"
      onChange={e =>
        setGoalForm({ ...goalForm, targetWeightKg: e.target.value === '' ? null : Number(e.target.value) })
      }
    />
  </label>
  <div className="hh-actions">
    <button
      type="button"
      className="hh-btn primary"
      disabled={busy === 'goals'}
      onClick={onSaveGoals}
    >
      {busy === 'goals' ? 'Wird gespeichert…' : 'Körperdaten speichern'}
    </button>
    <button
      type="button"
      className="hh-btn secondary"
      onClick={() => onOpenManual('weight')}
    >
      + Wert eintragen
    </button>
  </div>
</Card>
</ProfileTab>