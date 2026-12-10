import { validatePartyServiceQuantity } from './partyOrderBooking.js'

const valueLimit = 100000
const variableLimit = 20
const entryLimit = 20
const numericFieldTypes = new Set(['number', 'ranges', 'participantPricing'])

const invalid = (message, field) => {
  throw Object.assign(new Error(message), { status: 400, code: 'partycrm_invalid_service_package', field })
}

const isRecord = (value) => value != null && typeof value === 'object' && !Array.isArray(value)
const isBlank = (value) => value == null || (typeof value === 'string' && value.trim() === '')
const isId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) &&
  !Object.hasOwn(Object.prototype, value)

const boundedList = (value, limit, message) => {
  if (!Array.isArray(value) || value.length > limit) invalid(message)
  return value
}

const name = (value, message) => {
  const result = typeof value === 'string' ? value.trim() : ''
  if (!result || result.length > 180) invalid(message)
  return result
}

const readNumber = (value, { min, max, allowDecimal }, message, field) => {
  const input = typeof value === 'string' ? value.trim().replace(',', '.') : value
  const number = typeof input === 'number' || (typeof input === 'string' && /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(input))
    ? Number(input)
    : NaN
  const scale = allowDecimal ? 100 : 1
  const scaled = Math.round(number * scale)
  if (!Number.isSafeInteger(scaled) || Math.abs(number * scale - scaled) > 1e-7 ||
      number < (min ?? 0) || number > (max ?? valueLimit)) invalid(message, field)
  return scaled / scale || 0
}

const uniqueId = (id, ids, message) => {
  if (!isId(id) || ids.has(id)) invalid(message)
  ids.add(id)
  return id
}

const normalizeVariable = (value, ids) => {
  if (!isRecord(value)) invalid('Проверьте параметры пакета')
  const id = uniqueId(value.id, ids, 'Проверьте идентификаторы параметров пакета')
  const title = name(value.title, 'Укажите название параметра пакета до 180 символов')
  const unit = typeof value.unit === 'string' ? value.unit.trim() : ''
  if (unit.length > 80) invalid(`Укажите единицу измерения до 80 символов в поле «${title}»`)
  const allowDecimal = value.allowDecimal === true
  const message = `Проверьте допустимые значения поля «${title}»`
  const min = isBlank(value.min) ? null : readNumber(value.min, { allowDecimal }, message)
  const max = isBlank(value.max) ? null : readNumber(value.max, { allowDecimal, min }, message)
  const defaultValue = isBlank(value.defaultValue) ? null
    : readNumber(value.defaultValue, { min, max, allowDecimal }, `Проверьте значение по умолчанию поля «${title}»`)
  return { id, title, unit, allowDecimal, min, max, defaultValue }
}

const bindingField = ({ id, title, unit, allowDecimal, min, max, tiers, type }) => {
  const intervals = type === 'ranges' ? tiers : null
  return {
    id, title, unit, allowDecimal: allowDecimal === true,
    min: min ?? intervals?.[0]?.min ?? (type === 'participantPricing' ? 1 : 0),
    max: max ?? intervals?.at(-1)?.max ?? valueLimit,
    intervals,
  }
}

export const getPartyServicePackageBindingFields = (configuration) => {
  if (Array.isArray(configuration?.fields)) {
    return configuration.fields
      .filter(({ type }) => numericFieldTypes.has(type))
      .map(bindingField)
  }
  if (configuration?.participantTiers?.length) {
    return [bindingField({
      id: 'participants', title: 'Количество участников', unit: 'чел.',
      type: 'ranges', tiers: configuration.participantTiers,
    })]
  }
  return []
}

const readBindingValue = (value, field, serviceTitle) => {
  const message = `Проверьте значение «${field.title}» для услуги «${serviceTitle}»`
  const number = readNumber(value, field, message)
  if (field.intervals && !field.intervals.some(({ min, max }) => number >= min && (max == null || number <= max)))
    invalid(message)
  return number
}

const readChoices = (value, options, title) => {
  const message = `Проверьте варианты поля «${title}»`
  const items = boundedList(value, 50, message)
  if (new Set(items).size !== items.length || items.some((id) => !options.some((option) => option.id === id)))
    invalid(message)
  return [...items]
}

