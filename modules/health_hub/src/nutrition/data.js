/* The built-in food catalogue and recipe library. They are code, not rows, so a fresh account
 * has something to search without a seed step and an update ships new entries. A custom food
 * (table `foods`) is merged in front of these. Nutrients are per 100 g or 100 ml; a piece food
 * names its average weight so the ingredient builder can offer "½ Stück". */

export const FOODS = [
  { id: 'chicken_breast', name: 'Hähnchenbrust', basis: 'g', kcal100: 118, protein100: 24, carbs100: 0, fat100: 2.6 },
  { id: 'turkey_breast', name: 'Putenbrust', basis: 'g', kcal100: 135, protein100: 29, carbs100: 0, fat100: 1.6 },
  { id: 'beef_mince', name: 'Rinderhackfleisch (5 %)', basis: 'g', kcal100: 137, protein100: 21, carbs100: 0, fat100: 5 },
  { id: 'salmon', name: 'Lachsfilet', basis: 'g', kcal100: 208, protein100: 20, carbs100: 0, fat100: 13 },
  { id: 'tuna_can', name: 'Thunfisch im eigenen Saft', basis: 'g', kcal100: 116, protein100: 26, carbs100: 0, fat100: 1 },
  { id: 'egg', name: 'Ei', basis: 'g', kcal100: 143, protein100: 13, carbs100: 1.1, fat100: 9.5, gramsPerPiece: 58, pieceLabel: 'Stück' },
  { id: 'greek_yogurt', name: 'Griechischer Joghurt (2 %)', basis: 'g', kcal100: 73, protein100: 10, carbs100: 3.6, fat100: 2 },
  { id: 'skyr', name: 'Skyr natur', basis: 'g', kcal100: 64, protein100: 11, carbs100: 4, fat100: 0.2 },
  { id: 'quark', name: 'Magerquark', basis: 'g', kcal100: 67, protein100: 12, carbs100: 4, fat100: 0.2 },
  { id: 'tofu', name: 'Tofu natur', basis: 'g', kcal100: 144, protein100: 15, carbs100: 3, fat100: 9 },
  { id: 'lentils', name: 'Linsen (gekocht)', basis: 'g', kcal100: 116, protein100: 9, carbs100: 20, fat100: 0.4 },
  { id: 'chickpeas', name: 'Kichererbsen (gekocht)', basis: 'g', kcal100: 164, protein100: 8.9, carbs100: 27, fat100: 2.6 },
  { id: 'kidney_beans', name: 'Kidneybohnen (gekocht)', basis: 'g', kcal100: 127, protein100: 8.7, carbs100: 22, fat100: 0.5 },
  { id: 'oats', name: 'Haferflocken', basis: 'g', kcal100: 372, protein100: 13, carbs100: 59, fat100: 7 },
  { id: 'wholegrain_bread', name: 'Vollkornbrot', basis: 'g', kcal100: 247, protein100: 9, carbs100: 41, fat100: 3.3, gramsPerPiece: 45, pieceLabel: 'Scheibe' },
  { id: 'rice', name: 'Basmatireis (roh)', basis: 'g', kcal100: 349, protein100: 7.5, carbs100: 78, fat100: 0.6 },
  { id: 'pasta', name: 'Vollkornnudeln (roh)', basis: 'g', kcal100: 348, protein100: 13, carbs100: 67, fat100: 2.5 },
  { id: 'potato', name: 'Kartoffeln', basis: 'g', kcal100: 77, protein100: 2, carbs100: 17, fat100: 0.1 },
  { id: 'sweet_potato', name: 'Süßkartoffel', basis: 'g', kcal100: 86, protein100: 1.6, carbs100: 20, fat100: 0.1 },
  { id: 'broccoli', name: 'Brokkoli', basis: 'g', kcal100: 34, protein100: 2.8, carbs100: 7, fat100: 0.4 },
  { id: 'spinach', name: 'Spinat', basis: 'g', kcal100: 23, protein100: 2.9, carbs100: 3.6, fat100: 0.4 },
  { id: 'cucumber', name: 'Salatgurke', basis: 'g', kcal100: 12, protein100: 0.7, carbs100: 2.2, fat100: 0.1, gramsPerPiece: 300, pieceLabel: 'Stück' },
  { id: 'tomato', name: 'Tomate', basis: 'g', kcal100: 18, protein100: 0.9, carbs100: 3.9, fat100: 0.2, gramsPerPiece: 120, pieceLabel: 'Stück' },
  { id: 'avocado', name: 'Avocado', basis: 'g', kcal100: 160, protein100: 2, carbs100: 9, fat100: 15 },
  { id: 'olive_oil', name: 'Olivenöl', basis: 'g', kcal100: 884, protein100: 0, carbs100: 0, fat100: 100 },
  { id: 'almonds', name: 'Mandeln', basis: 'g', kcal100: 579, protein100: 21, carbs100: 22, fat100: 50 },
  { id: 'walnuts', name: 'Walnüsse', basis: 'g', kcal100: 654, protein100: 15, carbs100: 14, fat100: 65 },
  { id: 'peanut_butter', name: 'Erdnussbutter', basis: 'g', kcal100: 588, protein100: 25, carbs100: 20, fat100: 50 },
  { id: 'banana', name: 'Banane', basis: 'g', kcal100: 89, protein100: 1.1, carbs100: 23, fat100: 0.3, gramsPerPiece: 120, pieceLabel: 'Stück' },
  { id: 'apple', name: 'Apfel', basis: 'g', kcal100: 52, protein100: 0.3, carbs100: 14, fat100: 0.2, gramsPerPiece: 180, pieceLabel: 'Stück' },
  { id: 'blueberries', name: 'Heidelbeeren', basis: 'g', kcal100: 57, protein100: 0.7, carbs100: 14, fat100: 0.3 },
  { id: 'orange', name: 'Orange', basis: 'g', kcal100: 47, protein100: 0.9, carbs100: 12, fat100: 0.1, gramsPerPiece: 160, pieceLabel: 'Stück' },
  { id: 'milk', name: 'Milch (1,5 %)', basis: 'ml', kcal100: 47, protein100: 3.4, carbs100: 4.9, fat100: 1.5 },
  { id: 'oat_milk', name: 'Hafermilch', basis: 'ml', kcal100: 46, protein100: 1, carbs100: 6.7, fat100: 1.5 },
  { id: 'whey', name: 'Whey-Proteinpulver', basis: 'g', kcal100: 390, protein100: 78, carbs100: 6, fat100: 6 },
  { id: 'cheese', name: 'Gouda (jung)', basis: 'g', kcal100: 356, protein100: 25, carbs100: 2, fat100: 28 },
  { id: 'feta', name: 'Feta', basis: 'g', kcal100: 264, protein100: 14, carbs100: 4, fat100: 21 },
  { id: 'hummus', name: 'Hummus', basis: 'g', kcal100: 166, protein100: 8, carbs100: 14, fat100: 10 },
  { id: 'honey', name: 'Honig', basis: 'g', kcal100: 304, protein100: 0.3, carbs100: 82, fat100: 0 },
  { id: 'maple_syrup', name: 'Ahornsirup', basis: 'g', kcal100: 260, protein100: 0, carbs100: 67, fat100: 0 },
  { id: 'dark_chocolate', name: 'Zartbitterschokolade (85 %)', basis: 'g', kcal100: 598, protein100: 10, carbs100: 19, fat100: 46 },
  { id: 'rice_cake', name: 'Reiswaffel', basis: 'g', kcal100: 387, protein100: 8, carbs100: 82, fat100: 3, gramsPerPiece: 8, pieceLabel: 'Stück' },
  { id: 'rice_noodles', name: 'Reisnudeln (roh)', basis: 'g', kcal100: 364, protein100: 6, carbs100: 82, fat100: 1 },
  { id: 'couscous', name: 'Couscous (roh)', basis: 'g', kcal100: 376, protein100: 13, carbs100: 72, fat100: 2 },
  { id: 'carrot', name: 'Karotte', basis: 'g', kcal100: 41, protein100: 0.9, carbs100: 10, fat100: 0.2 },
  { id: 'bell_pepper', name: 'Paprika', basis: 'g', kcal100: 31, protein100: 1, carbs100: 6, fat100: 0.3 },
  { id: 'zucchini', name: 'Zucchini', basis: 'g', kcal100: 17, protein100: 1.2, carbs100: 3.1, fat100: 0.3 },
  { id: 'onion', name: 'Zwiebel', basis: 'g', kcal100: 40, protein100: 1.1, carbs100: 9, fat100: 0.1 },
  { id: 'garlic', name: 'Knoblauch', basis: 'g', kcal100: 149, protein100: 6, carbs100: 33, fat100: 0.5 },
  { id: 'ginger', name: 'Ingwer', basis: 'g', kcal100: 80, protein100: 1.8, carbs100: 18, fat100: 0.8 },
  { id: 'soy_sauce', name: 'Sojasauce', basis: 'ml', kcal100: 53, protein100: 8, carbs100: 5, fat100: 0 },
  { id: 'coconut_milk', name: 'Kokosmilch (leicht)', basis: 'ml', kcal100: 73, protein100: 0.7, carbs100: 3, fat100: 7 },
  { id: 'chia', name: 'Chiasamen', basis: 'g', kcal100: 486, protein100: 17, carbs100: 42, fat100: 31 },
  { id: 'linseed', name: 'Leinsamen', basis: 'g', kcal100: 534, protein100: 18, carbs100: 29, fat100: 42 },
  { id: 'quinoa', name: 'Quinoa (roh)', basis: 'g', kcal100: 368, protein100: 14, carbs100: 64, fat100: 6 },
  { id: 'eggplant', name: 'Aubergine', basis: 'g', kcal100: 25, protein100: 1, carbs100: 6, fat100: 0.2 },
  { id: 'tomato_sauce', name: 'Tomatensoße / Passata', basis: 'ml', kcal100: 48, protein100: 1.7, carbs100: 8, fat100: 1.2 },
  { id: 'beef_steak', name: 'Rinderhüftsteak', basis: 'g', kcal100: 142, protein100: 23, carbs100: 0, fat100: 5 },
  { id: 'salmon_wild', name: 'Wildlachs', basis: 'g', kcal100: 182, protein100: 20, carbs100: 0, fat100: 11 }
]

