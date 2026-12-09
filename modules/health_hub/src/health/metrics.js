import { all, get } from '../db.js'

export const dailyRows = (uid, from, to) =>
  all('SELECT * FROM daily_metrics WHERE uid = ? AND day BETWEEN ? AND ? ORDER BY day', uid, from, to)

export const latestDaily = uid =>
  get('SELECT * FROM daily_metrics WHERE uid = ? ORDER BY day DESC LIMIT 1', uid) || null

export const metricRows = (uid, metric, from, to) =>
  all(`SELECT day, start_at, end_at, value, value2, value3, unit
       FROM samples WHERE uid = ? AND metric = ? AND day BETWEEN ? AND ? ORDER BY start_at`,
  uid, metric, from, to)

export const recentWorkouts = (uid, fromIso, toIso) =>
  all(`SELECT * FROM workouts WHERE uid = ? AND start_at BETWEEN ? AND ? ORDER BY start_at DESC`,
    uid, fromIso, toIso)

export const workoutById = (uid, id) =>
  get('SELECT * FROM workouts WHERE uid = ? AND id = ?', uid, id) || null

export const workoutPoints = id =>
  all('SELECT t, hr, pace, elevation, lat, lon, cadence FROM workout_samples WHERE workout_id = ? ORDER BY t', id)
