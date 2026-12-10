import { partyBookingFailure } from '../helpers/partyOrderBooking.js'
import {
  applyPartyServicePackageBindings,
  normalizePartyServicePackageValues,
} from '../helpers/partyServicePackages.js'

const instanceIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const packageIdPattern = /^[a-f\d]{24}$/i
const isRecord = (value) => value && typeof value === 'object' && !Array.isArray(value)
const fail = (message) => partyBookingFailure(message, 400, 'partycrm_invalid_service_package')

export const bookingPackageLink = (selection) => selection?.packageInstanceId ? {
  packageInstanceId: selection.packageInstanceId,
  packageEntryId: selection.packageEntryId,
  detachedFieldIds: selection.detachedFieldIds || [],
} : {}

const hasLink = (selection) => ['packageInstanceId', 'packageEntryId', 'detachedFieldIds']
  .some((key) => Object.hasOwn(selection, key))

export const preparePartyBookingServicePackages = async ({ scopes, services, loadTemplates }) => {
  const instanceIds = new Set()
  const catalogIds = new Set()
  const requests = scopes.map(({ packages, previousPackages, selections, findPrior }) => {
    const previous = new Map((previousPackages || []).map((item) => [item.id, item]))
    const supplied = packages !== undefined
    const lines = supplied ? selections : selections.map((line) => {
      if (hasLink(line)) return line
      const prior = findPrior(line)
      return prior?.packageInstanceId
        ? { ...line, lineId: line.lineId || prior.lineId, ...bookingPackageLink(prior) }
        : line
    })
    const selectedInstanceIds = new Set(lines.map(({ packageInstanceId }) => packageInstanceId).filter(Boolean))
    const input = supplied ? packages : [...previous.values()].filter(({ id }) => selectedInstanceIds.has(id))
    if (!Array.isArray(input) || input.length > 50) fail('Допускается до 50 пакетов на площадку')
    for (const item of input) {
      if (!isRecord(item) || typeof item.id !== 'string' || !instanceIdPattern.test(item.id) ||
          typeof item.packageId !== 'string' || !packageIdPattern.test(item.packageId) ||
          instanceIds.has(item.id) || !selectedInstanceIds.has(item.id))
        fail('Проверьте выбранные пакеты и их услуги')
      instanceIds.add(item.id)
      const saved = previous.get(item.id)
      const packageId = item.packageId.toLowerCase()
      if (saved && String(saved.packageId) !== packageId) fail('Удалите прежний пакет перед заменой шаблона')
      if (!saved) catalogIds.add(packageId)
    }
    return { input, lines, previous, findPrior }
  })

  const templates = catalogIds.size ? await loadTemplates([...catalogIds]) : []
  const catalog = new Map(templates.map((item) => [String(item._id), item]))
  return requests.map(({ input, lines, previous, findPrior }) => {
    const links = new Map(input.map((item) => {
      const saved = previous.get(item.id)
      const packageId = item.packageId.toLowerCase()
      const template = saved ? null : catalog.get(packageId)
      if (!saved && !template) fail('Пакет больше недоступен. Выберите другой пакет.')
      if (!saved && (!Number.isSafeInteger(item.version) || item.version !== template.version))
        partyBookingFailure('Шаблон пакета изменился. Откройте заказ заново и добавьте пакет ещё раз.', 409, 'partycrm_service_package_changed')
      const definition = saved?.definition ?? { title: template.title, variables: template.variables, entries: template.entries }
      const values = normalizePartyServicePackageValues(definition, item.values)
      const snapshot = { id: item.id, packageId, version: saved?.version ?? template.version, definition, values }
      return [item.id, { snapshot, entriesUsed: new Set() }]
    }))

    const selections = lines.map((selection) => {
      if (!hasLink(selection)) return selection
      const link = links.get(selection.packageInstanceId)
      const entry = link?.snapshot.definition.entries.find(({ id }) => id === selection.packageEntryId)
      const serviceId = String(selection.serviceId).toLowerCase()
      if (!entry || String(entry.serviceId) !== serviceId || link.entriesUsed.has(entry.id) ||
          typeof selection.lineId !== 'string' || !instanceIdPattern.test(selection.lineId))
        fail('Проверьте, какие услуги входят в выбранный пакет')
      link.entriesUsed.add(entry.id)
      const prior = findPrior(selection)
      const configuration = prior?.serviceConfiguration?.definition ?? services.get(serviceId)?.configuration
      const parameters = applyPartyServicePackageBindings(
        selection.parameters ?? prior?.serviceConfiguration?.parameters ?? entry.parameters,
        entry,
        link.snapshot.values,
        configuration,
        selection.detachedFieldIds === undefined ? [] : selection.detachedFieldIds,
      )
      return { ...selection, ...(parameters === undefined ? {} : { parameters }) }
    })
    return { selections, packages: [...links.values()].map(({ snapshot }) => snapshot) }
  })
}
