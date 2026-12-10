import { calculatePartyServiceConfiguration } from './partyServiceConfiguration.js'
import { resolvePartyServicePackageSelection } from './partyServicePackages.js'

export const emptyPartyOrderServiceParameters = (configuration) =>
  Array.isArray(configuration?.fields)
    ? { values: {} }
    : { participants: '', addonIds: [], optionIds: {} }

export const previewPartyOrderService = (service, prior, selection, servicePackages = []) => {
  const saved = prior?.serviceConfiguration
  const configuration = saved?.definition ?? ((!prior || selection.parameters) ? service?.configuration : null)
  const parameters = selection.parameters ?? saved?.parameters
  const item = {
    ...prior,
    serviceId: selection.serviceId,
    quantity: selection.quantity,
    unitPrice: prior?.unitPrice ?? service?.price ?? 0,
    durationMinutes: prior?.durationMinutes ?? service?.duration ?? 0,
    includedRentalMinutes: prior?.includedRentalMinutes ?? service?.includedRentalMinutes ?? 0,
    title: prior?.title || service?.title || 'Сохранённая услуга',
  }

  if (!configuration) return {
    item,
    configuration: null,
    error: parameters ? { message: 'Параметры услуги изменились в справочнике. Добавьте услугу заново.' } : null,
  }

  const input = parameters ?? emptyPartyOrderServiceParameters(configuration)
  const pricedService = saved ? {
    ...service,
    title: item.title,
    configuration,
    price: saved.basePrice ?? 0,
    duration: saved.baseDuration ?? 0,
  } : service

  let effectiveInput = input
  try {
    effectiveInput = selection.packageInstanceId
      ? resolvePartyServicePackageSelection({ ...selection, parameters: input }, servicePackages, configuration).parameters
      : input
    const result = calculatePartyServiceConfiguration(pricedService, effectiveInput)
    return {
      item: { ...item, unitPrice: result.unitPrice, durationMinutes: result.durationMinutes },
      configuration,
      parameters: effectiveInput,
      normalizedParameters: result.parameters,
      error: null,
    }
  } catch (error) {
    return { item, configuration, parameters: effectiveInput, error }
  }
}
