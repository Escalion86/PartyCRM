import { normalizePartyServicePackageValues } from './partyServicePackages.js'

const packageLineFields = (item) => ({
  ...(item.lineId ? { lineId: item.lineId } : {}),
  ...(item.packageInstanceId ? {
    packageInstanceId: item.packageInstanceId,
    packageEntryId: item.packageEntryId,
    detachedFieldIds: item.detachedFieldIds || [],
  } : {}),
})

export const storedPartyOrderServiceSelection = (item) => {
  const parameters = item.serviceConfiguration?.parameters ?? item.parameters
  return {
    ...packageLineFields(item),
    serviceId: String(item.serviceId),
    quantity: item.quantity,
    ...(parameters ? { parameters } : {}),
  }
}

export const serializePartyOrderServiceSelection = (selection, parameters) => ({
  ...packageLineFields(selection),
  serviceId: selection.serviceId,
  quantity: Number(selection.quantity),
  ...(parameters ? { parameters } : {}),
})

export const retainPartyOrderServicePackages = (packages, selections) => {
  const packageIds = new Set(selections.map(({ packageInstanceId }) => packageInstanceId))
  return (packages || []).filter(({ id }) => packageIds.has(id))
}

export const serializePartyOrderServicePackages = (packages) => (packages || []).map(({ id, packageId, version, values, definition }) => ({
  id,
  packageId,
  version,
  values: normalizePartyServicePackageValues(definition, values),
}))

export const partyOrderPackageValuesError = ({ definition, values }) => {
  try {
    normalizePartyServicePackageValues(definition, values)
    return null
  } catch (error) {
    return error
  }
}

export const partyOrderPackageFieldLinks = (selection, instance, parameters, onChange) => {
  const entry = instance?.definition.entries.find(({ id }) => id === selection.packageEntryId)
  if (!entry?.bindings?.length) return undefined

  const detachedFields = selection.detachedFieldIds || []
  return Object.fromEntries(entry.bindings.map(({ fieldId, variableId }) => {
    const detached = detachedFields.includes(fieldId)
    const variable = instance.definition.variables.find(({ id }) => id === variableId)
    return [fieldId, {
      variableTitle: variable?.title,
      detached,
      onToggle: () => onChange({
        parameters,
        detachedFieldIds: detached
          ? detachedFields.filter((id) => id !== fieldId)
          : [...detachedFields, fieldId],
      }),
    }]
  }))
}
