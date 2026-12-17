// @vitest-environment happy-dom
// The Schritt-für-Schritt cook assistant: the ingredient check, the missing
// ingredients going to the shopping list, and the step photos.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CookAssistant } from './CookAssistant.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root, addMissing, onEnter, unmounted
const meal = {
  title: 'Protein-Haferbrei',
  ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }, { name: 'Milch', qty: 250, unit: 'ml' }],
  steps: [
    { title: 'Kochen', desc: 'Alles aufkochen', img: 'https://example.com/1.jpg' },
    { title: 'Anrichten', desc: 'Alles servieren' }
  ],
  perServing: { kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 12 }
}

const render = async () => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(<CookAssistant meal={meal} onClose={() => {}} onAddMissing={addMissing} onEnter={onEnter} />) })
  await act(async () => {})
}

beforeEach(() => {
  addMissing = vi.fn(async () => {})
  onEnter = vi.fn(async () => {})
})
afterEach(() => {
  act(() => { root.unmount() })
  host.remove()
})

describe('CookAssistant', () => {
  it('checks all ingredients, then sends the unchecked ones to the shopping list', async () => {
    await render()
    expect(host.textContent).toContain('Koch für 1 Person')
    await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent.includes('Alles einchecken')).click() })
    // Uncheck the first ingredient, so it is "missing".
    const box = host.querySelector('input[type="checkbox"]')
    await act(async () => { box.click() })
    await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent.includes('Weiter zur Vorbereitung')).click() })
    expect(addMissing).toHaveBeenCalledWith([{ name: 'Haferflocken', qty: 60, unit: 'g' }])
    expect(host.textContent).toContain('Schritt 1 von 2')
  })

  it('shows each step with its picture and the last step offers the portion entry', async () => {
    await render()
    await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent.includes('Alles einchecken')).click() })
    await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent.includes('Weiter zur Vorbereitung')).click() })
    // Step 1 has the picture; step 2 (the last) shows the portion values and the entry button.
    expect(host.querySelector('img.cook-step-img')).toBeTruthy()
    expect(host.textContent).toContain('Kochen')
    await act(async () => { [...host.querySelectorAll('button')].find(b => b.textContent.trim() === 'Weiter').click() })
    expect(host.textContent).toContain('Anrichten')
    expect(host.textContent).toContain('Du isst 1 Portion')
    expect(host.textContent).toContain('✓ Abschließen & in Stay Fit für heute eintragen')
  })
})
