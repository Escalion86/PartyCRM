'use client'

import { useRef, useState } from 'react'
import usePartyUnsavedChanges from '@components/party/navigation/usePartyUnsavedChanges'
import PartyOrderServiceParameters from '@components/party/orders/PartyOrderServiceParameters'
import Modal from '@components/Modal'
import {
  getPartyServicePackageBindingFields,
  normalizePartyServicePackage,
} from '@helpers/partyServicePackages'
import { emptyPartyOrderServiceParameters } from '@helpers/partyOrderServicePreview'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'

const control = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-700 sm:text-sm'
const button = 'min-h-11 cursor-pointer rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-50'
const secondary = `${button} ${partyTheme.buttonSecondary}`
const primary = `${button} ${partyTheme.buttonPrimary}`
const removeButton = `${button} text-red-800 hover:bg-red-50`
const removeValue = (values, id) => Object.fromEntries(Object.entries(values).filter(([key]) => key !== id))

function PackageVariable({ variable, titleRef, onChange, onRemove, bindingsCount }) {
  const step = variable.allowDecimal ? '0.01' : '1'
  const numberMode = variable.allowDecimal ? 'decimal' : 'numeric'

  return (
    <div className="space-y-2 border-b border-slate-200 pb-3 last:border-b-0">
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <label className="min-w-0 text-sm font-medium">
          Название параметра
          <input ref={titleRef} className={control} value={variable.title} placeholder="Число участников" maxLength={180}
            onChange={(event) => onChange({ title: event.target.value })} />
        </label>
        <label className="min-w-0 text-sm font-medium">
          Значение по умолчанию
          <input className={control} type="number" step={step} inputMode={numberMode} value={variable.defaultValue ?? ''}
            placeholder="Пусто" onChange={(event) => onChange({ defaultValue: event.target.value })} />
        </label>
      </div>
      <details className="min-w-0">
        <summary className="min-h-11 w-fit cursor-pointer py-3 text-sm font-semibold text-sky-800">Единица и границы</summary>
        <div className="grid min-w-0 gap-3 sm:grid-cols-3">
          <label className="min-w-0 text-sm font-medium">
            Единица измерения
            <input className={control} placeholder="человек" maxLength={80} value={variable.unit ?? ''}
              onChange={(event) => onChange({ unit: event.target.value })} />
          </label>
          <label className="min-w-0 text-sm font-medium">
            Минимум
            <input className={control} type="number" step={step} inputMode={numberMode} value={variable.min ?? ''}
              onChange={(event) => onChange({ min: event.target.value })} />
          </label>
          <label className="min-w-0 text-sm font-medium">
            Максимум
            <input className={control} type="number" step={step} inputMode={numberMode} value={variable.max ?? ''}
              onChange={(event) => onChange({ max: event.target.value })} />
          </label>
        </div>
        <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 cursor-pointer accent-sky-700" checked={variable.allowDecimal === true}
            onChange={(event) => onChange({ allowDecimal: event.target.checked })} />
          Разрешить дробные значения
        </label>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {bindingsCount > 0 && <span className="text-xs text-slate-700">Связей с полями услуг — {bindingsCount}</span>}
        <button type="button" className={`${removeButton} ml-auto`} onClick={onRemove}>
          {bindingsCount ? 'Удалить параметр и связи' : 'Удалить параметр'}
        </button>
      </div>
    </div>
  )
}

