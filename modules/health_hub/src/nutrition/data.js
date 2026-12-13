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
  {
    id: 'r_chicken_bowl', title: 'Hähnchen-Reis-Bowl mit Brokkoli', servings: 2, timeMin: 25,
    goals: ['cut', 'recomp'], contains: [], tags: ['High Protein', 'Meal Prep'],
    ingredients: [ing('chicken_breast', 300), ing('rice', 150), ing('broccoli', 250), ing('olive_oil', 10), ing('soy_sauce', 20, 'ml')],
    steps: ['Reis nach Packung kochen.', 'Hähnchen würfeln und in Olivenöl braten.', 'Brokkoli kurz dämpfen.', 'Alles mit Sojasauce anrichten.']
  },
  {
    id: 'r_salmon_potato', title: 'Lachs mit Ofenkartoffeln und Spinat', servings: 2, timeMin: 35,
    goals: ['recomp', 'wellbeing'], contains: ['fish'], tags: ['Omega-3', 'Abendessen'],
    ingredients: [ing('salmon', 300), ing('potato', 500), ing('spinach', 200), ing('olive_oil', 12), ing('garlic', 6)],
    steps: ['Kartoffeln vierteln und mit Öl rösten.', 'Lachs 15 Minuten mitbacken.', 'Spinat mit Knoblauch kurz anbraten.']
  },
  {
    id: 'r_turkey_pasta', title: 'Puten-Vollkornpasta mit Tomaten', servings: 2, timeMin: 30,
    goals: ['bulk', 'recomp'], contains: ['gluten'], tags: ['High Protein', 'Feierabend'],
    ingredients: [ing('turkey_breast', 300), ing('pasta', 200), ing('tomato', 300), ing('onion', 100), ing('olive_oil', 10)],
    steps: ['Pasta kochen.', 'Pute und Zwiebel anbraten.', 'Tomaten zugeben und köcheln.', 'Pasta unterheben.']
  },
  {
    id: 'r_egg_oats', title: 'Protein-Haferbrei mit Beeren', servings: 1, timeMin: 10,
    goals: ['bulk', 'recomp'], contains: ['lactose'], tags: ['Frühstück', 'High Protein'],
    ingredients: [ing('oats', 60), ing('milk', 250, 'ml'), ing('whey', 25), ing('blueberries', 100), ing('chia', 10)],
    steps: ['Haferflocken mit Milch aufkochen.', 'Vom Herd nehmen und Whey einrühren.', 'Mit Beeren und Chia toppen.']
  },
  {
    id: 'r_lentil_curry', title: 'Linsen-Kokos-Curry mit Reis', servings: 2, timeMin: 30,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegetarisch', 'Vegan', 'Ballaststoffe'],
    ingredients: [ing('lentils', 400), ing('rice', 150), ing('coconut_milk', 250, 'ml'), ing('tomato', 200), ing('onion', 100), ing('ginger', 10), ing('garlic', 8)],
    steps: ['Zwiebel, Knoblauch und Ingwer anbraten.', 'Tomaten und Kokosmilch zugeben.', 'Linsen und Gewürze einrühren, köcheln lassen.', 'Mit Reis servieren.']
  },
  {
    id: 'r_tofu_stirfry', title: 'Tofu-Gemüse-Wok mit Reisnudeln', servings: 2, timeMin: 25,
    goals: ['cut', 'recomp'], contains: ['soy'], tags: ['Vegan', 'Wok'],
    ingredients: [ing('tofu', 300), ing('rice_noodles', 160), ing('broccoli', 250), ing('bell_pepper', 150), ing('soy_sauce', 25, 'ml'), ing('ginger', 8)],
    steps: ['Tofu würfeln und knusprig braten.', 'Gemüse im Wok anbraten.', 'Nudeln kochen und mit Sojasauce unterheben.']
  },
  {
    id: 'r_beef_wrap', title: 'Rindfleisch-Wrap mit Hummus', servings: 2, timeMin: 20,
    goals: ['bulk'], contains: ['gluten'], tags: ['Unterwegs', 'High Protein'],
    ingredients: [ing('beef_mince', 250), ing('wholegrain_bread', 90), ing('hummus', 100), ing('cucumber', 100), ing('tomato', 100)],
    steps: ['Rinderhack krümelig braten.', 'Brot mit Hummus bestreichen.', 'Hack und Gemüse einrollen.']
  },
  {
    id: 'r_skyr_bowl', title: 'Skyr-Bowl mit Banane und Nüssen', servings: 1, timeMin: 5,
    goals: ['recomp', 'wellbeing'], contains: ['lactose', 'nuts'], tags: ['Frühstück', 'Schnell'],
    ingredients: [ing('skyr', 250), ing('banana', 1, 'Stück'), ing('almonds', 20), ing('honey', 8)],
    steps: ['Skyr in eine Schale geben.', 'Banane schneiden, Mandeln hacken.', 'Mit Honig toppen.']
  },
  {
    id: 'r_omelette', title: 'Spinat-Omelett mit Feta', servings: 1, timeMin: 12,
    goals: ['cut', 'recomp'], contains: ['egg', 'lactose'], tags: ['Eiweiß', 'Frühstück'],
    ingredients: [ing('egg', 3, 'Stück'), ing('spinach', 100), ing('feta', 40), ing('olive_oil', 5)],
    steps: ['Eier verquirlen.', 'Spinat in Öl anbraten.', 'Eier zugeben und stocken lassen.', 'Feta darüberbröseln.']
  },
  {
    id: 'r_chickpea_salad', title: 'Kichererbsen-Salat mit Avocado', servings: 2, timeMin: 15,
    goals: ['cut', 'wellbeing'], contains: [], tags: ['Vegan', 'Frisch'],
    ingredients: [ing('chickpeas', 300), ing('avocado', 150), ing('cucumber', 150), ing('tomato', 150), ing('olive_oil', 10), ing('soy_sauce', 10, 'ml')],
    steps: ['Kichererbsen abspülen.', 'Gemüse und Avocado würfeln.', 'Mit Olivenöl und Sojasauce mischen.']
  },
  {
    id: 'r_quinoa_bowl', title: 'Quinoa-Bowl mit Hähnchen und Feta', servings: 2, timeMin: 30,
    goals: ['recomp', 'bulk'], contains: ['lactose'], tags: ['Meal Prep', 'High Protein'],
    ingredients: [ing('quinoa', 160), ing('chicken_breast', 300), ing('cucumber', 150), ing('tomato', 150), ing('feta', 60), ing('olive_oil', 10)],
    steps: ['Quinoa kochen.', 'Hähnchen braten und schneiden.', 'Alles mit Gemüse und Feta in Schalen füllen.']
  },
  {
    id: 'r_comfort_soup', title: 'Wärmende Tomaten-Linsen-Suppe', servings: 3, timeMin: 30,
    goals: ['wellbeing', 'cut'], contains: [], tags: ['Vegan', 'Comfort'],
    ingredients: [ing('lentils', 300), ing('tomato', 500), ing('carrot', 150), ing('onion', 100), ing('garlic', 8), ing('olive_oil', 10)],
    steps: ['Zwiebel, Karotte und Knoblauch anbraten.', 'Tomaten und Linsen zugeben.', 'Mit Brühe weich kochen und pürieren.']
  }
]

export const RECIPE_BY_ID = new Map(RECIPES.map(r => [r.id, r]))
