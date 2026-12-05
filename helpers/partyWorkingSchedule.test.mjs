import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatPartyLocalDateTime,
  getPartyDayBounds,
  normalizePartyWorkingTimeZone,
  parsePartyLocalDateTime,
  partyDateAtTime,
  partyDateInZone,
  partyWorkingWindow,
  parsePartyWorkingSchedule,
  isPartyWithinWorkingSchedule,
} from './partyWorkingSchedule.js'

const timeZone = 'Asia/Krasnoyarsk'
const schedule = {
  week: Array.from({ length: 7 }, () => ({
    closed: false,
    opens: '09:00',
    closes: '21:00',
  })),
  exceptions: [
    { date: '2026-11-04', closed: false, opens: '11:00', closes: '18:00' },
    { date: '2026-11-05', closed: true, opens: '09:00', closes: '21:00' },
  ],
}
test('company local times are independent of the host timezone and use existing IANA rules', () => {
  assert.equal(
    partyDateAtTime('2026-11-03', '09:30', timeZone).toISOString(),
    '2026-11-03T02:30:00.000Z'
  )
  assert.equal(partyDateInZone('2026-11-03T18:00:00Z', timeZone), '2026-11-04')
})
test('a company local date and time round-trips across UTC midnight and rejects invalid input', () => {
  const date = '2026-12-05T00:15'
  const iso = '2026-12-04T17:15:00.000Z'
  assert.equal(parsePartyLocalDateTime(date, timeZone), iso)
  assert.equal(formatPartyLocalDateTime(iso, timeZone), date)
  assert.throws(() => parsePartyLocalDateTime('', timeZone), /Укажите дату и время/)
  assert.throws(() => parsePartyLocalDateTime('2026-02-31T10:00', timeZone), /существующую дату/)
  assert.throws(() => parsePartyLocalDateTime('2026-03-29T02:30', 'Europe/Berlin'), /местное время не существует/)
})

const isoDayBounds = (instant, zone) => {
  const { start, end } = getPartyDayBounds(instant, zone)
  return [start.toISOString(), end.toISOString()]
}

test('a forward midnight transition uses the first instant of the local calendar day', () => {
  const zone = 'America/Santiago'
  assert.deepEqual(isoDayBounds('2024-09-08T03:59:59Z', zone), [
    '2024-09-07T04:00:00.000Z', '2024-09-08T04:00:00.000Z',
  ])
  assert.deepEqual(isoDayBounds('2024-09-08T04:00:00Z', zone), [
    '2024-09-08T04:00:00.000Z', '2024-09-09T03:00:00.000Z',
  ])
  assert.throws(() => parsePartyLocalDateTime('2024-09-08T00:00', zone), /местное время не существует/)
})

test('both occurrences of a repeated midnight belong to the same calendar day', () => {
  for (const [zone, firstMidnight, secondMidnight, nextDay] of [
    ['Atlantic/Azores', '2024-10-27T00:00:00.000Z', '2024-10-27T01:00:00.000Z', '2024-10-28T01:00:00.000Z'],
    ['Asia/Amman', '2011-10-27T21:00:00.000Z', '2011-10-27T22:00:00.000Z', '2011-10-28T22:00:00.000Z'],
  ]) {
    assert.deepEqual(isoDayBounds(firstMidnight, zone), [firstMidnight, nextDay])
    assert.deepEqual(isoDayBounds(secondMidnight, zone), [firstMidnight, nextDay])
  }
})

test('day bounds follow the next available date when the dateline skips an entire day', () => {
  assert.deepEqual(isoDayBounds('2011-12-29T22:00:00Z', 'Pacific/Apia'), [
    '2011-12-29T10:00:00.000Z', '2011-12-30T10:00:00.000Z',
  ])
})

test('working time zone retains supported aliases and falls back for unsupported legacy values', () => {
  assert.equal(normalizePartyWorkingTimeZone(' US/Eastern '), 'US/Eastern')
  assert.equal(normalizePartyWorkingTimeZone('Legacy/Unknown_Zone', timeZone), timeZone)
  assert.equal(normalizePartyWorkingTimeZone(''), 'Europe/Moscow')
  assert.deepEqual(isoDayBounds('2026-12-04T22:00:00Z', 'Legacy/Unknown_Zone'), [
    '2026-12-04T21:00:00.000Z', '2026-12-05T21:00:00.000Z',
  ])
})

test('a date exception replaces the weekly window and closed dates have no slots', () => {
  const parsed = parsePartyWorkingSchedule(schedule)
  assert.equal(
    partyWorkingWindow('2026-11-04', parsed, timeZone).startsAt.toISOString(),
    '2026-11-04T04:00:00.000Z'
  )
  assert.equal(partyWorkingWindow('2026-11-05', parsed, timeZone), null)
})
test('disabled schedule accepts a valid interval across local midnight', () => {
  const interval = { startsAt: '2026-11-03T16:45:00Z', endsAt: '2026-11-03T18:00:00Z', timeZone }
  for (const disabled of [null, undefined]) {
    assert.equal(isPartyWithinWorkingSchedule({ ...interval, schedule: disabled }), true)
    assert.equal(isPartyWithinWorkingSchedule({ ...interval, endsAt: null, schedule: disabled }), false)
    assert.equal(isPartyWithinWorkingSchedule({ ...interval, endsAt: 'invalid', schedule: disabled }), false)
    assert.equal(isPartyWithinWorkingSchedule({ ...interval, endsAt: interval.startsAt, schedule: disabled }), false)
  }
})
test('configured schedule includes the full buffered occupation', () => {
  assert.equal(
    isPartyWithinWorkingSchedule({
      startsAt: '2026-11-03T02:00:00Z',
      endsAt: '2026-11-03T14:00:00Z',
      timeZone,
      schedule,
    }),
    true
  )
  assert.equal(
    isPartyWithinWorkingSchedule({
      startsAt: '2026-11-03T01:59:00Z',
      endsAt: '2026-11-03T03:00:00Z',
      timeZone,
      schedule,
    }),
    false
  )
  assert.equal(
    isPartyWithinWorkingSchedule({
      startsAt: '2026-11-03T02:00:00Z',
      endsAt: '2026-11-03T14:01:00Z',
      timeZone,
      schedule,
    }),
    false
  )
})
test('invalid calendar dates and duplicate exceptions cannot be saved', () => {
  assert.throws(() =>
    parsePartyWorkingSchedule({
      ...schedule,
      exceptions: [{ ...schedule.exceptions[0], date: '2026-02-30' }],
    })
  )
  assert.throws(() =>
    parsePartyWorkingSchedule({
      ...schedule,
      exceptions: [schedule.exceptions[0], schedule.exceptions[0]],
    })
  )
  assert.throws(() => partyDateAtTime('2026-03-29', '02:30', 'Europe/Berlin'))
})
