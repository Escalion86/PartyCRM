'use client'

import { useEffect, useEffectEvent, useState } from 'react'
import { apiJson } from '@helpers/apiClient'
import { partyDateInZone } from '@helpers/partyWorkingSchedule'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'

const button =
  'min-h-11 cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-50'
const calendarSelect =
  'mt-1 min-h-11 w-full cursor-pointer rounded-lg border border-slate-300 bg-white px-3 py-2 disabled:cursor-not-allowed'
const monthFormatter = new Intl.DateTimeFormat('ru-RU', {
  month: 'long',
  timeZone: 'UTC',
})
const calendarMonths = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1).padStart(2, '0'),
  label: monthFormatter.format(Date.UTC(2000, index, 1)),
}))

export default function PartyOrderAvailabilityPicker({
  companyId,
  orderId,
  placeType,
  locationId,
  durationMinutes,
  selectedStart,
  timeZone,
  disabled,
  refreshKey,
  onSelect,
  onSelectionUnavailable,
}) {
  const [month, setMonth] = useState(() =>
    partyDateInZone(selectedStart || new Date(), timeZone).slice(0, 7)
  )
  const [day, setDay] = useState(() =>
    selectedStart ? partyDateInZone(selectedStart, timeZone) : ''
  )
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState({ key: '', scope: '', data: null, error: '' })
  const [unavailable, setUnavailable] = useState(false)
  const [calendarYear, calendarMonth] = month.split('-')
  const firstYear = Math.max(1, Number(calendarYear) - 10)
  const lastYear = Math.min(9999, Number(calendarYear) + 10)
  const calendarYears = Array.from(
    { length: lastYear - firstYear + 1 },
    (_, index) => String(firstYear + index).padStart(4, '0')
  )
  const scope = JSON.stringify([
    companyId,
    orderId,
    month,
    placeType,
    locationId,
  ])
  const key = JSON.stringify([
    scope,
    durationMinutes,
    refreshKey,
    retry,
  ])
  const valid = Boolean(
    month &&
    Number.isSafeInteger(Number(durationMinutes)) &&
    Number(durationMinutes) > 0 &&
    Number(durationMinutes) <= 10080 &&
    (placeType === 'client_address' || locationId)
  )
  const receive = useEffectEvent((data, resultKey, resultScope) => {
    const sameStart = (slot) => Date.parse(slot.startsAt) === Date.parse(selectedStart)
    if (!disabled && selectedStart && data.configured && state.scope === resultScope &&
        state.data?.days?.some(({ slots }) => slots.some(sameStart)) &&
        !data.days.some(({ slots }) => slots.some(sameStart))) {
      setUnavailable(true)
      onSelectionUnavailable?.()
    }
    setState({ key: resultKey, scope: resultScope, data, error: '' })
  })
  useEffect(() => {
    if (!valid) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const [year, monthNumber] = month.split('-').map(Number)
      const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
      apiJson('/api/party/orders/availability', {
        method: 'POST',
        headers: { 'x-partycrm-company-id': companyId },
        cache: 'no-store',
        signal: controller.signal,
        body: JSON.stringify({
          dateFrom: `${month}-01`,
          days,
          durationMinutes: Number(durationMinutes),
          placeType,
          locationId,
          ...(orderId ? { orderId } : {}),
        }),
      })
        .then((result) => {
          if (!controller.signal.aborted)
            receive(result.data, key, scope)
        })
        .catch((cause) => {
          if (!controller.signal.aborted)
            setState((previous) => ({
              ...previous,
              key,
              error: cause.message || 'Не удалось проверить свободное время',
            }))
        })
    }, 250)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    companyId,
    orderId,
    month,
    placeType,
    locationId,
    durationMinutes,
    valid,
    key,
    scope,
  ])
  const current = state.key === key
  const data = state.scope === scope ? state.data : null
  const pending = valid && !current
  const ready = valid && current && !state.error
  const daysInMonth = new Date(Date.UTC(Number(calendarYear), Number(calendarMonth), 0)).getUTCDate()
  const days = data?.days || Array.from({ length: daysInMonth }, (_, index) => ({
    date: `${month}-${String(index + 1).padStart(2, '0')}`,
    slots: [],
  }))
  const selectedDay = data?.days?.find((entry) => entry.date === day)
  const time = (value) =>
    new Date(value).toLocaleTimeString('ru-RU', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
    })
  const weekday = new Date(`${month}-01T12:00:00Z`).getUTCDay()
  const offset = (weekday + 6) % 7
  const changeCalendarMonth = (year, monthNumber) => {
    setMonth(`${year}-${monthNumber}`)
    setDay('')
  }
  return (
    <div className="min-w-0 space-y-4">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)] gap-3">
        <label className="block text-sm">
          Месяц
          <select
            className={calendarSelect}
            value={calendarMonth}
            disabled={disabled}
            onChange={(event) =>
              changeCalendarMonth(calendarYear, event.target.value)
            }
          >
            {calendarMonths.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Год
          <select
            className={calendarSelect}
            value={calendarYear}
            disabled={disabled}
            onChange={(event) =>
              changeCalendarMonth(event.target.value, calendarMonth)
            }
          >
            {calendarYears.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!valid ? (
        <p className="text-sm text-slate-600">
          Выберите место и длительность, чтобы увидеть доступное время.
        </p>
      ) : pending ? (
        <p role="status" className="text-sm text-slate-600">
          {data ? 'Пересчитываем свободное время…' : 'Проверяем свободное время…'}
        </p>
      ) : state.error ? (
        <div role="alert" className="text-sm text-red-800">
          <p>{state.error}</p>
          <button
            type="button"
            className={`${button} mt-2 border-sky-200 text-sky-800`}
            onClick={() => setRetry((value) => value + 1)}
          >
            Повторить проверку
          </button>
        </div>
      ) : ready && !data?.configured ? (
        <p
          role="status"
          className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950"
        >
          {data?.notice}
        </p>
      ) : null}
      {unavailable && !selectedStart && (
        <p role="status" className="text-sm text-amber-900">Прежнее время недоступно. Выберите новый интервал.</p>
      )}
      {(!ready || data?.configured) && (
        <>
          <p className="text-xs text-slate-600">
            Свободные дни для всего интервала. Часовой пояс: {timeZone}.
          </p>
          <div
            className="grid grid-cols-7 gap-1"
            aria-label="Календарь свободных дней"
          >
            {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((label) => (
              <span
                key={label}
                className="py-1 text-center text-xs text-slate-600"
              >
                {label}
              </span>
            ))}
            {Array.from({ length: offset }, (_, index) => (
              <span key={`empty-${index}`} />
            ))}
            {days.map((entry) => (
              <button
                key={entry.date}
                type="button"
                aria-label={ready ? `${entry.date}: ${entry.slots.length ? 'есть свободное время' : 'нет свободного времени'}` : entry.date}
                aria-pressed={day === entry.date}
                disabled={disabled || !ready || !entry.slots.length}
                className={`${button} px-1 ${day === entry.date ? partyTheme.buttonPrimary : 'border-slate-200 bg-white text-sky-900'}`}
                onClick={() => setDay(entry.date)}
              >
                {Number(entry.date.slice(-2))}
              </button>
            ))}
          </div>
          {day ? (
            <section className="space-y-3" aria-label="Доступное время дня" aria-busy={pending}>
              <h3 className="text-sm font-semibold">
                {new Date(`${day}T12:00:00Z`).toLocaleDateString('ru-RU', {
                  day: 'numeric',
                  month: 'long',
                })}
                : выберите интервал
              </h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {selectedDay?.slots.map((slot) => (
                  <button
                    key={slot.startsAt}
                    type="button"
                    className={`${button} ${Date.parse(selectedStart) === Date.parse(slot.startsAt) ? partyTheme.buttonPrimary : 'border-sky-200 text-sky-900 hover:bg-sky-50'}`}
                    aria-pressed={Date.parse(selectedStart) === Date.parse(slot.startsAt)}
                    disabled={disabled || !ready}
                    onClick={() => {
                      setUnavailable(false)
                      onSelect(slot)
                    }}
                  >
                    {time(slot.startsAt)} — {time(slot.endsAt)}
                  </button>
                ))}
              </div>
              {ready && !selectedDay?.slots.length && <p className="text-sm text-slate-600">В этот день нет свободного времени. Выберите другой день.</p>}
            </section>
          ) : (
            <p className="text-sm text-slate-600">
              Выберите день с доступным временем.
            </p>
          )}
        </>
      )}
      <p className="text-xs text-slate-600">
        Свободное время повторно проверяется при сохранении заказа.
      </p>
    </div>
  )
}
