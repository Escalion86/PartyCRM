'use client'

import { useId, useRef, useState } from 'react'
import Modal from '@components/Modal'
import partyTheme from '@components/party/PartyCompanyTheme.module.css'
import { isPartyServiceAvailable, validatePartyServiceQuantity } from '@helpers/partyOrderBooking'
import { partyOrderPackageValuesError } from '@helpers/partyOrderServicePackages'
import { emptyPartyOrderServiceParameters, previewPartyOrderService } from '@helpers/partyOrderServicePreview'
import {
  instantiatePartyServicePackage,
  normalizePartyServicePackageValues,
  validatePartyServicePackageBindingValues,
} from '@helpers/partyServicePackages'

const input = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 aria-invalid:border-red-700 sm:text-sm'
const button = 'min-h-11 cursor-pointer rounded-lg border border-sky-200 bg-white px-3 py-2 text-sm font-semibold text-sky-800 hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700 disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${partyTheme.buttonPrimary} min-h-11 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50`
const money = (value) => `${Number(value || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`

function PackageVariables({ definition, values, onChange, error }) {
  const formId = useId()
  if (!definition.variables.length) return null
  return (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {definition.variables.map(({ id, title, unit, min, max, allowDecimal, defaultValue }) => {
        const fieldId = `${formId}-${id}`
        const fieldError = error?.field === `values.${id}`
        const value = Object.hasOwn(values, id) ? values[id] : defaultValue
        if (!onChange) return (
          <p key={id} className="text-sm text-slate-700 [overflow-wrap:anywhere]">
            <span className="font-medium">{title}</span> · {value ?? '—'}{unit ? ` ${unit}` : ''}
          </p>
        )
        return (
          <div className="min-w-0" key={id}>
            <label htmlFor={fieldId} className="text-sm font-medium [overflow-wrap:anywhere]">
              {title}{unit ? <span className="ml-1 font-normal text-slate-600">({unit})</span> : null}
            </label>
            <input id={fieldId} type="number" className={input}
              inputMode={allowDecimal ? 'decimal' : 'numeric'} min={min ?? 0} max={max ?? 100000} step={allowDecimal ? 0.01 : 1}
              value={value ?? ''} required aria-invalid={fieldError || undefined} aria-describedby={fieldError ? `${fieldId}-error` : undefined}
              onChange={(event) => onChange({ ...values, [id]: event.target.value })} />
            {fieldError && <p id={`${fieldId}-error`} className="mt-1 text-sm text-red-800">{error.message}.</p>}
          </div>
        )
      })}
    </div>
  )
}

export function PartyOrderPackageList({ instances = [], lines, label, listClassName, renderLine, onChangeValues, showErrors }) {
  const seen = new Set()
  return (
    <ul className={listClassName} aria-label={label} role="list">
      {lines.map((line, index) => {
        const instance = instances.find(({ id }) => id === line.selection.packageInstanceId)
        if (!instance) return renderLine(line, index)
        if (seen.has(instance.id)) return null
        seen.add(instance.id)
        const packageLines = lines.map((entry, position) => ({ entry, position }))
          .filter(({ entry }) => entry.selection.packageInstanceId === instance.id)
        const error = onChangeValues ? partyOrderPackageValuesError(instance) : null
        const fieldValue = error?.field?.startsWith('values.') ? instance.values[error.field.slice(7)] : null
        return (
          <li key={instance.id} className="min-w-0 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="font-semibold text-slate-900 [overflow-wrap:anywhere]">{instance.definition.title}</p>
            <PackageVariables definition={instance.definition} values={instance.values}
              onChange={onChangeValues ? (values) => onChangeValues(instance.id, values) : undefined}
              error={showErrors || (fieldValue != null && fieldValue !== '') ? error : null} />
            <ul className={listClassName} aria-label={`Услуги пакета «${instance.definition.title}»`} role="list">
              {packageLines.map(({ entry, position }) => renderLine(entry, position, instance))}
            </ul>
          </li>
        )
      })}
    </ul>
  )
}

export function PartyOrderPackagesRead({ items, packages, renderLine, label = 'Услуги заказа', listClassName = 'space-y-2' }) {
  if (!items.length) return null
  return <PartyOrderPackageList instances={packages} lines={items.map((selection) => ({ selection }))} label={label} listClassName={listClassName}
    renderLine={({ selection }, index) => renderLine(selection, index)} />
}

const defaultValues = (template) => Object.fromEntries(template.variables.map(({ id, defaultValue }) => [id, defaultValue ?? '']))