export const FOOD_BY_ID = new Map(FOODS.map(f => [f.id, f]))

/* Goals are the four the recipe browser filters by. `contains` drives the strict exclusion
 * filter: a recipe with any listed exclusion is hidden completely, never merely greyed out. */
export const RECIPE_GOALS = [
  { id: 'cut', label: 'Abnehmen' },
  { id: 'bulk', label: 'Muskelaufbau' },
  { id: 'recomp', label: 'Rekomposition' },
  { id: 'wellbeing', label: 'Wohlbefinden & Stimmung' }
]

/* The fixed exclusion chips, in the order the studio shows them. `id` is what is stored; the
 * label is what the user reads. `vegetarian` and `vegan` mean "I am vegetarian/vegan", so a
 * recipe containing meat is hidden, not kept. */
export const EXCLUSIONS = [
  { id: 'pork', label: 'Kein Schweinefleisch' },
  { id: 'beef', label: 'Kein Rindfleisch' },
  { id: 'poultry', label: 'Kein Geflügel' },
  { id: 'fish', label: 'Kein Fisch / Meeresfrüchte' },
  { id: 'vegetarian', label: 'Vegetarisch' },
  { id: 'vegan', label: 'Vegan' },
  { id: 'nuts', label: 'Keine Nüsse' },
  { id: 'lactose', label: 'Keine Laktose' },
  { id: 'gluten', label: 'Kein Gluten' },
  { id: 'fruit', label: 'Kein Obst' },
  { id: 'added_sugar', label: 'Kein zugesetzter Zucker' },
  { id: 'shellfish', label: 'Keine Meeresfrüchte' },
  { id: 'egg', label: 'Kein Ei' },
  { id: 'soy', label: 'Kein Soja' }
]

