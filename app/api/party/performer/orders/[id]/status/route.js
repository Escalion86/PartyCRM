import { NextResponse } from 'next/server'
import { getPartyOrderModel } from '@server/partyModels'
import {
  isValidObjectId,
  parseJsonBody,
  partyError,
} from '@server/partyApi'
import getPartyMembershipContext from '@server/getPartyMembershipContext'
import { syncPartyOrderToPerformerCalendars } from '@server/partyPerformerGoogleCalendarSync'
import { recordPartyOrderAudit } from '@server/partyAuditLog'
import { canPartyAccess } from '@helpers/partyRolePermissions'
import { getPartyOrderWriteGuard } from '@helpers/partyOrderWriteGuard'

const ALLOWED_STATUSES = new Set(['confirmed', 'declined', 'done'])

const getId = async (params) => {
  const resolved = await params
  return resolved?.id
}

export async function PATCH(req, { params }) {
  const { sessionUser, memberships } = await getPartyMembershipContext({ excludeLocationOwners: true })

  if (!sessionUser?._id) {
    return partyError(401, 'unauthorized', 'Не авторизован', 'auth')
  }

  const id = await getId(params)
  if (!isValidObjectId(id)) {
    return partyError(400, 'partycrm_invalid_order_id', 'Некорректный id')
  }

  const body = await parseJsonBody(req)
  const confirmationStatus = String(body.confirmationStatus || '').trim()
  const staffId = String(body.staffId || '').trim()
  const expectedStatus = confirmationStatus === 'declined'
    ? 'pending'
    : String(body.expectedConfirmationStatus || '').trim()

  if (!ALLOWED_STATUSES.has(confirmationStatus) ||
      (expectedStatus && expectedStatus !== 'pending' && !ALLOWED_STATUSES.has(expectedStatus))) {
    return partyError(
      400,
      'partycrm_invalid_confirmation_status',
      'Некорректный статус участия',
      'validation'
    )
  }

  if (!isValidObjectId(staffId)) {
    return partyError(400, 'partycrm_invalid_staff_id', 'Некорректный staffId')
  }

  const membership = memberships.find(
    (item) => String(item.staffId) === staffId && item.status === 'active'
  )

  if (!membership) {
    return partyError(
      403,
      'partycrm_performer_staff_access_denied',
      'Нет доступа к этой карточке исполнителя',
      'auth'
    )
  }

  const PartyOrders = await getPartyOrderModel()
  const currentOrder = await PartyOrders.findOne({ _id: id, tenantId: membership.tenantId, 'assignedStaff.staffId': staffId }).lean()
  const accessContext = { ...membership, staff: membership.staff, position: membership.position }
  if (!currentOrder || !canPartyAccess(accessContext, { resource: 'orders', order: currentOrder }) || !canPartyAccess(accessContext, { resource: 'orders.ownAssignment', action: 'edit', order: currentOrder })) return partyError(403, 'partycrm_performer_order_access_denied', 'Нет права менять участие в этом заказе')
  const assignmentFilter = { staffId }
  if (expectedStatus) {
    assignmentFilter.confirmationStatus = expectedStatus === 'pending'
      ? { $in: ['pending', null, ''] }
      : expectedStatus
  }
  const order = await PartyOrders.findOneAndUpdate(
    {
      _id: id,
      tenantId: membership.tenantId,
      ...getPartyOrderWriteGuard(currentOrder),
      status: { $nin: ['canceled', 'closed'] },
      assignedStaff: { $elemMatch: assignmentFilter },
    },
    {
      $set: {
        'assignedStaff.$.confirmationStatus': confirmationStatus,
      },
    },
    { returnDocument: 'after' }
  ).lean()

  if (!order) {
    if (expectedStatus) return partyError(409, 'partycrm_assignment_status_changed', 'Назначение изменилось. Проверьте текущий статус.', 'conflict')
    return partyError(
      404,
      'partycrm_performer_order_not_found',
      'Назначенный заказ не найден'
    )
  }

  const assignment = (order.assignedStaff ?? []).find(
    (item) => String(item.staffId) === staffId
  )

  await recordPartyOrderAudit({
    context: {
      tenantId: membership.tenantId,
      role: membership.role,
      staff: membership.staff,
      sessionUser,
    },
    order,
    action: 'assignment_status_changed',
    summary:
      confirmationStatus === 'confirmed'
        ? 'Подтвердил участие в заказе'
        : confirmationStatus === 'declined'
          ? 'Отказался от участия в заказе'
          : 'Отметил работу выполненной',
    changes: [],
    metadata: { staffId, confirmationStatus },
  })

  await syncPartyOrderToPerformerCalendars({
    tenantId: String(membership.tenantId),
    orderId: String(order._id),
  })

  return NextResponse.json({
    success: true,
    data: {
      orderId: String(order._id),
      staffId,
      confirmationStatus: assignment?.confirmationStatus || confirmationStatus,
    },
  })
}