const normalizePresetParameters = (input, service, bindingFields, targetIds) => {
  if (input == null) return undefined
  const message = `Проверьте параметры услуги «${service.title}»`
  const { configuration } = service
  if (!isRecord(input)) invalid(message)
  if (!configuration) {
    if (Object.keys(input).length) invalid(message)
    return undefined
  }

  if (Array.isArray(configuration.fields)) {
    if (Object.keys(input).some((key) => key !== 'values') || (input.values != null && !isRecord(input.values)))
      invalid(message)
    const values = []
    for (const [id, value] of Object.entries(input.values ?? {})) {
      const field = configuration.fields.find((field) => field.id === id)
      if (!field) invalid(message)
      if (targetIds.has(id) || isBlank(value)) continue
      const numeric = bindingFields.find((entry) => entry.id === id)
      if (numeric) {
        values.push([id, readBindingValue(value, numeric, service.title)])
      } else {
        const selected = readChoices(field.type === 'select' ? [value] : value, field.options, field.title)
        if (selected.length) values.push([id, field.type === 'select' ? selected[0] : selected])
      }
    }
    return values.length ? { values: Object.fromEntries(values) } : undefined
  }

  if (Object.keys(input).some((key) => !['participants', 'addonIds', 'optionIds'].includes(key)) ||
      (input.optionIds != null && !isRecord(input.optionIds))) invalid(message)
  const parameters = {}
  if (!targetIds.has('participants') && !isBlank(input.participants)) {
    if (!bindingFields.length) invalid(message)
    parameters.participants = readBindingValue(input.participants, bindingFields[0], service.title)
  }
  const addonIds = readChoices(input.addonIds ?? [], configuration.addons ?? [], 'Дополнения')
  if (addonIds.length) parameters.addonIds = addonIds
  const optionIds = []
  for (const [id, value] of Object.entries(input.optionIds ?? {})) {
    const group = configuration.optionGroups?.find((option) => option.id === id)
    if (!group) invalid(message)
    if (!isBlank(value)) optionIds.push([id, readChoices([value], group.options, group.title)[0]])
  }
  if (optionIds.length) parameters.optionIds = Object.fromEntries(optionIds)
  return Object.keys(parameters).length ? parameters : undefined
}

export const normalizePartyServicePackage = (input, servicesById) => {
  if (!isRecord(input)) invalid('Проверьте настройки пакета')
  const title = name(input.title, 'Укажите название пакета до 180 символов')
  const variableIds = new Set()
  const variables = boundedList(input.variables ?? [], variableLimit, 'Добавьте до 20 параметров пакета')
    .map((value) => normalizeVariable(value, variableIds))
  const entryIds = new Set()
  const serviceIds = new Set()
  const entries = boundedList(input.entries, entryLimit, 'Добавьте до 20 услуг в пакет')
    .map((entry) => {
      if (!isRecord(entry)) invalid('Проверьте состав пакета')
      const id = uniqueId(entry.id, entryIds, 'Проверьте идентификаторы позиций пакета')
      const { serviceId } = entry
      if (!isId(serviceId)) invalid('Выберите услуги из справочника компании')
      if (serviceIds.has(serviceId)) invalid('Для повторов услуги измените количество её выполнений')
      serviceIds.add(serviceId)
      const service = servicesById.get(serviceId)
      if (!service || service.status === 'archived') invalid('В пакете можно использовать только доступные услуги компании')
      const quantity = readNumber(entry.quantity ?? 1, { min: 1 }, `Укажите целое количество выполнений услуги «${service.title}»`)
      validatePartyServiceQuantity(service, quantity)
      const bindingFields = getPartyServicePackageBindingFields(service.configuration)
      const targetIds = new Set()
      const bindings = boundedList(entry.bindings ?? [], bindingFields.length, `Проверьте связи услуги «${service.title}»`)
        .map((binding) => {
          if (!isRecord(binding)) invalid(`Проверьте связи услуги «${service.title}»`)
          const field = bindingFields.find(({ id }) => id === binding.fieldId)
          const variable = variables.find(({ id }) => id === binding.variableId)
          if (!field || !variable || targetIds.has(field.id))
            invalid(`Проверьте связи услуги «${service.title}»`)
          if (variable.allowDecimal && !field.allowDecimal)
            invalid(`Для поля «${field.title}» услуги «${service.title}» нужен целочисленный параметр пакета`)
          if ((variable.min ?? 0) > field.max || (variable.max ?? valueLimit) < field.min)
            invalid(`У поля «${field.title}» услуги «${service.title}» и поля «${variable.title}» нет общих допустимых значений`)
          if (variable.defaultValue != null) readBindingValue(variable.defaultValue, field, service.title)
          targetIds.add(field.id)
          return { fieldId: field.id, variableId: variable.id }
        })
      const parameters = normalizePresetParameters(entry.parameters, service, bindingFields, targetIds)
      return { id, serviceId, quantity, bindings, ...(parameters ? { parameters } : {}) }
    })
  if (!entries.length) invalid('Добавьте хотя бы одну услугу в пакет')
  return { title, variables, entries }
}

