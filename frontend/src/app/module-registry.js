/* Module-Registry – zentrale Anmeldestelle MODULES für alle 6 Bereiche
 * Relative Imports zeigen 1 Ebene hoch von frontend/src/app/ → ../features/...
 * Jeder Eintrag: id, label, path, icon, component (lazy-loaded),
 * showInNav, showInStats, showInSettings.
 */

export const MODULES = {
  // 1. Start-Bereich
  start: {
    id: 'start',
    label: 'Start',
    icon: 'dashboard',
    path: '/',
    component: () => import('../features/start/StartView.jsx'),
    showInNav: true,
    showInStats: false,
    showInSettings: true
  },

  // 2. Plan-Bereich
  plan: {
    id: 'plan',
    label: 'Trainingsplan',
    icon: 'dumbbell',
    path: '/plan',
    component: () => import('../features/plan/PlanView.jsx'),
    showInNav: true,
    showInStats: false,
    showInSettings: false
  },

  // 3. Stats-Bereich
  stats: {
    id: 'stats',
    label: 'Statistik',
    icon: 'chart',
    path: '/stats',
    component: () => import('../features/stats/StatsView.jsx'),
    showInNav: false,
    showInStats: true,
    showInSettings: false
  },

  // 4. Übungen-Bereich
  exercises: {
    id: 'exercises',
    label: 'Übungen',
    icon: 'salad',
    path: '/library',
    component: () => import('../features/exercises/Library.jsx'),
    showInNav: true,
    showInStats: false,
    showInSettings: false
  },

  // 5. Health-Bereich
  health: {
    id: 'health',
    label: 'Health Hub',
    icon: 'heart',
    path: '/health',
    component: () => import('../features/health/HealthView.jsx'),
    showInNav: true,
    showInStats: false,
    showInSettings: true
  },

  // 6. Konto-Bereich
  account: {
    id: 'account',
    label: 'Konto',
    icon: 'user',
    path: '/konto',
    component: () => import('../features/account/AccountView.jsx'),
    showInNav: true,
    showInStats: false,
    showInSettings: true
  }
}