// Only visible deadlines and identifiers may enter a public cursor. The skip
// count lets a sparse search continue without exposing the last rejected row.
export const parseDueCursor = (cursor) => {
  if (!cursor) return { phase: 'dated', after: null, skip: 0 }
  const match = /^(dated|undated):(-?\d{1,15}|x):([a-f\d]{24}|x):(\d{1,9})$/.exec(cursor)
  if (!match) return null
  const [, phase, millis, id, skipped] = match
  if (millis !== 'x' && (phase !== 'dated' || id === 'x')) return null
  if (phase === 'dated' && id !== 'x' && millis === 'x') return null
  return { phase, after: id === 'x' ? null : { _id: id, dueAt: millis === 'x' ? null : new Date(Number(millis)) }, skip: Number(skipped) }
}

const encode = ({ phase, after, skip }) =>
  [phase, after?.dueAt ? +new Date(after.dueAt) : 'x', after?._id || 'x', skip].join(':')

export async function readPartyTaskDuePage({ Tasks, filter, cursor, project, limit, unrestrictedOrders }) {
  let state = parseDueCursor(cursor)
  const tasks = []
  let scanned = 0
  while (scanned < 1000) {
    const dated = state.phase === 'dated'
    const clauses = [filter]
    if (dated) clauses.push({ dueAt: { $type: 'date' } })
    else if (unrestrictedOrders) clauses.push({ dueAt: null })
    if (state.after) {
      clauses.push(dated
        ? { $or: [{ dueAt: { $gt: state.after.dueAt } }, { dueAt: state.after.dueAt, _id: { $gt: state.after._id } }] }
        : { _id: { $gt: state.after._id } })
    }
    const rows = await Tasks.find({ $and: clauses })
      .sort(dated ? { dueAt: 1, _id: 1 } : { _id: 1 })
      .skip(state.skip).limit(100).lean()
    const projection = await project(rows)
    for (const row of rows) {
      const visible = projection.get(String(row._id))
      if (visible && Boolean(visible.dueAt) === dated) {
        if (tasks.length === limit) return { tasks, nextCursor: encode(state) }
        tasks.push(row)
        state = { phase: state.phase, after: visible, skip: 0 }
      } else {
        state.skip++
      }
    }
    scanned += rows.length
    if (rows.length < 100) {
      if (!dated) return { tasks, nextCursor: null }
      state = { phase: 'undated', after: null, skip: 0 }
    }
  }
  return { tasks, nextCursor: encode(state) }
}
