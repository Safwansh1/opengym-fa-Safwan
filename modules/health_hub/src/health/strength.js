/* openGym's own strength workouts, read from the core document without writing to it. A finished
 * session is { id, d, start, end, name, entries: [{ id, sets: [{ w, r, done }] }] }; the load
 * here is what the calorie and recovery engines need, not a copy of the log. */
export function strengthSessions(st, from, to) {
  const list = Array.isArray(st?.workouts) ? st.workouts : []
  const out = []
  for (const w of list) {
    if (!w || typeof w.d !== 'string' || w.d < from || w.d > to) continue
    const start = Number(w.start) > 0 ? Number(w.start) : null
    const end = Number(w.end) > 0 ? Number(w.end) : null
    const durationMin = start && end && end > start ? Math.min(360, Math.round((end - start) / 60000)) : null
    let volumeKg = 0, sets = 0, bestE1rm = 0
    for (const entry of Array.isArray(w.entries) ? w.entries : []) {
      for (const s of Array.isArray(entry?.sets) ? entry.sets : []) {
        if (!s || s.done === false) continue
        const reps = Number(s.r), weight = Number(s.w)
        if (reps > 0 && weight > 0) {
          volumeKg += reps * weight; sets++
          bestE1rm = Math.max(bestE1rm, weight * (1 + reps / 30))
        }
        else if (reps > 0) sets++
      }
    }
    out.push({
      id: w.id, day: w.d, start, end, durationMin,
      name: w.name || 'Strength', sets, volumeKg: Math.round(volumeKg),
      bestE1rmKg: bestE1rm > 0 ? Math.round(bestE1rm) : null
    })
  }
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

export function strengthByDay(sessions) {
  const map = new Map()
  for (const s of sessions) {
    const cur = map.get(s.day) || { durationMin: 0, volumeKg: 0, sets: 0, sessions: 0 }
    cur.durationMin += s.durationMin || 0
    cur.volumeKg += s.volumeKg || 0
    cur.sets += s.sets || 0
    cur.sessions++
    map.set(s.day, cur)
  }
  return map
}
