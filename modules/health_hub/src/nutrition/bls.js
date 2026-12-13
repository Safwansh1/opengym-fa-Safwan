/* The BLS 4.0 basics behind the ingredient builder.
 *
 * Every food stores its values per 100 g or 100 ml: kcal, protein, carbohydrates, fat and
 * fibre, plus the standard portion a person pictures ("1 mittelgroßer Apfel", "1 Hühnerei").
 * The portion is what the builder offers as a one-tap chip; the gram field stays free, so any
 * amount is one keystroke away. A custom or imported CSV food uses the same shape.
 *
 * The numbers are rounded to the precision a kitchen scale can use, not to a laboratory
 * decimal. They are the everyday BLS values; the exact table changes with variety and cut.
 */

const food = (id, name, category, kcal100, protein100, carbs100, fat100, fiber100, exampleGrams, exampleLabel, extra = {}) => ({
  id, name, category, basis: 'g',
  kcal100, protein100, carbs100, fat100, fiber100,
  exampleGrams, exampleLabel,
  ...extra
})

const piece = (grams, label = 'Stück') => ({ gramsPerPiece: grams, pieceLabel: label })

const BASICS = [
  // Fleisch, Fisch, Ei
  food('chicken_breast', 'Hähnchenbrust', 'Fleisch', 109, 23.1, 0, 1.9, 0, 150, '1 Hähnchenbrustfilet', piece(150, 'Filet')),
  food('turkey_breast', 'Putenbrust', 'Fleisch', 111, 24.1, 0, 1.2, 0, 150, '1 Putenschnitzel', piece(150, 'Schnitzel')),
  food('beef_mince', 'Rinderhackfleisch (5 %)', 'Fleisch', 137, 21, 0, 5, 0, 150, '1 Portion (150 g)'),
  food('beef_steak', 'Rinderhüftsteak', 'Fleisch', 142, 23, 0, 5, 0, 150, '1 Steak (150 g)', piece(150, 'Steak')),
  food('salmon', 'Lachsfilet', 'Fisch', 208, 20, 0, 13, 0, 150, '1 Lachsfilet', piece(150, 'Filet')),
  food('salmon_wild', 'Wildlachs', 'Fisch', 182, 20, 0, 11, 0, 150, '1 Wildlachsfilet', piece(150, 'Filet')),
  food('tuna_can', 'Thunfisch im eigenen Saft', 'Fisch', 116, 26, 0, 1, 0, 120, '1 kleine Dose (120 g)'),
  food('egg', 'Ei', 'Eier & Milch', 134, 12.6, 0.7, 9.3, 0, 55, '1 Hühnerei', piece(55)),

  // Milchprodukte und pflanzliche Eiweiße
  food('greek_yogurt', 'Griechischer Joghurt (2 %)', 'Eier & Milch', 73, 10, 3.6, 2, 0, 150, '1 Becher (150 g)'),
  food('skyr', 'Skyr natur', 'Eier & Milch', 64, 11, 4, 0.2, 0, 150, '1 Becher (150 g)'),
  food('quark', 'Magerquark', 'Eier & Milch', 67, 12, 4, 0.2, 0, 250, '1 Packung (250 g)'),
  food('milk', 'Milch (1,5 %)', 'Eier & Milch', 47, 3.4, 4.9, 1.5, 0, 250, '1 Glas (250 ml)', { basis: 'ml' }),
  food('oat_milk', 'Hafermilch', 'Eier & Milch', 46, 1, 6.7, 1.5, 0.8, 250, '1 Glas (250 ml)', { basis: 'ml' }),
  food('cheese', 'Gouda (jung)', 'Eier & Milch', 356, 25, 2, 28, 0, 30, '1 Scheibe (30 g)', piece(30, 'Scheibe')),
  food('feta', 'Feta', 'Eier & Milch', 264, 14, 4, 21, 0, 30, '1 Portion (30 g)'),
  food('whey', 'Whey-Proteinpulver', 'Eier & Milch', 390, 78, 6, 6, 0, 30, '1 Messlöffel (30 g)'),
  food('tofu', 'Tofu natur', 'Hülsenfrüchte', 144, 15, 3, 9, 1, 150, '1 Portion (150 g)'),
  food('lentils', 'Linsen (gekocht)', 'Hülsenfrüchte', 116, 9, 20, 0.4, 7.9, 150, '1 Portion (150 g)'),
  food('chickpeas', 'Kichererbsen (gekocht)', 'Hülsenfrüchte', 164, 8.9, 27, 2.6, 7.6, 150, '1 Portion (150 g)'),
  food('kidney_beans', 'Kidneybohnen (gekocht)', 'Hülsenfrüchte', 127, 8.7, 22, 0.5, 6.4, 150, '1 Portion (150 g)'),
  food('hummus', 'Hummus', 'Hülsenfrüchte', 166, 8, 14, 10, 6, 50, '2 EL (50 g)'),

  // Brot, Getreide, Beilagen
  food('oats', 'Haferflocken', 'Getreide', 372, 13, 59, 7, 10, 60, '1 Portion (60 g)'),
  food('wholegrain_bread', 'Vollkornbrot', 'Getreide', 247, 9, 41, 3.3, 7, 45, '1 Scheibe (45 g)', piece(45, 'Scheibe')),
  food('rice', 'Basmatireis (roh)', 'Beilagen', 349, 7.5, 78, 0.6, 1.3, 80, '1 Portion roh (80 g)'),
  food('pasta', 'Vollkornnudeln (roh)', 'Beilagen', 348, 13, 67, 2.5, 8, 80, '1 Portion roh (80 g)'),
  food('rice_noodles', 'Reisnudeln (roh)', 'Beilagen', 364, 6, 82, 1, 1.5, 80, '1 Portion roh (80 g)'),
  food('couscous', 'Couscous (roh)', 'Beilagen', 376, 13, 72, 2, 5, 80, '1 Portion roh (80 g)'),
  food('quinoa', 'Quinoa (roh)', 'Beilagen', 368, 14, 64, 6, 7, 80, '1 Portion roh (80 g)'),
  food('potato', 'Kartoffeln', 'Beilagen', 77, 2, 17, 0.1, 2.2, 150, '1 mittelgroße Kartoffel (150 g)'),
  food('sweet_potato', 'Süßkartoffel', 'Beilagen', 86, 1.6, 20, 0.1, 3, 150, '1 Süßkartoffel (150 g)'),
  food('rice_cake', 'Reiswaffel', 'Getreide', 387, 8, 82, 3, 3.5, 8, '1 Reiswaffel', piece(8)),

  // Gemüse
  food('broccoli', 'Brokkoli', 'Gemüse', 34, 2.8, 7, 0.4, 2.6, 200, '1 Portion (200 g)'),
  food('spinach', 'Spinat', 'Gemüse', 23, 2.9, 3.6, 0.4, 2.2, 150, '1 Portion (150 g)'),
  food('cucumber', 'Salatgurke', 'Gemüse', 12, 0.7, 2.2, 0.1, 0.5, 300, '1 Salatgurke', piece(300)),
  food('tomato', 'Tomate', 'Gemüse', 22, 1, 3.1, 0.2, 1.2, 80, '1 Tomate', piece(80)),
  food('avocado', 'Avocado', 'Gemüse', 160, 2, 9, 15, 6.7, 120, '½ Avocado (120 g)', piece(240)),
  food('carrot', 'Karotte', 'Gemüse', 41, 0.9, 10, 0.2, 2.8, 80, '1 Karotte (80 g)', piece(80)),
  food('bell_pepper', 'Paprika', 'Gemüse', 31, 1, 6, 0.3, 2.1, 150, '1 Paprika (150 g)', piece(150)),
  food('zucchini', 'Zucchini', 'Gemüse', 17, 1.2, 3.1, 0.3, 1, 200, '1 Zucchini (200 g)', piece(200)),
  food('onion', 'Zwiebel', 'Gemüse', 40, 1.1, 9, 0.1, 1.7, 80, '1 Zwiebel (80 g)', piece(80)),
  food('garlic', 'Knoblauch', 'Gemüse', 149, 6, 33, 0.5, 2.1, 5, '1 Zehe (5 g)', piece(5, 'Zehe')),
  food('ginger', 'Ingwer', 'Gemüse', 80, 1.8, 18, 0.8, 2, 10, '1 Stück (10 g)'),
  food('eggplant', 'Aubergine', 'Gemüse', 25, 1, 6, 0.2, 3, 250, '1 Aubergine (250 g)', piece(250)),
  food('tomato_sauce', 'Tomatensoße / Passata', 'Gemüse', 48, 1.7, 8, 1.2, 1.5, 100, '100 ml', { basis: 'ml' }),

  // Obst
  food('banana', 'Banane', 'Obst', 89, 1.1, 23, 0.3, 2.6, 120, '1 Banane', piece(120)),
  food('apple', 'Apfel', 'Obst', 58, 0.3, 14, 0.2, 2.4, 150, '1 mittelgroßer Apfel', piece(150)),
  food('blueberries', 'Heidelbeeren', 'Obst', 57, 0.7, 14, 0.3, 2.4, 100, '1 Handvoll (100 g)'),
  food('orange', 'Orange', 'Obst', 47, 0.9, 12, 0.1, 2.4, 160, '1 Orange', piece(160)),

  // Nüsse, Öle, Süßes
  food('olive_oil', 'Olivenöl', 'Öle & Nüsse', 884, 0, 0, 100, 0, 10, '1 EL (10 g)'),
  food('almonds', 'Mandeln', 'Öle & Nüsse', 579, 21, 22, 50, 12.5, 30, '1 Handvoll (30 g)'),
  food('walnuts', 'Walnüsse', 'Öle & Nüsse', 654, 15, 14, 65, 6.7, 30, '1 Handvoll (30 g)'),
  food('peanut_butter', 'Erdnussbutter', 'Öle & Nüsse', 588, 25, 20, 50, 6, 20, '1 EL (20 g)'),
  food('chia', 'Chiasamen', 'Öle & Nüsse', 486, 17, 42, 31, 34, 15, '1 EL (15 g)'),
  food('linseed', 'Leinsamen', 'Öle & Nüsse', 534, 18, 29, 42, 27, 15, '1 EL (15 g)'),
  food('honey', 'Honig', 'Süßes', 304, 0.3, 82, 0, 0, 10, '1 TL (10 g)'),
  food('maple_syrup', 'Ahornsirup', 'Süßes', 260, 0, 67, 0, 0, 15, '1 EL (15 g)'),
  food('dark_chocolate', 'Zartbitterschokolade (85 %)', 'Süßes', 598, 10, 19, 46, 11, 20, '2 Stück (20 g)'),

  // Saucen und Sonstiges
  food('soy_sauce', 'Sojasauce', 'Sonstiges', 53, 8, 5, 0, 0.8, 15, '1 EL (15 ml)', { basis: 'ml' }),
  food('coconut_milk', 'Kokosmilch (leicht)', 'Sonstiges', 73, 0.7, 3, 7, 0, 100, '100 ml', { basis: 'ml' })
]

