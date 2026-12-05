import test from 'node:test'
import assert from 'node:assert/strict'
import { getPartyTaskQuickDate, matchesPartyTaskFilter, getPartyTaskDueLabel } from './partyTaskPresentation.js'

test('deadline filters distinguish open overdue, current-day, undated and completed tasks', () => {
  const now = new Date('2026-10-27T14:30:00+03:00')
  const task = { status: 'new', dueAt: new Date('2026-10-27T10:00:00+03:00') }
  assert.equal(matchesPartyTaskFilter(task, 'today', now), true)
  assert.equal(matchesPartyTaskFilter(task, 'overdue', now), true)
  assert.equal(matchesPartyTaskFilter({ ...task, status: 'done' }, 'overdue', now), false)
  assert.equal(matchesPartyTaskFilter({ ...task, dueAt: null }, 'undated', now), true)
  assert.equal(matchesPartyTaskFilter({ ...task, dueAt: null }, 'overdue', now), false)
  assert.equal(matchesPartyTaskFilter({ ...task, dueAt: new Date('2026-10-28T00:00:00+03:00') }, 'today', now), false)
})

test('today shortcut never chooses a morning deadline in the past or spills into tomorrow', () => {
  const zone = 'Asia/Krasnoyarsk'
  for (const clock of ['09:00', '16:15', '23:45']) {
    const now = new Date(`2026-10-27T${clock}:00+07:00`)
    const result = getPartyTaskQuickDate(0, now, zone)
    assert.ok(result > now)
    assert.ok(result < new Date('2026-10-28T00:00:00+07:00'))
    assert.equal(result.getUTCSeconds(), 0)
  }
  assert.equal(getPartyTaskQuickDate(1, new Date('2026-10-27T20:00:00+07:00'), zone).toISOString(), '2026-10-28T03:00:00.000Z')
})

test('deadline labels omit seconds and do not call a completed task overdue', () => {
  const now = new Date('2026-10-27T14:30:00+03:00')
  assert.equal(getPartyTaskDueLabel({ status: 'new', dueAt: new Date('2026-10-27T10:02:51+03:00') }, now), 'Просрочена · Сегодня, 10:02')
  assert.equal(getPartyTaskDueLabel({ status: 'done', dueAt: new Date('2026-10-27T10:02:51+03:00') }, now), 'Сегодня, 10:02')
})

test('today follows company midnight on a device working in another zone', () => {
  const now = new Date('2026-10-26T23:00:00Z')
  const task = { status: 'new', dueAt: '2026-10-27T03:00:00Z' }
  assert.equal(matchesPartyTaskFilter(task, 'today', now, 'Asia/Krasnoyarsk'), true)
  assert.equal(matchesPartyTaskFilter(task, 'today', now, 'UTC'), false)
  assert.equal(getPartyTaskDueLabel(task, now, 'Asia/Krasnoyarsk'), 'Сегодня, 10:00')
  assert.equal(getPartyTaskDueLabel(task, now, 'UTC'), 'Завтра, 03:00')
})
