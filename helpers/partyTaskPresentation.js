import { getPartyDayBounds, partyDateAtTime, partyDateInZone } from './partyWorkingSchedule.js'

const open = (task) => ['new', 'in_progress'].includes(task.status)
const dateOf = (value) => value && Number.isFinite(+new Date(value)) ? new Date(value) : null

const shiftedDay = (now, timeZone, days) => {
  const date = new Date(partyDateInZone(now, timeZone) + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export { getPartyDayBounds as getPartyTaskDayBounds } from './partyWorkingSchedule.js'

export const matchesPartyTaskFilter = (task, filter = 'open', now = new Date(), timeZone = 'Europe/Moscow') => {
  if (filter === 'all') return true
  if (filter === 'open') return open(task)
  const due = dateOf(task.dueAt)
  if (filter === 'overdue') return Boolean(open(task) && due && due < now)
  if (filter === 'undated') return open(task) && !due
  if (filter === 'today') {
    const { start, end } = getPartyDayBounds(now, timeZone)
    return Boolean(open(task) && due && due >= start && due < end)
  }
  return task.status === filter
}

export const getPartyTaskDueLabel = (task, now = new Date(), timeZone = 'Europe/Moscow') => {
  const due = dateOf(task.dueAt)
  if (!due) return 'Без срока'
  const today = partyDateInZone(now, timeZone)
  const dueDay = partyDateInZone(due, timeZone)
  const time = due.toLocaleTimeString('ru-RU', { timeZone, hour: '2-digit', minute: '2-digit' })
  const day = dueDay === today ? 'Сегодня' : dueDay === shiftedDay(now, timeZone, 1) ? 'Завтра' : due.toLocaleDateString('ru-RU', { timeZone, day: 'numeric', month: 'short', ...(dueDay.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) })
  return `${open(task) && due < now ? 'Просрочена · ' : ''}${day}, ${time}`
}

export const getPartyTaskQuickDate = (days, now = new Date(), timeZone = 'Europe/Moscow') => {
  const day = shiftedDay(now, timeZone, days)
  const date = partyDateAtTime(day, '10:00', timeZone)
  if (days === 0 && date <= now) {
    const endOfToday = partyDateAtTime(day, '23:59', timeZone)
    date.setTime(Math.min(+now + 60 * 60 * 1000, +endOfToday))
    date.setSeconds(0, 0)
  }
  return date
}