/* The three values the BLS 4.0 table carries beside the headline four: saturated fat, sugar
 * and salt, per 100 g or 100 ml. They live in one map so the food rows stay readable. A food
 * without an entry is a data bug, so the test checks every row. */
const SATURATED_SUGAR_SALT = {
  chicken_breast: [0.6, 0, 0.1],
  turkey_breast: [0.4, 0, 0.1],
  beef_mince: [2.2, 0, 0.1],
  beef_steak: [2, 0, 0.1],
  salmon: [3.1, 0, 0.1],
  salmon_wild: [2.5, 0, 0.1],
  tuna_can: [0.3, 0, 0.8],
  egg: [2.6, 0.4, 0.3],
  greek_yogurt: [1.3, 3.6, 0.1],
  skyr: [0.1, 4, 0.1],
  quark: [0.1, 4, 0.1],
  milk: [1, 4.9, 0.1],
  oat_milk: [0.3, 3.3, 0.1],
  cheese: [18, 0, 1.9],
  feta: [14, 0, 2.5],
  whey: [3, 6, 0.6],
  tofu: [1.3, 0.5, 0.1],
  lentils: [0.1, 1.8, 0.1],
  chickpeas: [0.3, 4.8, 0.1],
  kidney_beans: [0.1, 0.3, 0.1],
  hummus: [1.5, 1, 1.2],
  oats: [1.2, 1, 0.01],
  wholegrain_bread: [0.7, 3.5, 1.1],
  rice: [0.2, 0.1, 0.01],
  pasta: [0.6, 3, 0.01],
  rice_noodles: [0.3, 0.1, 0.01],
  couscous: [0.4, 0.5, 0.01],
  quinoa: [0.7, 1, 0.01],
  potato: [0.02, 0.8, 0.01],
  sweet_potato: [0.02, 4.2, 0.02],
  rice_cake: [0.7, 0.5, 0.3],
  broccoli: [0.1, 1.7, 0.03],
  spinach: [0.1, 0.4, 0.2],
  cucumber: [0.03, 1.7, 0.01],
  tomato: [0.03, 2.6, 0.01],
  avocado: [2.1, 0.7, 0.01],
  carrot: [0.03, 4.7, 0.07],
  bell_pepper: [0.03, 4.2, 0.01],
  zucchini: [0.1, 2.5, 0.01],
  onion: [0.02, 4.2, 0.01],
  garlic: [0.1, 1, 0.02],
  ginger: [0.2, 1.7, 0.03],
  eggplant: [0.03, 3.5, 0.01],
  tomato_sauce: [0.2, 4.5, 0.7],
  banana: [0.1, 12.2, 0.01],
  apple: [0.03, 10.4, 0.01],
  blueberries: [0.03, 10, 0.01],
  orange: [0.02, 9.4, 0.01],
  olive_oil: [14, 0, 0],
  almonds: [3.8, 4.4, 0.01],
  walnuts: [6.1, 2.6, 0.01],
  peanut_butter: [10, 9, 0.5],
  chia: [3.3, 0, 0.02],
  linseed: [3.7, 1.5, 0.03],
  honey: [0, 82, 0.01],
  maple_syrup: [0, 60, 0.01],
  dark_chocolate: [27, 14, 0.02],
  soy_sauce: [0, 3, 16],
  coconut_milk: [6, 1.5, 0.05]
}

