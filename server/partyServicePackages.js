import { normalizePartyServicePackage } from '@helpers/partyServicePackages'
import { isValidObjectId } from '@server/partyApi'
import { getPartyServiceModel, getPartyServicePackageModel } from '@server/partyModels'

export async function listPartyServicePackages(tenantId) {
  const Packages = await getPartyServicePackageModel()
  return Packages.find({ tenantId, status: 'active' })
    .select('title variables entries version status')
    .sort({ title: 1, _id: 1 })
    .lean()
}

export async function preparePartyServicePackage(tenantId, body) {
  const entries = Array.isArray(body.entries) ? body.entries : []
  const ids = [...new Set(entries.slice(0, 20).map((entry) => entry?.serviceId)
    .filter((id) => typeof id === 'string' && isValidObjectId(id)))]
  const Services = await getPartyServiceModel()
  const services = await Services.find({ tenantId, _id: { $in: ids }, status: { $ne: 'archived' } })
    .select('title status configuration repeatable maxQuantity')
    .lean()
  return normalizePartyServicePackage(body, new Map(services.map((service) => [String(service._id), service])))
}
