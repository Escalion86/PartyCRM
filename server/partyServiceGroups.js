import { getPartyServiceGroupModel } from '@server/partyModels'
import { isValidObjectId } from '@server/partyApi'

export const validatePartyServiceGroup = async (tenantId, groupId) => {
  if (groupId === undefined || groupId === null || groupId === '') return
  if (typeof groupId === 'string' && isValidObjectId(groupId)) {
    const Groups = await getPartyServiceGroupModel()
    if (await Groups.exists({ _id: groupId, tenantId })) return
  }
  throw Object.assign(new Error('Выберите группу из справочника компании'), {
    status: 400,
    code: 'partycrm_invalid_service_group',
  })
}
