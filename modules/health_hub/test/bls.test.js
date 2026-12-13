import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-bls-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { BLS_FOODS, parseFoodCsv, parseExamplePortion } = await import('../src/nutrition/bls.js')
const { FOOD_BY_ID } = await import('../src/nutrition/data.js')
const calc = await import('../src/nutrition/calc.js')
const store = await import('../src/nutrition/store.js')

test('every BLS basic carries fibre, saturated fat, sugar, salt and a standard portion', () => {
  assert.ok(BLS_FOODS.length >= 50)
  for (const food of BLS_FOODS) {
    assert.ok(food.name, 'name')
    assert.ok(Number.isFinite(food.kcal100), `${food.id} kcal`)
    assert.ok(Number.isFinite(food.fiber100), `${food.id} fibre`)
    assert.ok(Number.isFinite(food.saturated100), `${food.id} saturated fat`)
    assert.ok(Number.isFinite(food.sugar100), `${food.id} sugar`)
    assert.ok(Number.isFinite(food.salt100), `${food.id} salt`)
    assert.ok(Number(food.exampleGrams) > 0, `${food.id} standard portion`)
    assert.ok(food.exampleLabel, `${food.id} portion label`)
  }
})

test('the documented example portions add up', () => {
  const apple = calc.nutrientsOf(FOOD_BY_ID.get('apple'), 1, 'Stück')
  assert.equal(apple.grams, 150)
  assert.equal(apple.kcal, 87)
  assert.equal(Math.round(apple.fiber_g), 4)

  const egg = calc.nutrientsOf(FOOD_BY_ID.get('egg'), 1, 'Stück')
  assert.equal(egg.grams, 55)
  assert.equal(egg.kcal, 74)

  const tomato = calc.nutrientsOf(FOOD_BY_ID.get('tomato'), 1, 'Stück')
  assert.equal(tomato.grams, 80)
  assert.equal(tomato.kcal, 18)

  const chicken = calc.nutrientsOf(FOOD_BY_ID.get('chicken_breast'), 150, 'g')
  assert.equal(chicken.kcal, 164)
})

test('fibre scales with any freely typed gram amount', () => {
  const oats = calc.nutrientsOf(FOOD_BY_ID.get('oats'), 60, 'g')
  assert.equal(oats.fiber_g, 6)
  const lentils = calc.nutrientsOf(FOOD_BY_ID.get('lentils'), 150, 'g')
  assert.equal(lentils.fiber_g, 11.9)
  const total = calc.sumNutrients([oats, lentils])
  assert.equal(total.fiber_g, 17.9)
})

test('saturated fat, sugar and salt scale into the line and the total', () => {
  const milk = calc.nutrientsOf(FOOD_BY_ID.get('milk'), 250, 'ml')
  assert.equal(milk.saturated_g, 2.5)
  assert.equal(milk.sugar_g, 12.3)
  assert.equal(milk.salt_g, 0.25)
  const cheese = calc.nutrientsOf(FOOD_BY_ID.get('cheese'), 30, 'g')
  assert.equal(cheese.saturated_g, 5.4)
  assert.equal(cheese.salt_g, 0.57)
  const total = calc.sumNutrients([milk, cheese])
  assert.equal(total.saturated_g, 7.9)
  assert.equal(total.sugar_g, 12.3)
  assert.equal(total.salt_g, 0.82)
})

test('parseExamplePortion reads the label and the grams', () => {
  assert.deepEqual(parseExamplePortion('1 mittelgroßer Apfel 150 g'), { grams: 150, label: '1 mittelgroßer Apfel' })
  assert.deepEqual(parseExamplePortion('1 Hühnerei 55 g'), { grams: 55, label: '1 Hühnerei' })
  assert.deepEqual(parseExamplePortion('100 ml'), { grams: 100, label: '100 ml' })
  assert.deepEqual(parseExamplePortion('1 Banane'), { grams: null, label: '1 Banane' })
})

test('the CSV import reads the documented column order and skips bad rows', () => {
  const csv = [
    'Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion',
    'Dinkelbrot;Getreide;250;9;3;42;6,5;1 Scheibe 50 g',
    'Linsen-Curry;Fertiggericht;120;6;4;14;7,2;1 Portion 300 g',
    ';Obst;50;1;0;10;2;100 g',
    'Kaputt;;0;0;0;0;0;100 g'
  ].join('\n')
  const out = parseFoodCsv(csv)
  assert.equal(out.foods.length, 2)
  assert.equal(out.skipped, 2)
  assert.equal(out.foods[0].name, 'Dinkelbrot')
  assert.equal(out.foods[0].fiber100, 6.5)
  assert.equal(out.foods[0].exampleGrams, 50)
  assert.equal(out.foods[0].exampleLabel, '1 Scheibe')
  assert.equal(out.foods[1].category, 'Fertiggericht')
})

test('an imported table is stored once and a second import refreshes it', () => {
  const csv = 'Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion\n' +
    'Test-Dinkelbrot;Getreide;250;9;3;42;6,5;1 Scheibe 50 g\n'
  const first = store.importFoods('u1', csv)
  assert.equal(first.imported, 1)
  const food = store.searchFoods('u1', 'Test-Dinkelbrot')[0]
  assert.equal(food.fiber100, 6.5)
  assert.equal(food.category, 'Getreide')
  assert.equal(food.exampleGrams, 50)
  assert.equal(food.source, 'csv')

  const changed = 'Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion\n' +
    'Test-Dinkelbrot;Getreide;255;9;3;43;7;1 Scheibe 50 g\n'
  store.importFoods('u1', changed)
  const refreshed = store.searchFoods('u1', 'Test-Dinkelbrot')
  assert.equal(refreshed.length, 1, 'no duplicate after a re-import')
  assert.equal(refreshed[0].kcal100, 255)
  assert.equal(refreshed[0].fiber100, 7)
})

test('a builder meal keeps the fibre it showed', () => {
  const meal = store.createMeal('u1', {
    day: '2026-12-13', slot: 'breakfast', source: 'builder',
    items: [{ foodId: 'oats', qty: 60, unit: 'g' }, { foodId: 'apple', qty: 1, unit: 'Stück' }]
  })
  assert.ok(meal.items.some(i => i.fiber_g > 0))
  assert.ok(meal.items.every(i => Number.isFinite(i.fiber_g)))
})

test('a builder meal keeps saturated fat, sugar and salt in its lines', () => {
  const meal = store.createMeal('u1', {
    day: '2026-12-13', slot: 'breakfast', source: 'builder',
    items: [{ foodId: 'milk', qty: 250, unit: 'ml' }, { foodId: 'cheese', qty: 30, unit: 'g' }]
  })
  const milk = meal.items.find(i => i.name.startsWith('Milch'))
  const cheese = meal.items.find(i => i.name.startsWith('Gouda'))
  assert.equal(milk.saturated_g, 2.5)
  assert.equal(milk.sugar_g, 12.3)
  assert.equal(milk.salt_g, 0.25)
  assert.equal(cheese.saturated_g, 5.4)
  assert.equal(cheese.salt_g, 0.57)
})