export function PartyOrderPackagePicker({ templates, services, selections, context, remainingLines, canPrice, onClose, onApply }) {
  const [templateId, setTemplateId] = useState(() => templates.length === 1 ? String(templates[0]._id) : '')
  const [values, setValues] = useState(() => templates.length === 1 ? defaultValues(templates[0]) : {})
  const [edited, setEdited] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [instanceId] = useState(() => crypto.randomUUID())
  const templateInput = useRef(null)
  const template = templates.find(({ _id }) => String(_id) === templateId)
  const definition = template && { title: template.title, variables: template.variables, entries: template.entries }
  const instance = definition && { id: instanceId, packageId: templateId, version: template.version, definition, values }
  const valuesError = instance && partyOrderPackageValuesError(instance)
  const selectedIds = new Set(selections.map(({ serviceId }) => serviceId))
  const rows = definition?.entries.map((entry) => {
    const service = services.get(entry.serviceId)
    const title = service?.title || 'Услуга из пакета'
    let conflict = ''
    let bindingError = null
    if (!isPartyServiceAvailable(service, context)) conflict = 'Недоступна для выбранного типа заказа или места.'
    else if (selectedIds.has(entry.serviceId)) conflict = 'Уже есть в заказе для этого места.'
    else {
      try {
        validatePartyServiceQuantity(service, entry.quantity)
      } catch (error) {
        conflict = error.message
      }
      if (!conflict && !valuesError) {
        try {
          validatePartyServicePackageBindingValues(entry, values, service)
        } catch (error) {
          bindingError = error
        }
      }
    }
    return { entry, title, conflict, bindingError }
  }) || []
  const overLimit = rows.length > remainingLines
  const blockedRow = rows.find(({ conflict, bindingError }) => conflict || bindingError)
  let additions = []
  let previewError = ''
  if (instance && !blockedRow && !valuesError) {
    try {
      additions = instantiatePartyServicePackage(definition, values, services).map((selection) => {
        const service = services.get(selection.serviceId)
        const parameters = service.configuration
          ? { ...emptyPartyOrderServiceParameters(service.configuration), ...selection.parameters }
          : undefined
        return { ...selection, ...(parameters ? { parameters } : {}), packageInstanceId: instanceId }
      })
    } catch (error) {
      previewError = error.message
    }
  }
  const previews = additions.map((selection) => previewPartyOrderService(services.get(selection.serviceId), null, selection, [instance]))
  const completePreview = previews.length > 0 && previews.every(({ error }) => !error)
  const duration = previews.reduce((total, { item }) => total + Number(item.durationMinutes || 0) * item.quantity, 0)
  const price = previews.reduce((total, { item }) => total + Math.round(Number(item.unitPrice || 0) * 100) * item.quantity, 0) / 100

  const apply = () => {
    if (valuesError || !additions.length || overLimit) {
      setShowErrors(true)
      requestAnimationFrame(() => templateInput.current?.closest('[role="dialog"]')?.querySelector('[aria-invalid="true"]')?.focus())
      return
    }
    onApply({ ...instance, values: normalizePartyServicePackageValues(definition, values) }, additions.map((selection) => ({
      ...selection, lineId: crypto.randomUUID(),
    })))
  }

  return (
    <Modal open title="Добавить пакет" tone="party" onClose={onClose} initialFocusRef={templateInput} hasUnsavedChanges={edited}
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={button} onClick={onClose}>Отмена</button>
        <button type="button" className={primary} onClick={apply}
          disabled={!template || overLimit || Boolean(previewError || blockedRow)}>Добавить пакет</button>
      </div>}>
      <div className="min-w-0 space-y-4">
        <label className="block min-w-0 text-sm font-medium">
          Пакет услуг
          <select ref={templateInput} className={`${input} cursor-pointer`} value={templateId} onChange={(event) => {
            const nextId = event.target.value
            const nextTemplate = templates.find(({ _id }) => String(_id) === nextId)
            setTemplateId(nextId)
            setValues(nextTemplate ? defaultValues(nextTemplate) : {})
            setEdited(false)
            setShowErrors(false)
          }}>
            <option value="">Выберите пакет</option>
            {templates.map(({ _id, title }) => <option key={String(_id)} value={String(_id)}>{title}</option>)}
          </select>
        </label>
        {definition && (
          <>
            <PackageVariables definition={definition} values={values} error={showErrors ? valuesError : null} onChange={(next) => {
              setEdited(true)
              setValues(next)
            }} />
            <ul aria-label="Состав пакета" className="divide-y divide-slate-200 text-sm">
              {rows.map(({ entry, title, conflict, bindingError }, index) => {
                const preview = previews[index]
                return (
                  <li key={entry.id} className="min-w-0 space-y-1 py-2">
                    <p className="font-medium [overflow-wrap:anywhere]">{title}{entry.quantity > 1 ? ` · ${entry.quantity} выполн.` : ''}</p>
                    {preview && !preview.error ? (
                      <p className="text-slate-600">{Number(preview.item.durationMinutes || 0) * entry.quantity} мин{canPrice ? ` · ${money(preview.item.unitPrice * entry.quantity)}` : ''}</p>
                    ) : null}
                    {conflict && <p className="text-red-800">{conflict}</p>}
                    {bindingError && <p className="text-red-800" role="alert">{bindingError.message}.</p>}
                  </li>
                )
              })}
            </ul>
            {overLimit && <p role="alert" className="text-sm text-red-800">В заказе может быть до 100 позиций услуг.</p>}
            {previewError && <p role="alert" className="text-sm text-red-800">{previewError}.</p>}
            {completePreview ? (
              <p className="text-sm font-semibold text-slate-900" aria-live="polite">Пакет · {duration} мин{canPrice ? ` · ${money(price)}` : ''}</p>
            ) : previews.length > 0 ? (
              <p className="text-sm text-slate-600">После добавления проверьте параметры услуг, чтобы увидеть расчёт.</p>
            ) : null}
          </>
        )}
      </div>
    </Modal>
  )
}
