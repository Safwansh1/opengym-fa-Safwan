import { describe, expect, it } from 'vitest'
import { bmiFor, whoStage, healthyWeightRange, bmiMatrix, ownCell } from './bmi.js'

describe('WHO BMI calculator', () => {
  it('is weight divided by height squared', () => {
    expect(bmiFor(70, 175)).toBe(22.9)
    expect(bmiFor(80, 178)).toBe(25.2)
    expect(bmiFor(60, 160)).toBe(23.4)
  })

  it('returns null instead of a fake number when an input is missing', () => {
    expect(bmiFor(null, 178)).toBe(null)
    expect(bmiFor(80, 0)).toBe(null)
    expect(bmiFor('', '')).toBe(null)
  })

  it('uses the WHO cut points, including the exact boundaries', () => {
    expect(whoStage(18.4).id).toBe('under')
    expect(whoStage(18.5).id).toBe('normal')
    expect(whoStage(24.9).id).toBe('normal')
    expect(whoStage(25).id).toBe('pre')
    expect(whoStage(29.9).id).toBe('pre')
    expect(whoStage(30).id).toBe('adip1')
    expect(whoStage(35).id).toBe('adip2')
    expect(whoStage(40).id).toBe('adip3')
  })

  it('names the personal healthy weight range', () => {
    expect(healthyWeightRange(178)).toEqual({ minKg: 58.6, maxKg: 78.9 })
    expect(healthyWeightRange(200)).toEqual({ minKg: 74, maxKg: 99.6 })
    expect(healthyWeightRange(0)).toBe(null)
  })

  it('builds the 1,50–2,00 m by 45–130 kg matrix with a stage in every cell', () => {
    const matrix = bmiMatrix()
    expect(matrix.heights.length).toBe(51)
    expect(matrix.weights.length).toBe(18)
    expect(matrix.rows[0].height).toBe(150)
    expect(matrix.rows[matrix.rows.length - 1].height).toBe(200)
    expect(matrix.weights[0]).toBe(45)
    expect(matrix.weights[matrix.weights.length - 1]).toBe(130)
    const row = matrix.rows.find(r => r.height === 178)
    const cell = row.cells.find(c => c.weight === 80)
    expect(cell.bmi).toBe(25.2)
    expect(cell.stage.id).toBe('pre')
  })

  it('places the own row and the nearest 5 kg column', () => {
    expect(ownCell(178.2, 78.2)).toEqual({ height: 178, weight: 80 })
    expect(ownCell(181, 61)).toEqual({ height: 181, weight: 60 })
    expect(ownCell(null, 80)).toBe(null)
  })
})