export const PROTEIN_SOURCES = [
  'Hähnchenbrust', 'Pute', 'Rind', 'Lachs', 'Thunfisch', 'Eier', 'Skyr', 'Magerquark',
  'Tofu', 'Linsen', 'Kichererbsen', 'Whey'
]

const ing = (id, qty, unit = 'g') => ({ foodId: id, qty, unit })

export const RECIPES = [
  // ---------------- breakfast (8)
  {
    id: 'r_egg_oats', title: 'Protein-Haferbrei mit Beeren', slots: ['breakfast'], servings: 1, timeMin: 10,
    goals: ['bulk', 'recomp'], contains: [], tags: ['Frühstück', 'High Protein'],
    ingredients: [ing('oats', 60), ing('milk', 250, 'ml'), ing('whey', 25), ing('blueberries', 100), ing('chia', 10)],
    steps: ['Haferflocken mit der Milch aufkochen und 3 Minuten quellen lassen.', 'Den Topf vom Herd nehmen und das Whey einrühren.', 'Mit Beeren und Chiasamen toppen.']
  },
  {
    id: 'r_skyr_bowl', title: 'Skyr-Bowl mit Banane und Nüssen', slots: ['breakfast'], servings: 1, timeMin: 5,
    goals: ['recomp', 'wellbeing'], contains: [], tags: ['Frühstück', 'Schnell'],
    ingredients: [ing('skyr', 250), ing('banana', 1, 'Stück'), ing('almonds', 20), ing('honey', 8)],
    steps: ['Skyr in eine Schale geben und glatt rühren.', 'Banane in Scheiben schneiden, Mandeln grob hacken.', 'Beides auf dem Skyr verteilen und mit Honig beträufeln.']
  },
  {
    id: 'r_omelette', title: 'Spinat-Omelett mit Feta', slots: ['breakfast'], servings: 1, timeMin: 12,
    goals: ['cut', 'recomp'], contains: [], tags: ['Frühstück', 'Eiweiß'],
    ingredients: [ing('egg', 3, 'Stück'), ing('spinach', 100), ing('feta', 40), ing('olive_oil', 5)],
    steps: ['Eier mit einer Prise Salz verquirlen.', 'Spinat im heißen Öl zusammenfallen lassen.', 'Eier darübergeben und bei kleiner Hitze stocken lassen.', 'Feta darüberbröseln und gefaltet servieren.']
  },
  {
    id: 'r_quark_apple', title: 'Quark-Bowl mit Apfel und Zimt', slots: ['breakfast'], servings: 1, timeMin: 5,
    goals: ['cut', 'recomp'], contains: [], tags: ['Frühstück', 'High Protein'],
    ingredients: [ing('quark', 250), ing('apple', 1, 'Stück'), ing('oats', 30), ing('linseed', 10)],
    steps: ['Magerquark mit etwas Wasser cremig rühren.', 'Apfel würfeln und unterheben.', 'Mit Haferflocken und Leinsamen bestreuen, nach Wunsch mit Zimt.']
  },
  {
    id: 'r_tofu_scramble', title: 'Tofu-Rührei auf Vollkornbrot', slots: ['breakfast'], servings: 1, timeMin: 12,
    goals: ['cut', 'recomp'], contains: [], tags: ['Frühstück', 'Vegan'],
    ingredients: [ing('tofu', 150), ing('wholegrain_bread', 90), ing('tomato', 100), ing('spinach', 60), ing('olive_oil', 5)],
    steps: ['Tofu mit einer Gabel krümelig drücken.', 'Zwiebel und Tomate kurz anbraten, Tofu zugeben und würzen.', 'Spinat unterheben, bis er zusammenfällt.', 'Auf dem getoasteten Vollkornbrot servieren.']
  },
  {
    id: 'r_berry_smoothie', title: 'Beeren-Smoothie-Bowl mit Haferflocken', slots: ['breakfast'], servings: 1, timeMin: 8,
    goals: ['wellbeing', 'cut'], contains: [], tags: ['Frühstück', 'Schnell'],
    ingredients: [ing('skyr', 150), ing('milk', 100, 'ml'), ing('blueberries', 100), ing('banana', 1, 'Stück'), ing('oats', 40), ing('chia', 10)],
    steps: ['Skyr, Milch, Beeren und Banane zu einer dicken Creme pürieren.', 'In eine Schale füllen.', 'Mit Haferflocken und Chiasamen bestreuen.']
  },
  {
    id: 'r_breakfast_wrap', title: 'Frühstücks-Wrap mit Ei und Pute', slots: ['breakfast'], servings: 1, timeMin: 12,
    goals: ['bulk', 'recomp'], contains: [], tags: ['Frühstück', 'High Protein'],
    ingredients: [ing('egg', 2, 'Stück'), ing('turkey_breast', 80), ing('wholegrain_bread', 90), ing('tomato', 80), ing('cucumber', 80)],
    steps: ['Putenstreifen in einer Pfanne gar braten.', 'Eier verquirlen und als Rührei stocken lassen.', 'Brot toasten, mit Tomate und Gurke belegen.', 'Pute und Ei einrollen und halbieren.']
  },
  {
    id: 'r_peanut_oats', title: 'Haferbrei mit Banane und Erdnussbutter', slots: ['breakfast'], servings: 1, timeMin: 8,
    goals: ['bulk', 'wellbeing'], contains: [], tags: ['Frühstück', 'Sättigend'],
    ingredients: [ing('oats', 60), ing('milk', 250, 'ml'), ing('banana', 1, 'Stück'), ing('peanut_butter', 15), ing('chia', 5)],
    steps: ['Haferflocken in der Milch aufkochen und 3 Minuten köcheln.', 'Banane in Scheiben schneiden.', 'Haferbrei in eine Schale füllen, Banane und Erdnussbutter daraufgeben.', 'Mit Chiasamen bestreuen.']
  },

  {
    id: 'r_cottage_tomato', title: 'Hüttenkäse-Bowl mit Tomate und Gurke', slots: ['breakfast'], servings: 1, timeMin: 6,
    goals: ['cut', 'recomp'], contains: [], tags: ['Frühstück', 'Schnell'],
    ingredients: [ing('quark', 200), ing('tomato', 120), ing('cucumber', 120), ing('wholegrain_bread', 45), ing('olive_oil', 5)],
    steps: ['Magerquark mit Salz, Pfeffer und etwas Wasser cremig rühren.', 'Tomate und Gurke würfeln und unterheben.', 'Mit einer Scheibe Vollkornbrot und etwas Olivenöl servieren.']
  },
  {
    id: 'r_banana_pancakes', title: 'Bananen-Pancakes aus Haferflocken', slots: ['breakfast'], servings: 1, timeMin: 15,
    goals: ['bulk', 'wellbeing'], contains: [], tags: ['Frühstück', 'Süß'],
    ingredients: [ing('banana', 1, 'Stück'), ing('egg', 2, 'Stück'), ing('oats', 50), ing('milk', 80, 'ml'), ing('olive_oil', 5)],
    steps: ['Banane zerdrücken und mit Ei, Haferflocken und Milch verrühren.', 'Teig 5 Minuten quellen lassen.', 'In einer beschichteten Pfanne mit etwas Öl kleine Pancakes ausbacken.', 'Wenden, sobald die Oberfläche stockt.']
  },

  // ---------------- lunch (11)
  {
    id: 'r_chicken_bowl', title: 'Hähnchen-Reis-Bowl mit Brokkoli', slots: ['lunch'], servings: 2, timeMin: 25,
    goals: ['cut', 'recomp'], contains: [], tags: ['High Protein', 'Meal Prep'],
    ingredients: [ing('chicken_breast', 300), ing('rice', 150), ing('broccoli', 250), ing('olive_oil', 10), ing('soy_sauce', 20, 'ml')],
    steps: ['Reis nach Packung kochen.', 'Hähnchen würfeln und in Olivenöl rundum braten.', 'Brokkoli kurz dämpfen, bis er bissfest ist.', 'Alles in Schalen füllen und mit Sojasauce anrichten.']
  },
  {
    id: 'r_turkey_pasta', title: 'Puten-Vollkornpasta mit Tomaten', slots: ['lunch'], servings: 2, timeMin: 30,
    goals: ['bulk', 'recomp'], contains: [], tags: ['High Protein', 'Feierabend'],
    ingredients: [ing('turkey_breast', 300), ing('pasta', 200), ing('tomato', 300), ing('onion', 100), ing('olive_oil', 10)],
    steps: ['Pasta bissfest kochen und etwas Kochwasser auffangen.', 'Pute und Zwiebel in Olivenöl anbraten.', 'Tomaten zugeben und 8 Minuten köcheln.', 'Pasta unterheben und mit Kochwasser cremig rühren.']
  },
  {
    id: 'r_beef_wrap', title: 'Rindfleisch-Wrap mit Hummus', slots: ['lunch'], servings: 2, timeMin: 20,
    goals: ['bulk'], contains: [], tags: ['Unterwegs', 'High Protein'],
    ingredients: [ing('beef_mince', 250), ing('wholegrain_bread', 90), ing('hummus', 100), ing('cucumber', 100), ing('tomato', 100)],
    steps: ['Rinderhack krümelig braten und würzen.', 'Brot mit Hummus bestreichen.', 'Hack, Gurke und Tomate darauf verteilen.', 'Fest einrollen und schräg halbieren.']
  },
  {
    id: 'r_chickpea_salad', title: 'Kichererbsen-Salat mit Avocado', slots: ['lunch'], servings: 2, timeMin: 15,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegan', 'Frisch'],
    ingredients: [ing('chickpeas', 300), ing('avocado', 150), ing('cucumber', 150), ing('tomato', 150), ing('olive_oil', 10), ing('soy_sauce', 10, 'ml')],
    steps: ['Kichererbsen abspülen und abtropfen lassen.', 'Gurke, Tomate und Avocado würfeln.', 'Alles mit Olivenöl und Sojasauce mischen.', 'Kurz ziehen lassen und abschmecken.']
  },
  {
    id: 'r_quinoa_bowl', title: 'Quinoa-Bowl mit Hähnchen und Feta', slots: ['lunch'], servings: 2, timeMin: 30,
    goals: ['recomp', 'bulk'], contains: [], tags: ['Meal Prep', 'High Protein'],
    ingredients: [ing('quinoa', 160), ing('chicken_breast', 300), ing('cucumber', 150), ing('tomato', 150), ing('feta', 60), ing('olive_oil', 10)],
    steps: ['Quinoa nach Packung kochen und abkühlen lassen.', 'Hähnchen braten und in Streifen schneiden.', 'Gemüse würfeln und mit Quinoa mischen.', 'Mit Feta und Olivenöl toppen.']
  },
  {
    id: 'r_tuna_rice_salad', title: 'Thunfisch-Reis-Salat mit Gurke', slots: ['lunch'], servings: 2, timeMin: 20,
    goals: ['cut', 'recomp'], contains: [], tags: ['Fisch', 'Meal Prep'],
    ingredients: [ing('tuna_can', 200), ing('rice', 120), ing('cucumber', 150), ing('tomato', 150), ing('olive_oil', 10), ing('soy_sauce', 10, 'ml')],
    steps: ['Reis kochen und lauwarm abkühlen lassen.', 'Thunfisch abtropfen und mit dem Reis mischen.', 'Gurke und Tomate würfeln und unterheben.', 'Mit Olivenöl und Sojasauce abschmecken.']
  },
  {
    id: 'r_lentil_bolognese', title: 'Linsen-Bolognese mit Vollkornnudeln', slots: ['lunch'], servings: 2, timeMin: 30,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegetarisch', 'Ballaststoffe'],
    ingredients: [ing('lentils', 300), ing('pasta', 180), ing('tomato_sauce', 400, 'ml'), ing('carrot', 150), ing('onion', 100), ing('garlic', 8), ing('olive_oil', 10)],
    steps: ['Zwiebel, Karotte und Knoblauch fein würfeln und anbraten.', 'Passata und Linsen zugeben, 15 Minuten köcheln.', 'Pasta bissfest kochen.', 'Sauce mit der Pasta mischen und abschmecken.']
  },
  {
    id: 'r_chicken_couscous', title: 'Hähnchen-Couscous-Salat mit Feta', slots: ['lunch'], servings: 2, timeMin: 25,
    goals: ['recomp', 'bulk'], contains: [], tags: ['High Protein', 'Meal Prep'],
    ingredients: [ing('chicken_breast', 300), ing('couscous', 150), ing('cucumber', 150), ing('tomato', 150), ing('feta', 60), ing('olive_oil', 10)],
    steps: ['Couscous mit heißem Wasser übergießen und quellen lassen.', 'Hähnchen würfeln, braten und würzen.', 'Gurke und Tomate würfeln, mit Couscous mischen.', 'Hähnchen und Feta darübergeben, mit Olivenöl beträufeln.']
  },
  {
    id: 'r_potato_spinach', title: 'Kartoffel-Spinat-Pfanne mit Ei', slots: ['lunch'], servings: 2, timeMin: 25,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegetarisch', 'Sättigend'],
    ingredients: [ing('potato', 500), ing('spinach', 250), ing('egg', 3, 'Stück'), ing('feta', 60), ing('olive_oil', 10), ing('garlic', 6)],
    steps: ['Kartoffeln würfeln und in Olivenöl goldbraun braten.', 'Knoblauch und Spinat zugeben und zusammenfallen lassen.', 'Eier darüber aufschlagen und stocken lassen.', 'Mit Feta bestreuen und servieren.']
  },
  {
    id: 'r_chickpea_curry', title: 'Kichererbsen-Curry mit Reis', slots: ['lunch'], servings: 2, timeMin: 30,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegan', 'Curry'],
    ingredients: [ing('chickpeas', 400), ing('coconut_milk', 250, 'ml'), ing('tomato', 250), ing('rice', 150), ing('spinach', 150), ing('onion', 100), ing('ginger', 8), ing('garlic', 6)],
    steps: ['Zwiebel, Ingwer und Knoblauch anbraten.', 'Tomaten und Kokosmilch zugeben und 5 Minuten köcheln.', 'Kichererbsen und Spinat einrühren.', 'Mit Reis servieren.']
  },
  {
    id: 'r_lentil_feta_salad', title: 'Linsen-Salat mit Feta und Gurke', slots: ['lunch'], servings: 2, timeMin: 15,
    goals: ['cut', 'recomp'], contains: [], tags: ['Vegetarisch', 'Frisch'],
    ingredients: [ing('lentils', 300), ing('feta', 80), ing('cucumber', 150), ing('tomato', 150), ing('onion', 60), ing('olive_oil', 12)],
    steps: ['Linsen abspülen und abtropfen lassen.', 'Gurke, Tomate und Zwiebel klein würfeln.', 'Alles mit Olivenöl mischen.', 'Feta darüberbröseln und kurz ziehen lassen.']
  },

  // ---------------- dinner (9)
  {
    id: 'r_salmon_potato', title: 'Lachs mit Ofenkartoffeln und Spinat', slots: ['dinner'], servings: 2, timeMin: 35,
    goals: ['recomp', 'wellbeing'], contains: [], tags: ['Omega-3', 'Abendessen'],
    ingredients: [ing('salmon', 300), ing('potato', 500), ing('spinach', 200), ing('olive_oil', 12), ing('garlic', 6)],
    steps: ['Kartoffeln vierteln, mit Öl mischen und 15 Minuten rösten.', 'Lachs salzen und die letzten 12 Minuten mitbacken.', 'Spinat mit Knoblauch kurz anbraten.', 'Alles zusammen anrichten.']
  },
  {
    id: 'r_lentil_curry', title: 'Linsen-Kokos-Curry mit Reis', slots: ['dinner'], servings: 2, timeMin: 30,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegetarisch', 'Vegan', 'Ballaststoffe'],
    ingredients: [ing('lentils', 400), ing('rice', 150), ing('coconut_milk', 250, 'ml'), ing('tomato', 200), ing('onion', 100), ing('ginger', 10), ing('garlic', 8)],
    steps: ['Zwiebel, Knoblauch und Ingwer anbraten.', 'Tomaten und Kokosmilch zugeben.', 'Linsen und Gewürze einrühren und 15 Minuten köcheln.', 'Mit Reis servieren.']
  },
  {
    id: 'r_tofu_stirfry', title: 'Tofu-Gemüse-Wok mit Reisnudeln', slots: ['dinner'], servings: 2, timeMin: 25,
    goals: ['cut', 'recomp'], contains: [], tags: ['Vegan', 'Wok'],
    ingredients: [ing('tofu', 300), ing('rice_noodles', 160), ing('broccoli', 250), ing('bell_pepper', 150), ing('soy_sauce', 25, 'ml'), ing('ginger', 8)],
    steps: ['Tofu würfeln und rundum knusprig braten.', 'Brokkoli und Paprika im Wok anbraten.', 'Nudeln nach Packung kochen.', 'Alles mit Sojasauce und Ingwer vermengen.']
  },
  {
    id: 'r_comfort_soup', title: 'Wärmende Tomaten-Linsen-Suppe', slots: ['dinner'], servings: 3, timeMin: 30,
    goals: ['wellbeing', 'cut'], contains: [], tags: ['Vegan', 'Comfort'],
    ingredients: [ing('lentils', 300), ing('tomato', 500), ing('carrot', 150), ing('onion', 100), ing('garlic', 8), ing('olive_oil', 10)],
    steps: ['Zwiebel, Karotte und Knoblauch anbraten.', 'Tomaten und Linsen zugeben.', 'Mit Brühe weich kochen und fein pürieren.', 'Abschmecken und heiß servieren.']
  },
  {
    id: 'r_turkey_sweetpotato', title: 'Puten-Gemüse-Pfanne mit Süßkartoffel', slots: ['dinner'], servings: 2, timeMin: 30,
    goals: ['cut', 'recomp'], contains: [], tags: ['High Protein', 'Pfanne'],
    ingredients: [ing('turkey_breast', 300), ing('sweet_potato', 500), ing('broccoli', 250), ing('bell_pepper', 150), ing('olive_oil', 12), ing('soy_sauce', 15, 'ml')],
    steps: ['Süßkartoffel würfeln und in Olivenöl 10 Minuten braten.', 'Pute in Streifen schneiden und zugeben.', 'Brokkoli und Paprika kurz mitbraten.', 'Mit Sojasauce ablöschen und servieren.']
  },
  {
    id: 'r_beef_chili', title: 'Rinderhack-Chili mit Kidneybohnen', slots: ['dinner'], servings: 3, timeMin: 35,
    goals: ['bulk', 'recomp'], contains: [], tags: ['High Protein', 'Meal Prep'],
    ingredients: [ing('beef_mince', 400), ing('kidney_beans', 400), ing('tomato', 400), ing('onion', 100), ing('bell_pepper', 150), ing('tomato_sauce', 200, 'ml'), ing('olive_oil', 10)],
    steps: ['Zwiebel und Paprika anbraten.', 'Rinderhack zugeben und krümelig braten.', 'Tomaten, Passata und Bohnen einrühren.', '20 Minuten köcheln lassen und abschmecken.']
  },
  {
    id: 'r_salmon_wok', title: 'Lachs-Wok mit Reis und Brokkoli', slots: ['dinner'], servings: 2, timeMin: 25,
    goals: ['recomp', 'wellbeing'], contains: [], tags: ['Omega-3', 'Wok'],
    ingredients: [ing('salmon', 300), ing('rice', 150), ing('broccoli', 250), ing('bell_pepper', 150), ing('soy_sauce', 20, 'ml'), ing('ginger', 10)],
    steps: ['Reis kochen.', 'Lachs in Würfel schneiden und kurz scharf anbraten.', 'Brokkoli und Paprika zugeben und bissfest braten.', 'Mit Sojasauce und Ingwer abschmecken, mit Reis servieren.']
  },
  {
    id: 'r_veg_oven_feta', title: 'Zucchini-Auberginen-Ofengemüse mit Feta', slots: ['dinner'], servings: 2, timeMin: 35,
    goals: ['wellbeing', 'cut'], contains: [], tags: ['Vegetarisch', 'Ofen'],
    ingredients: [ing('zucchini', 300), ing('eggplant', 300), ing('tomato', 300), ing('feta', 100), ing('olive_oil', 15), ing('garlic', 8)],
    steps: ['Ofen auf 200 °C vorheizen.', 'Zucchini, Aubergine und Tomate in Scheiben schneiden.', 'Mit Öl, Knoblauch und Salz mischen und 25 Minuten backen.', 'Feta darüberbröseln und kurz überbacken.']
  },
  {
    id: 'r_chicken_spinach_curry', title: 'Hähnchen-Spinat-Curry mit Reis', slots: ['dinner'], servings: 2, timeMin: 30,
    goals: ['cut', 'recomp'], contains: [], tags: ['High Protein', 'Curry'],
    ingredients: [ing('chicken_breast', 300), ing('spinach', 250), ing('coconut_milk', 250, 'ml'), ing('tomato', 200), ing('rice', 150), ing('onion', 100), ing('garlic', 6)],
    steps: ['Zwiebel und Knoblauch anbraten.', 'Hähnchen würfeln und rundum braten.', 'Tomaten und Kokosmilch zugeben, 10 Minuten köcheln.', 'Spinat unterheben und mit Reis servieren.']
  },
  {
    id: 'r_chickpea_stew', title: 'Kichererbsen-Spinat-Eintopf', slots: ['dinner'], servings: 2, timeMin: 30,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegan', 'Eintopf'],
    ingredients: [ing('chickpeas', 400), ing('spinach', 250), ing('tomato', 300), ing('onion', 100), ing('garlic', 8), ing('olive_oil', 10)],
    steps: ['Zwiebel und Knoblauch in Olivenöl anbraten.', 'Tomaten und Kichererbsen zugeben und 10 Minuten köcheln.', 'Spinat unterheben, bis er zusammenfällt.', 'Mit Salz, Pfeffer und Paprika abschmecken.']
  }
]

export const RECIPE_BY_ID = new Map(RECIPES.map(r => [r.id, r]))
