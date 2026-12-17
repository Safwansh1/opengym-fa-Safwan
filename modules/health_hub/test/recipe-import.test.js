import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-recipe-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'

const { importRecipes, getRecipe, listRecipes } = await import('../src/nutrition/store.js')

const PAYLOAD = [
  {
    title: 'Gericht mit Foto',
    imageUrl: 'https://example.com/dish.jpg',
    steps: [
      { title: 'Vorbereiten', desc: 'Alles vorbereiten', img: 'https://example.com/step1.jpg' },
      'Den Rest anmachen.'
    ]
  }
]

test('importRecipes keeps the dish photo and the step photos', () => {
  const created = importRecipes('u1', PAYLOAD)
  assert.equal(created.length, 1)
  assert.equal(created[0].imageUrl, 'https://example.com/dish.jpg')
  assert.equal(created[0].source, 'import')
  const steps = created[0].steps
  assert.equal(steps.length, 2)
  assert.deepEqual(steps[0], { title: 'Vorbereiten', desc: 'Alles vorbereiten', img: 'https://example.com/step1.jpg' })
  assert.equal(steps[1], 'Den Rest anmachen.')
  const found = listRecipes('u1').find(r => r.title === 'Gericht mit Foto')
  assert.equal(found.imageUrl, 'https://example.com/dish.jpg')
  const one = getRecipe('u1', found.id)
  assert.equal(one.steps[0].img, 'https://example.com/step1.jpg')
})

test('createRecipe accepts step objects and an imageUrl', async () => {
  const { createRecipe } = await import('../src/nutrition/store.js')
  const r = createRecipe('u1', {
    title: 'Manuell mit Foto',
    imageUrl: 'https://example.com/manual.jpg',
    ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }],
    steps: [{ title: 'Mischen', desc: 'Alles mischen', img: 'https://example.com/m.jpg' }]
  })
  assert.equal(r.imageUrl, 'https://example.com/manual.jpg')
  assert.equal(r.steps[0].img, 'https://example.com/m.jpg')
})
