import { describe, expect, it } from 'vitest'
import { exerciseIdFor, routineFromDay, applyProgramToState } from './ai-program.js'

describe('the AI program becomes real routines', () => {
  it('resolves catalogue names exactly and by search', () => {
    expect(exerciseIdFor('barbell bench press')).toBe('0025')
    expect(exerciseIdFor('Barbell Bench Press')).toBe('0025')
    expect(exerciseIdFor('front plank')).toBeTruthy()
    expect(exerciseIdFor('')).toBeNull()
    expect(exerciseIdFor('zzzz not an exercise zzzz')).toBeNull()
  })

  it('builds a routine with sets, reps and weights, and timed holds as time', () => {
    const routine = routineFromDay({
      name: 'KI-Push', weekday: 1,
      exercises: [
        { name: 'barbell bench press', sets: 4, reps: 8, unit: 'reps', startWeightKg: 60 },
        { name: 'front plank', sets: 3, reps: 30, unit: 's' },
        { name: 'invented exercise', sets: 3, reps: 10 },
        { name: 'barbell bench press', sets: 2, reps: 20 }
      ]
    })
    expect(routine.name).toBe('KI-Push')
    expect(routine.ex).toHaveLength(2) // the invented and the duplicate are dropped
    expect(routine.ex[0]).toMatchObject({ id: '0025', sets: 4, reps: 8, weight: 60 })
    expect(routine.ex[1].mode).toBe('time')
    expect(routine.ex[1].sec).toBe(30)
  })

  it('a day with nothing usable is null, not an empty routine', () => {
    expect(routineFromDay({ exercises: [{ name: 'nope' }] })).toBeNull()
    expect(routineFromDay(null)).toBeNull()
  })

  it('writes the days into the week plan and keeps the other weekdays', () => {
    const S = { routines: [], week: { 3: ['legacy'] } }
    const added = applyProgramToState(S, [
      { weekday: 1, name: 'A', exercises: [{ name: 'barbell bench press', sets: 3, reps: 10 }] },
      { weekday: 5, name: 'B', exercises: [{ name: 'barbell full squat', sets: 3, reps: 8 }] },
      { weekday: 9, name: 'C', exercises: [{ name: 'barbell deadlift', sets: 3, reps: 5 }] }
    ])
    expect(added).toHaveLength(2)
    expect(S.routines).toHaveLength(2)
    expect(S.week[1]).toEqual([S.routines[0].id])
    expect(S.week[5]).toEqual([S.routines[1].id])
    expect(S.week[3]).toEqual(['legacy'])
    expect(S.week[9]).toBeUndefined()
  })
})