function PackageEntry({ entry, service, variables, initialOpen, summaryRef, onChange, onRemove }) {
  const [open, setOpen] = useState(initialOpen)
  const title = service?.title || 'Недоступная услуга'
  const configuration = service?.configuration
  const fields = getPartyServicePackageBindingFields(configuration)
  const bindingsByField = new Map(entry.bindings.map((binding) => [binding.fieldId, binding.variableId]))
  const parameters = entry.parameters ?? emptyPartyOrderServiceParameters(configuration)
  const availableConfiguration = Array.isArray(configuration?.fields)
    ? { fields: configuration.fields.filter((field) => !bindingsByField.has(field.id)) }
    : configuration && { ...configuration, participantTiers: bindingsByField.has('participants') ? [] : configuration.participantTiers }
  const hasDefaults = Boolean(availableConfiguration && (availableConfiguration.fields?.length || availableConfiguration.participantTiers?.length ||
    availableConfiguration.optionGroups?.length || availableConfiguration.addons?.length))
  const invalidBindings = entry.bindings.filter(({ fieldId }) => !fields.some((field) => field.id === fieldId))

  const bind = (fieldId, variableId) => {
    const bindings = entry.bindings.filter((binding) => binding.fieldId !== fieldId)
    if (variableId) bindings.push({ fieldId, variableId })
    const nextParameters = !variableId ? parameters : Array.isArray(configuration?.fields)
      ? { values: removeValue(parameters.values || {}, fieldId) }
      : { ...parameters, participants: '' }
    onChange({ bindings, parameters: nextParameters })
  }

  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="min-w-0 rounded-xl border border-slate-200">
      <summary ref={summaryRef} className="min-h-11 cursor-pointer rounded-xl px-3 py-3 text-sm font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-sky-700 [overflow-wrap:anywhere]">
        {title}
        <span className="ml-2 text-xs font-normal text-slate-700">
          {entry.quantity > 1 ? `${entry.quantity} выполнений` : ''}
          {entry.quantity > 1 && entry.bindings.length > 0 ? ' · ' : ''}
          {entry.bindings.length > 0 ? `Связей — ${entry.bindings.length}` : ''}
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-200 p-3">
        {!service && <p className="text-sm text-red-800">Услуга недоступна в каталоге. Уберите её из пакета.</p>}
        {service?.repeatable && (
          <label className="block max-w-48 text-sm font-medium">
            Число выполнений
            <input className={control} type="number" inputMode="numeric" min={1} max={service.maxQuantity ?? 100000}
              value={entry.quantity} onChange={(event) => onChange({ quantity: event.target.value })} />
          </label>
        )}
        {variables.length > 0 && fields.length > 0 && (
          <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-semibold">Подстановка из пакета</legend>
            {fields.map((field) => (
              <label key={field.id} className="min-w-0 text-sm [overflow-wrap:anywhere]">
                {field.title}
                <select className={`${control} cursor-pointer`} value={bindingsByField.get(field.id) || ''}
                  onChange={(event) => bind(field.id, event.target.value)}>
                  <option value="">Отдельное значение</option>
                  {variables.map((variable) => (
                    <option key={variable.id} value={variable.id} disabled={variable.allowDecimal && !field.allowDecimal}>
                      {variable.title.trim() || 'Параметр без названия'}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        {service && invalidBindings.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-red-50 p-2 text-sm text-red-800">
            <p>Некоторые связанные поля услуги изменились в каталоге.</p>
            <button type="button" className={removeButton} onClick={() => onChange({
              bindings: entry.bindings.filter((binding) => !invalidBindings.includes(binding)),
            })}>Убрать недействующие связи</button>
          </div>
        )}
        {hasDefaults && (
          <div className="space-y-2">
            <p className="text-sm font-semibold">Значения по умолчанию</p>
            <PartyOrderServiceParameters
              title={title}
              configuration={availableConfiguration}
              parameters={parameters}
              canEdit
              canPrice={false}
              onChange={(parameters) => onChange({ parameters })}
            />
          </div>
        )}
        {entry.parameters && (
          <button type="button" className={secondary} onClick={() => onChange({ parameters: undefined })}>
            Сбросить значения услуги
          </button>
        )}
        <button type="button" className={removeButton} onClick={onRemove}>Убрать услугу из пакета</button>
      </div>
    </details>
  )
}

export default function PartyServicePackageModal({ companyId, template, services, onClose, onSave, onConflict }) {
  const [draft, setDraft] = useState(() => ({
    title: template.title || '',
    variables: template.variables || [],
    entries: template.entries || [],
  }))
  const [selectedService, setSelectedService] = useState('')
  const [lastEntryId, setLastEntryId] = useState('')
  const [lastVariableId, setLastVariableId] = useState('')
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const titleRef = useRef(null)
  const variableTitleRef = useRef(null)
  const addVariableRef = useRef(null)
  const serviceRef = useRef(null)
  const entrySummaryRef = useRef(null)
  const initialDraft = useRef(JSON.stringify(draft))
  const dirty = JSON.stringify(draft) !== initialDraft.current
  const availableServices = services.filter((service) => service.status !== 'archived')
  const servicesById = new Map(availableServices.map((service) => [String(service._id), service]))
  const usedServices = new Set(draft.entries.map((entry) => String(entry.serviceId)))
  usePartyUnsavedChanges(dirty, { scope: companyId, label: 'пакет услуг', pending: saving })

  const changeVariable = (id, patch) => setDraft((current) => ({
    ...current,
    variables: current.variables.map((variable) => variable.id === id ? { ...variable, ...patch } : variable),
  }))
  const addVariable = () => {
    const id = crypto.randomUUID()
    setDraft((current) => ({ ...current, variables: [...current.variables, { id, title: '', allowDecimal: false }] }))
    setLastVariableId(id)
    requestAnimationFrame(() => variableTitleRef.current?.focus())
  }
  const removeVariable = (id) => {
    setDraft((current) => ({
      ...current,
      variables: current.variables.filter((variable) => variable.id !== id),
      entries: current.entries.map((entry) => ({ ...entry, bindings: entry.bindings.filter(({ variableId }) => variableId !== id) })),
    }))
    requestAnimationFrame(() => addVariableRef.current?.focus())
  }
  const addEntry = () => {
    const serviceId = selectedService
    if (!servicesById.has(serviceId) || usedServices.has(serviceId)) return
    const id = crypto.randomUUID()
    setDraft((current) => ({ ...current, entries: [...current.entries, { id, serviceId, quantity: 1, bindings: [] }] }))
    setSelectedService('')
    setLastEntryId(id)
    requestAnimationFrame(() => entrySummaryRef.current?.focus())
  }
  const changeEntry = (id, patch) => setDraft((current) => ({
    ...current,
    entries: current.entries.map((entry) => entry.id === id ? { ...entry, ...patch } : entry),
  }))
  const removeEntry = (id) => {
    setDraft((current) => ({ ...current, entries: current.entries.filter((entry) => entry.id !== id) }))
    requestAnimationFrame(() => serviceRef.current?.focus())
  }

  const save = async () => {
    setError('')
    setSaving(true)
    try {
      const definition = normalizePartyServicePackage(draft, servicesById)
      await onSave({ ...definition, version: template.version })
    } catch (error) {
      setError(error.message || 'Не удалось сохранить пакет.')
      if (error.status === 409) {
        setConflict(true)
        onConflict()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      title={template._id ? 'Редактировать пакет' : 'Новый пакет услуг'}
      tone="party"
      size="xl"
      initialFocusRef={titleRef}
      hasUnsavedChanges={dirty}
      disableBackdropClick={saving}
      onClose={() => { if (!saving) onClose() }}
      footer={({ requestClose }) => (
        <div className="space-y-2">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800 [overflow-wrap:anywhere]">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={secondary} disabled={saving} onClick={requestClose}>Отмена</button>
            <button type="button" className={primary} disabled={saving || conflict} onClick={save}>
              {saving ? 'Сохраняем…' : 'Сохранить пакет'}
            </button>
          </div>
        </div>
      )}
    >
      <fieldset disabled={saving} className="min-w-0 space-y-6">
        <label className="block text-sm font-medium">
          Название пакета
          <input ref={titleRef} className={control} autoComplete="off" required maxLength={180} value={draft.title}
            onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} />
        </label>
        <section aria-label="Параметры пакета" className="space-y-3">
          <div>
            <h3 className="text-base font-semibold">Параметры пакета</h3>
            <p className="mt-1 text-sm text-slate-700">Создайте общее поле, например число участников. Затем выберите в услугах, куда подставлять это число.</p>
          </div>
          {draft.variables.map((variable) => (
            <PackageVariable
              key={variable.id}
              variable={variable}
              titleRef={variable.id === lastVariableId ? variableTitleRef : undefined}
              onChange={(patch) => changeVariable(variable.id, patch)}
              onRemove={() => removeVariable(variable.id)}
              bindingsCount={draft.entries.reduce((count, entry) => count + entry.bindings.filter(({ variableId }) => variableId === variable.id).length, 0)}
            />
          ))}
          <button type="button" ref={addVariableRef} className={secondary} disabled={draft.variables.length >= 20} onClick={addVariable}>
            Добавить параметр
          </button>
        </section>
        <section aria-label="Услуги в пакете" className="space-y-3">
          <h3 className="text-base font-semibold">Услуги в пакете</h3>
          {draft.entries.map((entry) => (
            <PackageEntry
              key={entry.id}
              entry={entry}
              service={servicesById.get(String(entry.serviceId))}
              variables={draft.variables}
              initialOpen={entry.id === lastEntryId}
              summaryRef={entry.id === lastEntryId ? entrySummaryRef : undefined}
              onChange={(patch) => changeEntry(entry.id, patch)}
              onRemove={() => removeEntry(entry.id)}
            />
          ))}
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <label className="min-w-0 flex-[1_1_12rem] text-sm font-medium">
              Услуга из каталога
              <select ref={serviceRef} className={`${control} cursor-pointer`} value={selectedService} onChange={(event) => setSelectedService(event.target.value)}>
                <option value="">Выберите услугу</option>
                {availableServices.filter((service) => !usedServices.has(String(service._id))).map((service) => (
                  <option key={service._id} value={service._id}>{service.title}</option>
                ))}
              </select>
            </label>
            <button type="button" className={secondary} disabled={!selectedService || draft.entries.length >= 20} onClick={addEntry}>
              Добавить услугу
            </button>
          </div>
        </section>
      </fieldset>
    </Modal>
  )
}
