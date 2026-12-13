/* The package share of a supermarket product.
 *
 * A product from Open Food Facts carries its nutrition per 100 g/ml and, usually, the whole
 * package weight. The calculator turns a chosen percentage into the exact grams and scales all
 * eight REWE-style values, so "½ Packung" is as easy as a whole one. A product without a
 * package weight falls back to 100 g and the UI says so.
 */

const round = (n, digits = 0) => {
  const f = 10 ** digits
  return Math.round(Number(n) * f) / f
}
const value = n => (n == null || n === '' || !Number.isFinite(Number(n)) ? null : Number(n))

/** The whole package in g/ml, or null when the product does not say. */
export function packageWeight(product) {
  const grams = value(product?.packageGrams)
  return grams != null && grams > 0 ? grams : null
}

/** Grams and all eight values for a share of the package. 5 % is the smallest step. */
export function packagePortion(product, percent = 100) {
  const base = packageWeight(product) ?? 100
  const pct = Math.min(100, Math.max(5, Math.round(value(percent) ?? 100)))
  const grams = Math.round((base * pct) / 100)
  const factor = grams / 100
  const scale = (key, digits = 1) => {
    const raw = value(product?.[key])
    return raw == null ? null : round(raw * factor, digits)
  }
  return {
    percent: pct,
    grams,
    fallback: packageWeight(product) == null,
    kcal: scale('kcal100', 0),
    fat_g: scale('fat100'),
    saturated_g: scale('saturated100'),
    carbs_g: scale('carbs100'),
    sugar_g: scale('sugar100'),
    fiber_g: scale('fiber100'),
    protein_g: scale('protein100'),
    salt_g: scale('salt100', 2)
  }
}
