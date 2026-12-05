import { parsePartyInboxSchedule } from './partyInboxSchedule.js'
import { partyBookingFailure, partyMoneyKopecks } from './partyOrderBooking.js'

export const parsePartyWorkingSchedule = (value) => {
  if (value == null) return null
  try {
    return parsePartyInboxSchedule(value)
  } catch (cause) {
    partyBookingFailure(cause.message)
  }
}
export const normalizePartyRentalSettings = (body) => ({
  ...(Object.hasOwn(body, 'hourlyRentalRate')
    ? { hourlyRentalRate: partyMoneyKopecks(body.hourlyRentalRate) / 100 }
    : {}),
  ...(Object.hasOwn(body, 'workingSchedule')
    ? { workingSchedule: parsePartyWorkingSchedule(body.workingSchedule) }
    : {}),
})

export const normalizePartyWorkingTimeZone = (value, fallback = 'Europe/Moscow') => {
  const timeZone = typeof value === 'string' ? value.trim() : ''
  if (!timeZone) return fallback
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return timeZone
  } catch (error) {
    if (error instanceof RangeError) return fallback
    throw error
  }
}

const formatter = (timeZone) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
const readZonedParts = (value, dateTimeFormatter) =>
  Object.fromEntries(
    dateTimeFormatter
      .formatToParts(new Date(value))
      .filter((entry) => entry.type !== 'literal')
      .map((entry) => [entry.type, entry.value])
  )
export const partyZonedParts = (value, timeZone) =>
  readZonedParts(value, formatter(timeZone))
export const partyDateInZone = (value, timeZone) => {
  const parts = partyZonedParts(value, timeZone)
  return `${parts.year}-${parts.month}-${parts.day}`
}
export const partyDateAtTime = (date, time, timeZone) => {
  const target = Date.parse(`${date}T${time}:00Z`)
  if (!Number.isFinite(target))
    partyBookingFailure('Укажите существующую дату и время')
  let result = target
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = partyZonedParts(result, timeZone)
    const actual = Date.parse(
      `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`
    )
    const difference = target - actual
    if (!difference) return new Date(result)
    result += difference
  }
  partyBookingFailure(
    'Это местное время не существует в часовом поясе компании'
  )
}
export const formatPartyLocalDateTime = (value, timeZone) => {
  const { year, month, day, hour, minute } = partyZonedParts(value, timeZone)
  return `${year}-${month}-${day}T${hour}:${minute}`
}
export const parsePartyLocalDateTime = (value, timeZone) => {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(value)
  if (!match) partyBookingFailure('Укажите дату и время')
  const date = partyDateAtTime(match[1], match[2], timeZone)
  if (formatPartyLocalDateTime(date, timeZone) !== value)
    partyBookingFailure('Укажите существующую дату и время')
  return date.toISOString()
}
const millisecondsPerDay = 24 * 60 * 60 * 1000

const localWallTimeInUtc = (value, dateTimeFormatter) => {
  const { year, month, day, hour, minute, second } = readZonedParts(value, dateTimeFormatter)
  return Date.parse(`${year.padStart(4, '0')}-${month}-${day}T${hour}:${minute}:${second}Z`)
}

const startOfLocalDay = (midnight, dateTimeFormatter) => {
  const before = midnight - millisecondsPerDay
  const after = midnight + millisecondsPerDay
  const candidates = [before, after]
    .map((instant) => midnight - (localWallTimeInUtc(instant, dateTimeFormatter) - instant))
    .sort((a, b) => a - b)

  // When midnight repeats, use the first occurrence.
  const exact = candidates.find((instant) => localWallTimeInUtc(instant, dateTimeFormatter) === midnight)
  if (exact !== undefined) return new Date(exact)

  // A forward clock change can skip midnight or the whole calendar date.
  let lower = before
  let upper = after
  while (upper - lower > 1000) {
    const midpoint = Math.floor((lower + upper) / 2000) * 1000
    if (localWallTimeInUtc(midpoint, dateTimeFormatter) < midnight) lower = midpoint
    else upper = midpoint
  }
  return new Date(upper)
}

export const getPartyDayBounds = (now = new Date(), timeZone) => {
  const dateTimeFormatter = formatter(normalizePartyWorkingTimeZone(timeZone))
  const { year, month, day } = readZonedParts(now, dateTimeFormatter)
  const midnight = Date.parse(`${year.padStart(4, '0')}-${month}-${day}T00:00:00Z`)
  return {
    start: startOfLocalDay(midnight, dateTimeFormatter),
    end: startOfLocalDay(midnight + millisecondsPerDay, dateTimeFormatter),
  }
}
export const partyWorkingWindow = (date, schedule, timeZone) => {
  if (!schedule) return null
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay()
  const day =
    schedule.exceptions?.find((entry) => entry.date === date) ||
    schedule.week?.[weekday]
  if (!day || day.closed) return null
  return {
    startsAt: partyDateAtTime(date, day.opens, timeZone),
    endsAt: partyDateAtTime(date, day.closes, timeZone),
  }
}
export const isPartyWithinWorkingSchedule = ({
  startsAt,
  endsAt,
  schedule,
  timeZone,
}) => {
  const start = +new Date(startsAt)
  const end = +new Date(endsAt)
  if (
    !startsAt ||
    !endsAt ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start
  )
    return false
  if (schedule == null) return true
  const window = partyWorkingWindow(
    partyDateInZone(start, timeZone),
    schedule,
    timeZone
  )
  return Boolean(
    window &&
    start >= +window.startsAt &&
    end <= +window.endsAt
  )
}
