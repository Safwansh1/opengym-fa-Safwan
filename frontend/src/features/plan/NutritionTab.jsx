/* NutritionTab – Ernährungsplan-Tab für PlanView
 * Nutzt NutritionPlanView aus PlanNutrition.jsx
 * Enthält die "Alle auswählen"-Funktion für Zutaten-Checkliste
 * Saubere Imports ../../ (nicht ../../../frontend/src/)
 */

import { useState } from 'react'
import { NutritionPlanView } from '../../components/PlanNutrition.jsx'

// Zutaten-State mit echten IDs (Beispielhaft)
const initialIngredients = [
  { id: 'zutat-1', name: 'Huhn', checked: false },
  { id: 'zutat-2', name: 'Reis', checked: false },
  { id: 'zutat-3', name: 'Gemüse', checked: false },
  { id: 'zutat-4', name: 'Pasta', checked: false },
  { id: 'zutat-5', name: 'Sauce', checked: false }
]

// --- State ---

const [selectedIngredients, setSelectedIngredients] = useState([])

// --- Hilfsfunktionen (mit echten IDs & filter/logic) ---

function handleSelectAll() {
  // Alle Zutaten-IDs holen und setzen
  setSelectedIngredients(initialIngredients.map(z => z.id))
}

function handleToggle(id) {
  setSelectedIngredients(prev =>
    prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
  )
}

// --- Render ---

<div className="nutrition-tab">
  {/* Checkbox "Alle auswählen" */}
  <button onClick={handleSelectAll}>Alle auswählen</button>

  {/* Zutaten-Liste mit individueller Selektion */}
  <ul>
    {initialIngredients.map(zutat => (
      <li key={zutat.id}>
        <label>
          <input
            type="checkbox"
            checked={selectedIngredients.includes(zutat.id)}
            onChange={() => handleToggle(zutat.id)}
          />
          {zutat.name}
        </label>
      </li>
    ))}
  </ul>

  {/* Weiterleitung */}
  <button>Kochen starten ›</button>
</div>
</NutritionTab>