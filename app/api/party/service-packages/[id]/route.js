import { NextResponse } from 'next/server'
import { getPartyRequestContext, isValidObjectId, parseJsonBody, partyError } from '@server/partyApi'
import { getPartyServicePackageModel } from '@server/partyModels'
import { preparePartyServicePackage } from '@server/partyServicePackages'

const notFound = () => partyError(404, 'partycrm_service_package_not_found', 'Пакет услуг не найден')
const versionConflict = () => partyError(409, 'partycrm_service_package_version_conflict', 'Пакет изменился. Откройте его заново.', 'conflict')

async function updatePackage(req, params, archive) {
  const { context, error } = await getPartyRequestContext({ req, managementOnly: true })
  if (error) return error

  const { id } = await params
  if (!isValidObjectId(id)) return notFound()

  const body = await parseJsonBody(req)
  if (!Number.isSafeInteger(body.version) || body.version < 1)
    return partyError(400, 'partycrm_service_package_version_required', 'Откройте пакет заново и повторите действие.', 'validation')

  const Packages = await getPartyServicePackageModel()
  const filter = { _id: id, tenantId: context.tenantId }
  const existing = await Packages.findOne(filter).select('status version').lean()
  if (!existing) return notFound()
  if (archive && existing.status === 'archived') return NextResponse.json({ success: true })
  if (existing.status !== 'active' || existing.version !== body.version) return versionConflict()

  let definition
  try {
    definition = archive ? { status: 'archived' } : await preparePartyServicePackage(context.tenantId, body)
  } catch (error) {
    if (error.status !== 400) throw error
    return partyError(400, error.code || 'partycrm_service_package_invalid', error.message, 'validation')
  }

  const data = await Packages.findOneAndUpdate(
    { ...filter, status: 'active', version: body.version },
    { $set: definition, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true }
  ).lean()
  if (!data) return versionConflict()
  return NextResponse.json({ success: true, data })
}

export const PUT = (req, { params }) => updatePackage(req, params, false)
export const DELETE = (req, { params }) => updatePackage(req, params, true)
