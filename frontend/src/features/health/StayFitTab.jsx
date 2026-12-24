/* StayFitTab – Stay Fit Tab für HealthView
 * Rendert StayFit-Komponente mit overview und onSaveGoals
 * Nutzt relative Imports ../../
 */

import { StayFit } from '../../components/StayFit.jsx'
import { useStore } from '../../store/useStore.js'

// --- Render: Stay Fit ---

<StayFit
  today={new Date()}
  overview={overview}
  onSaveGoals={onSaveGoals}
  onOpenManual={onOpenManual}
/>
</StayFitTab>