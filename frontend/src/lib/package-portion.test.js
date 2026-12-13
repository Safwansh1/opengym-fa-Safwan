import { describe, expect, it } from 'vitest'
import { packageWeight, packagePortion } from './package-portion.js'

const sandwich = {
  name: 'ja! Thunfisch Sandwich',
  packageGrams: 185,
  kcal100: 220, fat100: 8.2, saturated100: 1.4, carbs100: 26.5,
  sugar100: 3.1, fiber100: 1.8, protein100: 9.4, salt100: 0.9
}

describe('package percentage calculator', () => {
  it('reads the package weight and falls back to 100 g', () => {
    expect(packageWeight(sandwich)).toBe(185)
    expect(packageWeight({ packageGrams: null })).toBe(null)
  })

  it('turns 25, 50 and 100 percent into grams', () => {
    expect(packagePortion(sandwich, 25).grams).toBe(46)
    expect(packagePortion(sandwich, 50).grams).toBe(93)
    expect(packagePortion(sandwich, 100).grams).toBe(185)
  })

  it('scales all eight REWE values with the share', () => {
    const half = packagePortion(sandwich, 50)
    expect(half.kcal).toBe(205)
    expect(half.fat_g).toBe(7.6)
    expect(half.saturated_g).toBe(1.3)
    expect(half.carbs_g).toBe(24.6)
    expect(half.sugar_g).toBe(2.9)
    expect(half.fiber_g).toBe(1.7)
    expect(half.protein_g).toBe(8.7)
    expect(half.salt_g).toBe(0.84)
  })

  it('clamps the slider to 5 to 100 percent and marks a missing package weight', () => {
    expect(packagePortion(sandwich, 1).percent).toBe(5)
    expect(packagePortion(sandwich, 140).percent).toBe(100)
    const unknown = packagePortion({ kcal100: 100 }, 50)
    expect(unknown.grams).toBe(50)
    expect(unknown.fallback).toBe(true)
  })
})