export const BLS_FOODS = BASICS.map(food => {
  const [saturated100, sugar100, salt100] = SATURATED_SUGAR_SALT[food.id] || [null, null, null]
  return { ...food, saturated100, sugar100, salt100 }
})

export const BLS_BY_ID = new Map(BLS_FOODS.map(f => [f.id, f]))

const number = value => {
  const n = Number(String(value ?? '').trim().replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Reads "1 mittelgroßer Apfel 150 g" as label plus grams. A row without grams uses 100. */
export function parseExamplePortion(text) {
  const raw = String(text || '').trim()
  if (!raw) return { grams: null, label: '' }
  const hit = /(\d+(?:[.,]\d+)?)\s*(g|ml)\b/i.exec(raw)
  if (!hit) return { grams: null, label: raw }
  const grams = number(hit[1])
  const label = raw.replace(hit[0], '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()
  return { grams, label: label || `${grams} ${hit[2].toLowerCase()}` }
}

const splitLine = (line, delimiter) => {
  const out = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cell += '"'; i += 1 } else quoted = !quoted
    } else if (ch === delimiter && !quoted) {
      out.push(cell)
      cell = ''
    } else cell += ch
  }
  out.push(cell)
  return out.map(c => c.trim())
}

/**
 * CSV import in the documented order:
 * Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion
 * Semicolon is the default; a tab or comma file still works. A header row is skipped, an
 * unreadable row is counted, and a zero-calorie row is refused so a typo cannot enter the log.
 */