export const normalizePartyServicePackageValues = (definition, values = {}, { allowIncomplete = false } = {}) => {
  if (!isRecord(values) || Object.keys(values).some((id) => !definition.variables.some((variable) => variable.id === id)))
    invalid('Проверьте значения параметров пакета')
  return Object.fromEntries(definition.variables.map((variable) => {
    const { id, title, min, max, allowDecimal, defaultValue } = variable
    const input = Object.hasOwn(values, id) ? values[id] : defaultValue
    const field = `values.${id}`
    if (isBlank(input)) {
      if (allowIncomplete) return [id, null]
      invalid(`Заполните поле «${title}» пакета`, field)
    }
    const minText = (min ?? 0).toLocaleString('ru-RU')
    const maxText = (max ?? valueLimit).toLocaleString('ru-RU')
    const precision = allowDecimal ? 'число с точностью до двух знаков' : 'целое число'
    return [id, readNumber(input, variable, `Укажите ${precision} от ${minText} до ${maxText} в поле «${title}»`, field)]
  }))
}

export const validatePartyServicePackageBindingValues = (entry, values, service) => {
  const fields = getPartyServicePackageBindingFields(service.configuration)
  for (const { fieldId, variableId } of entry.bindings) {
    const field = fields.find(({ id }) => id === fieldId)
    if (!field) invalid('Услуга больше не поддерживает связанный параметр пакета')
    try {
      readBindingValue(values[variableId], field, service.title)
    } catch (error) {
      invalid(error.message, `values.${variableId}`)
    }
  }
}

export const applyPartyServicePackageBindings = (parameters, entry, values, configuration, detachedFieldIds = []) => {
  const message = 'Проверьте отключённые связи параметров услуги с пакетом'
  const { bindings } = entry
  const detached = boundedList(detachedFieldIds, bindings.length, message)
  if (new Set(detached).size !== detached.length || detached.some((id) => !bindings.some(({ fieldId }) => fieldId === id)))
    invalid(message)
  const activeBindings = bindings.filter(({ fieldId }) => !detached.includes(fieldId))
  if (!activeBindings.length) return parameters
  const fields = getPartyServicePackageBindingFields(configuration)
  const updates = activeBindings.map(({ fieldId, variableId }) => {
    if (!fields.some(({ id }) => id === fieldId))
      invalid('Услуга больше не поддерживает связанный параметр пакета')
    return [fieldId, Object.hasOwn(values, variableId) ? values[variableId] : null]
  })
  const updatesByField = Object.fromEntries(updates)
  return Array.isArray(configuration.fields)
    ? { ...parameters, values: { ...parameters?.values, ...updatesByField } }
    : { ...parameters, ...updatesByField }
}

export const instantiatePartyServicePackage = (definition, values, servicesById) => {
  const normalizedValues = normalizePartyServicePackageValues(definition, values, { allowIncomplete: true })
  return definition.entries.map((entry) => {
    const { id, serviceId, quantity } = entry
    const service = servicesById.get(serviceId)
    if (!service || service.status === 'archived') invalid('Одна из услуг пакета больше недоступна')
    const parameters = applyPartyServicePackageBindings(entry.parameters, entry, normalizedValues, service.configuration)
    return { serviceId, quantity, packageEntryId: id, ...(parameters ? { parameters } : {}) }
  })
}

export const resolvePartyServicePackageSelection = (selection, servicePackages, configuration) => {
  const { packageInstanceId, packageEntryId, detachedFieldIds } = selection
  if (!packageInstanceId) return selection
  const instance = servicePackages.find(({ id }) => id === packageInstanceId)
  const entry = instance?.definition.entries.find(({ id }) => id === packageEntryId)
  if (!entry || entry.serviceId !== String(selection.serviceId)) invalid('Проверьте позицию в пакете услуг')
  const parameters = applyPartyServicePackageBindings(selection.parameters, entry, instance.values, configuration, detachedFieldIds)
  return { ...selection, ...(parameters ? { parameters } : {}) }
}
