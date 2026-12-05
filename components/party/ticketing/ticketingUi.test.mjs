import assert from 'node:assert/strict'
import test from 'node:test'
import { ticketKopecks, ticketMoney, ticketRubles, ticketDate, ticketLocalDate } from './ticketingUi.js'
import { parsePartyLocalDateTime } from '../../../helpers/partyWorkingSchedule.js'

test('the session card, edit form and stored instant use the same venue time', () => {
  const iso = '2026-12-05T03:00:00.000Z'
  const zone = 'Asia/Krasnoyarsk'
  assert.match(ticketDate(iso, zone), /10:00/)
  assert.equal(ticketLocalDate(iso, zone), '2026-12-05T10:00')
  assert.equal(parsePartyLocalDateTime(ticketLocalDate(iso, zone), zone), iso)
  assert.match(ticketDate(iso, 'Europe/Moscow'), /06:00/)
})

test('cashier amounts use integer kopecks for Russian decimal input', () => {
  assert.equal(ticketKopecks('1 234,56'), 123456)
  assert.equal(ticketKopecks('700.50'), 70050)
  assert.equal(ticketKopecks('0,01'), 1)
  assert.equal(ticketKopecks('0'), 0)
})

test('cashier never silently rounds, accepts exponents or negative amounts', () => {
  for (const input of [
    '',
    '-1',
    '12.345',
    '1e3',
    'NaN',
    'Infinity',
    '1,2,3',
    '90071992547409910',
  ])
    assert.equal(ticketKopecks(input), null)
  assert.equal(ticketMoney(undefined), '—')
})

test('displayed prices round-trip without losing a kopeck', () => {
  for (const amount of [0, 1, 10, 99, 100, 123456, 999999999999])
    assert.equal(ticketKopecks(ticketRubles(amount)), amount)
})