export function parseFoodCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '')
  const lines = src.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
  if (!lines.length) return { foods: [], skipped: 0 }
  const first = lines[0]
  const delimiter = first.includes(';') ? ';' : first.includes('\t') ? '\t' : ','
  const cells = splitLine(first, delimiter)
  const looksLikeHeader = cells.some(c => /lebensmittel|kategorie|kcal|eiweiß|eiweiss|protein|portion/i.test(c))
    && number(cells[2]) == null
  const rows = looksLikeHeader ? lines.slice(1) : lines
  const foods = []
  let skipped = 0
  for (const line of rows) {
    const c = splitLine(line, delimiter)
    const name = String(c[0] || '').trim().slice(0, 120)
    const kcal = number(c[2])
    if (!name || kcal == null || kcal <= 0) { skipped += 1; continue }
    const portion = parseExamplePortion(c[7])
    foods.push({
      name,
      category: String(c[1] || 'Import').trim().slice(0, 60) || 'Import',
      kcal100: kcal,
      protein100: number(c[3]) ?? 0,
      fat100: number(c[4]) ?? 0,
      carbs100: number(c[5]) ?? 0,
      fiber100: number(c[6]) ?? 0,
      exampleGrams: portion.grams,
      exampleLabel: portion.label
    })
  }
  return { foods, skipped }
}
