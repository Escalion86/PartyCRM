import { NextResponse } from 'next/server'
import { getPartyRequestContext, parseJsonBody, partyError } from '@server/partyApi'
import { getPartyServicePackageModel } from '@server/partyModels'
import { listPartyServicePackages, preparePartyServicePackage } from '@server/partyServicePackages'

export const GET = async (req) => {
  const { context, error } = await getPartyRequestContext({ req, managementOnly: true })
  if (error) return error

  const data = await listPartyServicePackages(context.tenantId)
  return NextResponse.json({ success: true, data })
}

export const POST = async (req) => {
  const { context, error } = await getPartyRequestContext({ req, managementOnly: true })
  if (error) return error

  const body = await parseJsonBody(req)
  let definition
  try {
    definition = await preparePartyServicePackage(context.tenantId, body)
  } catch (error) {
    if (error.status !== 400) throw error
    return partyError(400, error.code || 'partycrm_service_package_invalid', error.message, 'validation')
  }

  const Packages = await getPartyServicePackageModel()
  const data = await Packages.create({ ...definition, tenantId: context.tenantId })
  return NextResponse.json({ success: true, data }, { status: 201 })
}
