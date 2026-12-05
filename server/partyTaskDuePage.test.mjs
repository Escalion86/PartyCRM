import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { parseDueCursor, readPartyTaskDuePage } from './partyTaskDuePage.js'

const require = createRequire(import.meta.url)
const sift = createRequire(require.resolve('mongoose/package.json'))('sift')
const id = n => String(n).padStart(24, '0')
const day = n => new Date(Date.UTC(2026, 11, n))
const model = tasks => ({
  find({ $and }) {
    // Mongoose's in-memory matcher calls the BSON date type "timestamp".
    const filter = { $and: $and.map(clause => clause.dueAt?.$type === 'date' ? { dueAt: { $type: 'timestamp' } } : clause) }
    let rows = tasks.filter(sift(filter))
    return {
      sort(keys) {
        rows.sort((a, b) => {
          for (const key of Object.keys(keys)) {
            if (a[key] < b[key]) return -1
            if (a[key] > b[key]) return 1
          }
          return 0
        })
        return this
      },
      skip(n) { rows = rows.slice(n); return this },
      limit(n) { rows = rows.slice(0, n); return this },
      lean: async () => rows,
    }
  },
})
const project = async rows => new Map(rows.filter(task => !task.hidden)
  .map(task => [task._id, task.redacted ? { ...task, dueAt: null } : task]))

test('deadline ordering spans pages, breaks ties by id and places redacted and absent deadlines last', async () => {
  const rows = Array.from({length: 55}, (_, i) => ({ _id: id(i + 1), dueAt: day(2) }))
  rows[0].dueAt = day(1)
  rows[1].dueAt = null
  rows[2].redacted = true
  rows[3].hidden = true
  const args = { Tasks: model(rows), filter: {}, project, limit: 50 }
  const first = await readPartyTaskDuePage({...args, cursor: ''})
  assert.equal(first.tasks.length, 50)
  assert.equal(first.tasks[0]._id, id(1))
  const second = await readPartyTaskDuePage({...args, cursor: first.nextCursor})
  assert.equal(second.nextCursor, null)
  const expected = [rows[0], ...rows.slice(4), rows[1], rows[2]].map(r => r._id)
  assert.deepEqual([...first.tasks, ...second.tasks].map(r => r._id), expected)
})

test('sparse search can continue without including a hidden deadline or id in its cursor', async () => {
  const rows = Array.from({length: 1001}, (_, i) => ({ _id: id(i + 1), dueAt: day(2), hidden: i < 1000 }))
  const args = { Tasks: model(rows), filter: {}, project, limit: 50, unrestrictedOrders: true }
  const first = await readPartyTaskDuePage({...args, cursor: ''})
  assert.deepEqual(first.tasks, [])
  assert.deepEqual(parseDueCursor(first.nextCursor), { phase: 'dated', after: null, skip: 1000 })
  const second = await readPartyTaskDuePage({...args, cursor: first.nextCursor})
  assert.deepEqual(second.tasks, [rows.at(-1)])
  assert.equal(second.nextCursor, null)
  assert.equal(parseDueCursor('dated:0:x:0'), null)
  assert.equal(parseDueCursor('unexpected'), null)
})
