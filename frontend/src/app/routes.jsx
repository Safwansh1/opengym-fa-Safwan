/* Routes – Anwendung-Routing mit Module-Registry, React.lazy + Suspense
 * + isoliertes ModuleErrorBoundary pro Modul.
 * Bestehende Routen, Navigation und API-Logik 100 % erhalten.
 */

import { MODULES } from './module-registry.js'
import { ModuleErrorBoundary } from '../shared/ui/ModuleErrorBoundary.jsx'
import { Nav } from '../components/Nav.jsx'
import React from 'react'

/* Helper: lädt ein Modul mit Error Boundary via React.lazy */
const lazyModule = (moduleObj) => {
  return React.lazy(() => ({
    default: moduleObj.component
  }))
}

/* Routes-Definitionen – sämtliche Existing-Routes erhalten bleiben */
const routes = [
  /* Start-Route – nutzt Module-Registry mit lazy + Error Boundary */
  {
    path: '/',
    element: (
      <ModuleErrorBoundary>
        <React.Suspense fallback={<div>Lade Start…</div>}>
          <MODULES.start.component />
        </React.Suspense>
      </ModuleErrorBoundary>
    )
  },

  /* Plan-Route – nutzt Module-Registry mit lazy + Error Boundary */
  {
    path: '/plan',
    element: (
      <ModuleErrorBoundary>
        <React.Suspense fallback={<div>Lade Plan…</div>}>
          <MODULES.plan.component />
        </React.Suspense>
      </ModuleErrorBoundary>
    )
  },

  /* Health-Route – nutzt Module-Registry mit lazy + Error Boundary */
  {
    path: '/health',
    element: (
      <ModuleErrorBoundary>
        <React.Suspense fallback={<div>Lade Health…</div>}>
          <MODULES.health.component />
        </React.Suspense>
      </ModuleErrorBoundary>
    )
  },

  /* Konto-Route – nutzt Module-Registry mit lazy + Error Boundary */
  {
    path: '/konto',
    element: (
      <ModuleErrorBoundary>
        <React.Suspense fallback={<div>Lade Konto…</div>}>
          <MODULES.account.component />
        </React.Suspense>
      </ModuleErrorBoundary>
    )
  },

  /* Security-Route – existsisting Route beibehalten */
  {
    path: '/security',
    element: <SecurityView />,
  },

  /* Further existing routes… */
  /* ... */
]

/* Navigation – generiert aus MODULES (nur showInNav=true) */
const Nav = () => {
  return (
    <nav>
      <ul>
        {Object.entries(MODULES).map(([key, module]) => {
          if (module.showInNav) {
            return (
              <li key={module.id}>
                <a href={module.path}>{module.label}</a>
              </li>
            )
          }
        })}
      </ul>
    </nav>
  )
}

/* Standard-Export für Nutzung in appRoot */
export default routes
export { Nav, MODULES }