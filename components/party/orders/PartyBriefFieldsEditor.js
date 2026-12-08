'use client'

import { useState } from 'react'
import { PARTY_BRIEF_FIELD_TYPES } from '@helpers/partyBriefTemplates'

const control =
  'mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900'
const button =
  'min-h-11 cursor-pointer rounded-lg border border-sky-200 px-3 py-2 text-sm font-medium text-sky-800 disabled:cursor-not-allowed disabled:opacity-50'

function BriefServiceCondition({ field, services, onChange, disabled }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const selected = field.serviceIds || []
  const available = [
    ...services,
    ...selected
      .filter((id) => !services.some((service) => String(service._id) === id))
      .map((id) => ({ _id: id, title: 'Сохранённая услуга' })),
  ]
  const filtered = available.filter(
    (service) =>
      !search.trim() ||
      service.title
        .toLocaleLowerCase('ru')
        .includes(search.trim().toLocaleLowerCase('ru'))
  )
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-lg border border-slate-200 bg-slate-50 p-3"
    >
      <summary className="min-h-8 cursor-pointer text-sm font-semibold text-slate-700">
        {selected.length
          ? `Показывать для выбранных услуг · ${selected.length}`
          : 'Показывать для любых услуг'}
      </summary>
      {open ? (
        <fieldset
          className="mt-3 space-y-2"
          disabled={disabled}
          aria-label={`Услуги вопроса ${field.label || 'без названия'}`}
        >
          <p className="text-xs text-slate-500">
            Без выбора услуг вопрос общий. Если выбраны несколько, достаточно
            любой из них в заказе.
          </p>
          {available.length > 8 ? (
            <label className="block text-sm">
              Поиск услуг
              <input
                className={control}
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          ) : null}
          <div className="max-h-64 overflow-auto">
            {filtered.map((service) => (
              <label
                key={String(service._id)}
                className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(String(service._id))}
                  onChange={(event) =>
                    onChange(
                      event.target.checked
                        ? [...selected, String(service._id)]
                        : selected.filter((id) => id !== String(service._id))
                    )
                  }
                />
                {service.title}
                {service.status === 'archived' ? ' · архив' : ''}
              </label>
            ))}
          </div>
          {!available.length ? (
            <p className="text-xs text-slate-500">
              Услуги компании пока не добавлены.
            </p>
          ) : null}
        </fieldset>
      ) : null}
    </details>
  )
}

export default function PartyBriefFieldsEditor({
  fields,
  persistedIds,
  services,
  disabled,
  removed,
  removedFieldPolicy,
  onFieldsChange,
  onRemovalChange,
  setRemoved,
  setRemovedFieldPolicy,
}) {
  const edit = (change) => onFieldsChange(change.fields)
  const editField = (id, change) =>
    edit({
      fields: fields.map((field) =>
        field.id === id ? { ...field, ...change } : field
      ),
    })
  const move = (index, offset) => {
    const nextFields = [...fields]
    const target = index + offset
    if (target < 0 || target >= nextFields.length) return
    ;[nextFields[index], nextFields[target]] = [
      nextFields[target],
      nextFields[index],
    ]
    edit({ fields: nextFields })
  }
  const removeField = (field, index) => {
    if (persistedIds.has(field.id))
      setRemoved((previous) => [...previous, { field, index }])
    edit({ fields: fields.filter((entry) => entry.id !== field.id) })
  }
  const chooseRemoval = (id, choice) => {
    if (choice === 'keep') {
      const item = removed.find((entry) => entry.field.id === id)
      const nextFields = [...fields]
      nextFields.splice(Math.min(item.index, nextFields.length), 0, item.field)
      setRemoved((previous) =>
        previous.filter((entry) => entry.field.id !== id)
      )
      edit({ fields: nextFields })
    } else onRemovalChange?.()
    setRemovedFieldPolicy((previous) => ({ ...previous, [id]: choice }))
  }

  return (
    <>
      <fieldset disabled={disabled} className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">
          Вопросы · {fields.length}
        </legend>
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-3"
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="min-w-0 flex-1 text-sm">
                Вопрос
                <input
                  maxLength={240}
                  className={control}
                  value={field.label}
                  onChange={(event) =>
                    editField(field.id, { label: event.target.value })
                  }
                />
              </label>
              <label className="text-sm sm:w-52">
                Тип ответа
                <select
                  className={`${control} cursor-pointer`}
                  disabled={
                    Boolean(field.legacyKey) || persistedIds.has(field.id)
                  }
                  value={field.type}
                  onChange={(event) =>
                    editField(field.id, {
                      type: event.target.value,
                      options:
                        event.target.value === 'select'
                          ? ['Первый вариант']
                          : [],
                    })
                  }
                >
                  {Object.entries(PARTY_BRIEF_FIELD_TYPES).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </label>
            </div>
            {field.type === 'select' && (
              <label className="block text-sm">
                Варианты ответа, каждый с новой строки
                <textarea
                  className={control}
                  rows={3}
                  value={(field.options || []).join('\n')}
                  onChange={(event) =>
                    editField(field.id, {
                      options: event.target.value.split('\n'),
                    })
                  }
                />
              </label>
            )}
            {field.type === 'note' ? (
              <label className="block text-sm">
                Текст заметки
                <textarea
                  className={control}
                  rows={3}
                  maxLength={4000}
                  value={field.content || ''}
                  onChange={(event) =>
                    editField(field.id, { content: event.target.value })
                  }
                />
              </label>
            ) : (
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={field.required !== false}
                  onChange={(event) =>
                    editField(field.id, { required: event.target.checked })
                  }
                />
                Обязательный вопрос
              </label>
            )}
            <BriefServiceCondition
              field={field}
              services={services}
              disabled={disabled}
              onChange={(serviceIds) => editField(field.id, { serviceIds })}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label={`Поднять вопрос ${field.label}`}
                className={button}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                Выше
              </button>
              <button
                type="button"
                aria-label={`Опустить вопрос ${field.label}`}
                className={button}
                disabled={index === fields.length - 1}
                onClick={() => move(index, 1)}
              >
                Ниже
              </button>
              <button
                type="button"
                className={`${button} ml-auto text-red-700`}
                onClick={() => removeField(field, index)}
              >
                Убрать вопрос
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          className={button}
          disabled={fields.length >= 100}
          onClick={() =>
            edit({
              fields: [
                ...fields,
                {
                  id: `new_${crypto.randomUUID().replaceAll('-', '')}`,
                  label: '',
                  type: 'text',
                  options: [],
                  legacyKey: null,
                  required: true,
                  serviceIds: [],
                },
              ],
            })
          }
        >
          Добавить вопрос
        </button>
      </fieldset>
      {removed.length > 0 && (
        <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <h3 className="text-sm font-semibold text-amber-900">
            Что сделать с убранными вопросами
          </h3>
          <p className="text-xs text-amber-900">
            Удаление вопроса не удаляет его ответы. Выберите действие для
            каждого вопроса.
          </p>
          {removed.map(({ field }) => (
            <label key={field.id} className="block text-sm">
              {field.label}
              <select
                className={`${control} cursor-pointer`}
                disabled={disabled}
                value={removedFieldPolicy[field.id] || ''}
                onChange={(event) =>
                  chooseRemoval(field.id, event.target.value)
                }
              >
                <option value="">Выберите действие</option>
                <option value="keep">Оставить вопрос в форме</option>
                <option value="archive">
                  Убрать вопрос, сохранить ответы в архиве
                </option>
              </select>
            </label>
          ))}
        </section>
      )}
    </>
  )
}
