/* ModuleErrorBoundary – isolierte Fehler-Behandlung pro Modul
 * Erkennt Fehler nur innerhalb eines einzelnen Moduls ab,
 * damit Start/Plan/Health/Konto niemals komplett zusammenbrechen.
 *
 * Als class Component mit render()-Methode, benannt + default exportiert.
 */

import React from 'react'

export class ModuleErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    // Zustand auf "Fehler-Zustand" setzen
    return { hasError: true, error }
  }

  render() {
    if (this.state.hasError) {
      // Lokaler Fehler-Display – bricht App nicht herunter
      return (
        <div className="module-error-boundary">
          <h3>Modulfehler</h3>
          <p>Es gab ein Problem in diesem Modul. Die Seite wurde neu geladen.</p>
          <button onClick={() => window.location.reload()}>Seite neu laden</button>
        </div>
      )
    )
    // Normaler Render – weitergereichte Props an das Modul
    return this.props.children
  }
}

export default ModuleErrorBoundary
export { ModuleErrorBoundary }