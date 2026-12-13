/* The built-in food catalogue and recipe library. They are code, not rows, so a fresh account
 * has something to search without a seed step and an update ships new entries. A custom food
 * (table `foods`) is merged in front of these. Nutrients are per 100 g or 100 ml; a piece food
 * names its average weight so the ingredient builder can offer "½ Stück". */

import { BLS_FOODS } from './bls.js'

// The basics come from the BLS 4.0 table (bls.js); a custom or imported CSV food is merged in
// front of them by the store. Nutrients are per 100 g or 100 ml, with the standard portion.
export const FOODS = BLS_FOODS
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
