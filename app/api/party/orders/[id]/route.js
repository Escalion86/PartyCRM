import { getPartyOrderWriteGuard } from '@helpers/partyOrderWriteGuard'
import { canPartySetOffsiteOrder, PARTY_OFFSITE_DISABLED_MESSAGE } from '@helpers/partyCompanyModules'
import { formatAddressPoolShort, normalizePartyPoolAddress } from '@helpers/addressPool'
import { NextResponse } from 'next/server'
import { withPartyOrderVenueWrite } from '@server/partyVenueBookings'
import { getPartyOrderPermanentDeleteBlocker } from '@server/partyOrderPermanentDelete'
import { getPartySharedLocationOrderIds } from '@server/partyRelatedOrders'
import { syncPartyOrderInventory } from '@server/partyInventory'
import {
  getPartyOrderModel,
  getPartyTransactionModel,
} from '@server/partyModels'
import {
  getPartyRequestContext,
  isValidObjectId,
  parseJsonBody,
  partyError,
} from '@server/partyApi'
import {
  applyPartyAssignmentAccountDefaults,
  normalizeOrderPayload,
  validateOrderReferences,
} from '../route'
import { getPartyClientModel } from '@server/partyModels'
import {
  findPartyOrderConflicts,
  hasPartyOrderConflicts,
  withPartyOrderStaffSchedule,
} from '@server/partyOrderConflicts'
import getPartyCompanyTariffAccessState from '@server/getPartyCompanyTariffAccess'
import { filterPartyOrderPayloadByTariffAccess } from '@helpers/partyTariffAccess'
import { getPartyOrderCloseReadiness } from '@helpers/partyOrderCloseReadiness'
import {
  deletePartyOrderCalendarEventsAfterCrud,
  syncPartyOrderCalendarAfterCrud,
} from '@server/partyOrderCalendarHooks'
import { sendPartyPerformerAssignmentPushes } from '@server/partyPerformerPush'
import { preservePartyAssignmentConfirmationStatuses } from '@helpers/partyOrderAssignments'
import { recordPartyOrderAudit } from '@server/partyAuditLog'
import { canPartyAccess, filterPartyOrderForAccess, guardPartyOrderPatch } from '@helpers/partyRolePermissions'
import { preservePartyOrderContactSettings } from '@server/partyOrderContactRoles'
import { getPartyReportGateBlockers } from '@server/partyReportGates'
import { snapshotPartyBriefForClose } from '@server/partyBriefTemplates'
import { getPartyTaskOrderReadiness } from '@server/partyTaskReadiness'
import { cancelPartyOrderTasks } from '@server/partyTasks'
import { maskPartyOrderBlockers, maskPartyOrderConflicts } from '@helpers/partyOrderAccess'
import { filterPartyInventoryResult } from '@server/partyInventoryApi'
import { withPartyOrderReportSummaries } from '@server/partyOrderReportSummaries'
import { withPartyOrderTaskSummaries } from '@server/partyOrderTaskSummaries'
import { serializePartyTransaction } from '@server/partyTransactionsCore'

const getId = async (params) => {
  const resolved = await params
  return resolved?.id
}

const calendarPreferenceFields = ['calendarImportChecked', 'googleCalendarSyncDisabled']
const calendarIdentityFields = ['calendarImportedAt', 'googleCalendarEventId', 'googleCalendarCalendarId', 'googleCalendarEventUrl', 'googleCalendarImportKey', 'hasGoogleCalendarEvent']

const buildOrderClientSnapshot = async ({ tenantId, payload }) => {
  if (!payload.clientId) return payload

  const PartyClients = await getPartyClientModel()
  const client = await PartyClients.findOne({
    _id: payload.clientId,
    tenantId,
    status: { $ne: 'archived' },
  }).lean()

  if (!client) return payload

  return {
    ...payload,
    client: {
      name: [client.firstName, client.secondName, client.thirdName]
        .filter(Boolean)
        .join(' '),
      phone: client.phone || '',
      email: client.email || '',
    },
  }
}

export async function GET(req, { params }) {
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: true,
  })
  if (error) return error

  const id = await getId(params)
  if (!isValidObjectId(id)) {
    return partyError(400, 'partycrm_invalid_order_id', 'Некорректный id')
  }

  const PartyOrders = await getPartyOrderModel()
  const order = await PartyOrders.findOne({
    _id: id,
    tenantId: context.tenantId,
  }).lean()

  if (!order || !canPartyAccess(context, { resource: 'orders', order })) {
    return partyError(404, 'partycrm_order_not_found', 'Заказ не найден')
  }

  const orderWithAssignmentDefaults = await applyPartyAssignmentAccountDefaults({
    tenantId: context.tenantId,
    payload: order,
  })
  const Transactions = await getPartyTransactionModel()
  const transactions = await Transactions.find({ tenantId: context.tenantId, orderId: id }).sort({ date: -1, createdAt: -1 }).lean()
  const withReports = await withPartyOrderReportSummaries({ context, orders: [{ ...orderWithAssignmentDefaults, transactions: transactions.length ? transactions.map(serializePartyTransaction) : order.transactions }] })
  const [hydrated] = await withPartyOrderTaskSummaries({ context, orders: withReports })
  return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, hydrated) })
}

export async function PATCH(req, { params }) {
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: true,
  })
  if (error) return error

  const id = await getId(params)
  if (!isValidObjectId(id)) {
    return partyError(400, 'partycrm_invalid_order_id', 'Некорректный id')
  }

  const requestBody = await parseJsonBody(req)
  if (['fulfillment', 'initialPayment', 'createRequestKey', 'createRequestActorId', 'createRequestFingerprint', 'clientBriefLink', 'clientBriefSubmittedAt', 'proposalPublication'].some((field) => Object.hasOwn(requestBody, field))) return partyError(400, 'partycrm_order_server_fields', 'Используйте отдельное действие для защищённых полей заказа', 'validation')
  const PartyOrders = await getPartyOrderModel()
  const currentOrder = await PartyOrders.findOne({
    _id: id,
    tenantId: context.tenantId,
  }).lean()

  if (!currentOrder || !canPartyAccess(context, { resource: 'orders', order: currentOrder })) {
    return partyError(404, 'partycrm_order_not_found', 'Заказ не найден')
  }

  const requestFields = Object.keys(requestBody)
  if (requestFields.length && requestFields.every((field) => calendarPreferenceFields.includes(field))) {
    if (requestFields.some((field) => typeof requestBody[field] !== 'boolean')) {
      return partyError(400, 'partycrm_invalid_order_calendar_preferences', 'Передайте логические значения настроек Google Calendar', 'validation')
    }
    const fieldGuard = guardPartyOrderPatch(context, requestBody, currentOrder)
    if (!fieldGuard.ok) return partyError(403, 'partycrm_forbidden_order_fields', 'Нет права изменять настройки Google Календаря этого заказа', 'permission', { fields: fieldGuard.forbiddenFields })
    if ((Object.hasOwn(requestBody, 'calendarImportChecked') && !currentOrder.calendarImportedAt) ||
        (Object.hasOwn(requestBody, 'googleCalendarSyncDisabled') && !currentOrder.googleCalendarEventId)) {
      return partyError(409, 'partycrm_order_calendar_link_required', 'У заказа нет подходящего связанного события Google', 'validation')
    }

    const order = await PartyOrders.findOneAndUpdate(
      { _id: id, tenantId: context.tenantId, ...getPartyOrderWriteGuard(currentOrder) },
      { $set: requestBody },
      { returnDocument: 'after' }
    ).lean()
    if (!order) return partyError(409, 'partycrm_order_revision_conflict', 'Заказ изменился. Обновите его перед сохранением.', 'conflict')
    return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, order) })
  }

  // Older editors submit the whole order, including mirrored calendar metadata.
  const body = Object.fromEntries(Object.entries(requestBody).filter(([field]) =>
    !calendarPreferenceFields.includes(field) && !calendarIdentityFields.includes(field)
  ))
  if (currentOrder.clientBriefSubmittedAt && Object.hasOwn(body, 'eventBrief')) {
    const expected = Date.parse(body.expectedUpdatedAt || body.updatedAt)
    if (!Number.isFinite(expected) || expected < currentOrder.clientBriefSubmittedAt.getTime())
      return partyError(409, 'partycrm_client_brief_changed', 'Клиент заполнил бриф. Откройте заказ заново, чтобы увидеть ответы.', 'conflict')
  }
  const isMultiPlace = body.bookingVersion === 2 || currentOrder.bookingVersion === 2
  if (body.bookingVersion !== 2 && Object.hasOwn(body, 'places'))
    return partyError(400, 'partycrm_multi_place_editor_required', 'Откройте мастер многоместного заказа', 'validation')
  if (isMultiPlace && Array.isArray(body.assignedStaff) &&
      new Set(body.assignedStaff.map((entry) => String(entry?.staffId || '').toLowerCase())).size !== body.assignedStaff.length)
    return partyError(400, 'partycrm_invalid_assignment_place', 'Исполнителя можно назначить на заказ только один раз', 'validation')

  if ((isMultiPlace || (body.bookingVersion !== 1 && currentOrder.bookingVersion !== 1)) &&
      ['serviceSelections', 'servicePackages'].some((field) => Object.hasOwn(body, field)))
    return partyError(
      400,
      'partycrm_service_configuration_requires_booking',
      'Для настройки параметров услуги откройте последовательную форму заказа',
      'validation'
    )
  if (Object.hasOwn(body, 'workflowStageId') && body.workflowStageId !== (currentOrder.workflowStageId || '')) return partyError(400, 'partycrm_use_stage_transition', 'Для смены этапа используйте действие передачи заказа')
  if (['pricingSnapshot', 'orderTypeSnapshot'].some((field) => Object.hasOwn(body, field) && JSON.stringify(body[field]) !== JSON.stringify(currentOrder[field]))) return partyError(400, 'partycrm_order_server_fields', 'Расчёт и название типа формируются сервером')
  const changedPatch = Object.fromEntries(Object.entries(body).filter(([key, value]) => !['_id', 'tenantId', 'commercialRevision', 'expectedUpdatedAt', 'expectedRevision', 'transactions', 'completeBooking', 'bookingVersion'].includes(key) && JSON.stringify(value) !== JSON.stringify(currentOrder[key])))
  const fieldGuard = guardPartyOrderPatch(context, changedPatch, currentOrder)
  if (!fieldGuard.ok) return partyError(403, 'partycrm_forbidden_order_fields', 'Нет права изменять некоторые поля заказа', 'permission', { fields: fieldGuard.forbiddenFields })

  const isStatusOnlyPatch =
    typeof body.status === 'string' &&
    Object.keys(body).every((key) => key === 'status' || key === 'expectedUpdatedAt')
  if (isStatusOnlyPatch && Object.hasOwn(body, 'expectedUpdatedAt') &&
    Date.parse(body.expectedUpdatedAt) !== +new Date(currentOrder.updatedAt)) {
    return partyError(409, 'partycrm_order_changed', 'Заказ изменился. Откройте его заново перед сменой статуса.', 'conflict')
  }
  const nextStatus = ['draft', 'active', 'canceled', 'closed'].includes(
    body.status
  )
    ? body.status
    : currentOrder.status

  if (currentOrder.status === 'closed') {
    return partyError(
      409,
      'partycrm_order_closed_readonly',
      'Закрытый заказ нельзя редактировать',
      'validation'
    )
  }

  if (nextStatus === 'closed' && currentOrder.status !== 'closed') {
    const PartyTransactions = await getPartyTransactionModel()
    const transactions = await PartyTransactions.find({
      tenantId: context.tenantId,
      orderId: id,
    }).lean()
    const taskReadiness = await getPartyTaskOrderReadiness({ tenantId: context.tenantId, order: currentOrder })
    const reportBlockers = await getPartyReportGateBlockers({ tenantId: context.tenantId, order: currentOrder, action: 'close' })
    const readiness = getPartyOrderCloseReadiness({
      order: taskReadiness.order,
      transactions:
        transactions.length > 0 ? transactions : currentOrder.transactions,
    })
    if (!readiness.ok || taskReadiness.blockers.length || reportBlockers.length) {
      return partyError(
        409,
        'partycrm_order_close_blocked',
        'Заказ нельзя закрыть: есть незавершенные финансовые или рабочие пункты',
        'validation',
        { blockers: maskPartyOrderBlockers(context, currentOrder, [...readiness.blockers, ...taskReadiness.blockers, ...reportBlockers.map(() => ({ code: 'report_not_accepted', message: 'Не принят обязательный отчёт' }))]) }
      )
    }
  }

  if (isStatusOnlyPatch) {
    if (currentOrder.bookingVersion === 2 && nextStatus === 'active' &&
        (!currentOrder.clientId || !currentOrder.orderTypeId || !currentOrder.places?.length ||
          currentOrder.places.some((place) => !place.rental || !place.eventDate || !place.dateEnd)))
      return partyError(400, 'partycrm_booking_invalid', 'Для подтверждения выберите тип, клиента и время всех площадок', 'validation')
    let order
    try {
      const nextOrder = { ...currentOrder, status: nextStatus }
      order = await withPartyOrderVenueWrite({ tenantId: context.tenantId, previousOrder: currentOrder, nextOrder, work: async ({ session, legacy }) => {
        const work = async (currentSession) => {
          if (['draft', 'active'].includes(nextStatus)) {
            const conflicts = await findPartyOrderConflicts({ PartyOrders, tenantId: context.tenantId, payload: nextOrder, excludeOrderId: id, sharedLocationOrderIds: await getPartySharedLocationOrderIds({ tenantId: context.tenantId, orderId: id }), session: currentSession, checkLocation: legacy })
            if (hasPartyOrderConflicts(conflicts)) throw Object.assign(new Error('Найдены пересечения по точке или исполнителю'), { status: 409, code: 'partycrm_order_conflict', conflicts })
          }
          return PartyOrders.findOneAndUpdate(
            { _id: id, tenantId: context.tenantId, ...getPartyOrderWriteGuard(currentOrder), clientBriefSubmittedAt: currentOrder.clientBriefSubmittedAt || null },
            { $set: { status: nextStatus, ...(nextStatus === 'closed' ? { eventBrief: await snapshotPartyBriefForClose({ tenantId: context.tenantId, order: currentOrder }) } : {}) }, $inc: { commercialRevision: 1 } },
            { returnDocument: 'after', ...(currentSession ? { session: currentSession } : {}) }
          ).lean()
        }
        return nextOrder.eventDate && nextOrder.dateEnd && nextOrder.assignedStaff?.length
          ? withPartyOrderStaffSchedule({ tenantId: context.tenantId, payload: nextOrder, session, work })
          : work(session)
      } })
    } catch (cause) {
      return partyError(cause.status || 500, cause.code || 'partycrm_order_save_failed', cause.status ? cause.message : 'Не удалось сохранить заказ', 'validation', cause.conflicts ? { conflicts: maskPartyOrderConflicts(context, cause.conflicts) } : {})
    }

    if (!order) return partyError(409, 'partycrm_order_revision_conflict', 'Заказ изменился. Обновите его перед изменением статуса.', 'conflict')

    const inventory = await syncPartyOrderInventory({
      tenantId: context.tenantId,
      order,
      staffId: context.staff?._id,
    })

    await recordPartyOrderAudit({
      context,
      order,
      previousOrder: currentOrder,
      action: 'order_status_changed',
      summary: 'Изменил статус заказа',
    })

    await syncPartyOrderCalendarAfterCrud({
      tenantId: context.tenantId,
      orderId: id,
      previousOrder: currentOrder,
    })

    if (nextStatus === 'canceled') await cancelPartyOrderTasks({ tenantId: context.tenantId, orderId: id, staffId: context.staff?._id })
    return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, order), ...(canPartyAccess(context, { resource: 'inventory', order }) ? { inventory: await filterPartyInventoryResult(context, inventory, 'inventory.reservations') } : {}) })
  }

  const bodyWithPreservedAssignmentStatuses = Array.isArray(body?.assignedStaff)
    ? {
        ...body,
        assignedStaff: preservePartyAssignmentConfirmationStatuses({
          assignedStaff: body.assignedStaff.map(item => ({
            ...(currentOrder.assignedStaff || []).find(previous => String(previous.staffId) === String(item.staffId)),
            ...item,
            payoutStatus: (currentOrder.assignedStaff || []).find(previous => String(previous.staffId) === String(item.staffId))?.payoutStatus || 'planned',
          })),
          previousAssignedStaff: currentOrder.assignedStaff,
        }),
      }
    : body
  const bodyWithBackwardCompatibleBrief = {
    // Contact-role updates must not reset unrelated order or financial fields.
    ...currentOrder,
    ...bodyWithPreservedAssignmentStatuses,
    contactRoles: preservePartyOrderContactSettings({ input: body.contactRoles, previous: currentOrder.contactRoles,
      clientId: Object.hasOwn(body, 'clientId') ? body.clientId : currentOrder.clientId,
      otherContacts: Object.hasOwn(body, 'otherContacts') ? body.otherContacts : currentOrder.otherContacts }),
    eventBrief: { ...currentOrder.eventBrief, ...(body.eventBrief || {}),
      customAnswers: { ...(currentOrder.eventBrief?.customAnswers || {}), ...(body.eventBrief?.customAnswers || {}) },
      templateSnapshot: currentOrder.eventBrief?.templateSnapshot || null },
    orderItems: Object.prototype.hasOwnProperty.call(body || {}, 'orderItems')
      ? body?.orderItems
      : currentOrder.orderItems,
    // These fields are server-owned and can only change through apply-to-order.
    agreedProposal: currentOrder.agreedProposal,
    commercialRevision: currentOrder.commercialRevision,
    // Monetary operations use the transaction API; a form cannot inject payouts.
    transactions: currentOrder.transactions || [],
  }
  // An explicit end-time edit must not be ignored in favour of the old duration.
  if (Object.hasOwn(body, 'dateEnd') && !Object.hasOwn(body, 'durationMinutes')) {
    bodyWithBackwardCompatibleBrief.durationMinutes = undefined
  }
  if (body.bookingVersion === 1 && Object.hasOwn(changedPatch, 'clientAddress') && !Object.hasOwn(body, 'customAddress')) {
    const addressLine = (address) => formatAddressPoolShort({ ...normalizePartyPoolAddress(address), comment: '' })
    if (addressLine(body.clientAddress) !== addressLine(currentOrder.clientAddress)) {
      bodyWithBackwardCompatibleBrief.customAddress = ''
    }
  }
  let payload = normalizeOrderPayload(bodyWithBackwardCompatibleBrief)
  if (!canPartySetOffsiteOrder(context.company, payload, currentOrder))
    return partyError(409, 'partycrm_offsite_disabled', PARTY_OFFSITE_DISABLED_MESSAGE, 'validation')
  try {
    if (isMultiPlace || body.bookingVersion === 1 || currentOrder.bookingVersion === 1) {
      const { preparePartyOrderBooking } = await import('@server/partyOrderBooking')
      payload = await preparePartyOrderBooking({ context, body, payload, previous: currentOrder })
    }
  } catch (cause) { return partyError(cause.status || 500, cause.code || 'partycrm_booking_failed', cause.status ? cause.message : 'Не удалось подготовить заказ', 'validation') }
  // Assignment forms cannot overwrite server-owned reports/calendar linkage.
  if (Array.isArray(payload.assignedStaff)) {
    const previousById = new Map((currentOrder.assignedStaff || []).map(item => [String(item.staffId), item]))
    payload.assignedStaff = payload.assignedStaff.map(item => {
      const previous = previousById.get(String(item.staffId))
      if (!previous) return item
      const preserved = {}
      for (const key of ['report', 'performerGoogleCalendarEventId', 'performerGoogleCalendarCalendarId', 'performerCalendarSyncedAt', 'performerCalendarSyncError']) {
        if (Object.prototype.hasOwnProperty.call(previous, key)) preserved[key] = previous[key]
      }
      return { ...item, ...preserved }
    })
  }
  // A stale editor must never resurrect the embedded ledger after migration.
  if (currentOrder.legacyLedgerMigrationId) payload.transactions = []
  const touchesCommercialFields = [
    'places', 'serviceSelections', 'servicePackages', 'orderTypeId', 'rental', 'discount',
    'servicesIds',
    'serviceTitle',
    'contractAmount',
    'clientPayment',
    'orderItems',
  ].some((field) => Object.prototype.hasOwnProperty.call(body || {}, field))
  const currentCommercialRevision = Number(currentOrder.commercialRevision || 0)
  if (
    currentCommercialRevision > 0 &&
    (touchesCommercialFields || Object.prototype.hasOwnProperty.call(body || {}, 'assignedStaff')) &&
    Number(body?.commercialRevision) !== currentCommercialRevision
  ) {
    return partyError(
      409,
      'partycrm_order_revision_conflict',
      'Коммерческие условия заказа уже изменились. Обновите заказ.',
      'conflict'
    )
  }
  const ids = (value) =>
    (Array.isArray(value) ? value : []).map(String).sort().join(',')
  const servicesOrAmountChanged =
    ids(payload.servicesIds) !== ids(currentOrder.servicesIds) ||
    Number(payload.contractAmount || 0) !== Number(currentOrder.contractAmount || 0)
  const orderItemsChanged =
    JSON.stringify(payload.orderItems || []) !==
    JSON.stringify(currentOrder.orderItems || [])
  const placesChanged = Object.hasOwn(body, 'places') &&
    JSON.stringify(payload.places || []) !== JSON.stringify(currentOrder.places || [])
  const servicePackagesChanged = JSON.stringify(payload.servicePackages || []) !==
    JSON.stringify(currentOrder.servicePackages || [])
  const commercialChanged =
    touchesCommercialFields && (servicesOrAmountChanged || orderItemsChanged || placesChanged || servicePackagesChanged)
  if (commercialChanged) {
    if (servicesOrAmountChanged && !orderItemsChanged && ![1, 2].includes(payload.bookingVersion)) payload.orderItems = []
    payload.agreedProposal = {}
    payload.commercialRevision = currentCommercialRevision + 1
  }
  if (Object.prototype.hasOwnProperty.call(body || {}, 'assignedStaff') &&
      JSON.stringify(payload.assignedStaff || []) !== JSON.stringify(currentOrder.assignedStaff || [])) {
    payload.commercialRevision = currentCommercialRevision + 1
  }

  // Валидация клиента и услуги — только если эти поля явно переданы в теле запроса
  // (при частичном обновлении, например только статуса, пропускаем проверку)
  const hasClientOrServiceFields =
    'clientId' in body ||
    'client' in body ||
    'servicesIds' in body ||
    'serviceTitle' in body

  if (
    hasClientOrServiceFields &&
    !([1, 2].includes(payload.bookingVersion) && payload.status === 'draft') &&
    !payload.clientId &&
    !payload.client.name &&
    payload.servicesIds.length === 0 &&
    payload.orderItems.length === 0 &&
    !payload.serviceTitle
  ) {
    return partyError(
      400,
      'partycrm_order_client_or_service_required',
      'Укажите клиента или услугу заказа',
      'validation'
    )
  }

  const referenceError = await validateOrderReferences({
    tenantId: context.tenantId,
    payload,
    orderId: id,
    previous: currentOrder,
  })
  if (referenceError) return referenceError
  if (nextStatus === 'closed') {
    const PartyTransactions = await getPartyTransactionModel()
    const transactions = await PartyTransactions.find({ tenantId: context.tenantId, orderId: id }).lean()
    const closingOrder = { ...currentOrder, ...payload }
    const taskReadiness = await getPartyTaskOrderReadiness({ tenantId: context.tenantId, order: closingOrder })
    const reportBlockers = await getPartyReportGateBlockers({ tenantId: context.tenantId, order: closingOrder, action: 'close' })
    const readiness = getPartyOrderCloseReadiness({
      order: taskReadiness.order,
      transactions: transactions.length ? transactions : payload.transactions,
    })
    if (!readiness.ok || taskReadiness.blockers.length || reportBlockers.length) return partyError(409, 'partycrm_order_close_blocked', 'Заказ нельзя закрыть: есть незавершенные финансовые или рабочие пункты', 'validation', { blockers: maskPartyOrderBlockers(context, closingOrder, [...readiness.blockers, ...taskReadiness.blockers, ...reportBlockers.map(() => ({ code: 'report_not_accepted', message: 'Не принят обязательный отчёт' }))]) })
    payload.eventBrief = await snapshotPartyBriefForClose({ tenantId: context.tenantId, order: closingOrder })
  }
  if (payload.status !== currentOrder.status) {
    payload.commercialRevision = currentCommercialRevision + 1
  }
  const payloadWithAssignmentDefaults = await applyPartyAssignmentAccountDefaults({
    tenantId: context.tenantId,
    payload,
  })
  const payloadWithClient = await buildOrderClientSnapshot({
    tenantId: context.tenantId,
    payload: payloadWithAssignmentDefaults,
  })
  const { access } = await getPartyCompanyTariffAccessState(context.company)
  const limitedPayload = filterPartyOrderPayloadByTariffAccess(
    payloadWithClient,
    access
  )

  const revisionFilter = { ...getPartyOrderWriteGuard(currentOrder), clientBriefSubmittedAt: currentOrder.clientBriefSubmittedAt || null }
  let order
  try {
    order = await withPartyOrderVenueWrite({ tenantId: context.tenantId, previousOrder: currentOrder, nextOrder: limitedPayload, work: async ({ session, legacy }) => {
      const work = async (currentSession) => {
        const conflicts = await findPartyOrderConflicts({ PartyOrders, tenantId: context.tenantId, payload: limitedPayload, excludeOrderId: id, sharedLocationOrderIds: await getPartySharedLocationOrderIds({ tenantId: context.tenantId, orderId: id }), session: currentSession, checkLocation: legacy })
        if (hasPartyOrderConflicts(conflicts)) throw Object.assign(new Error('Найдены пересечения по точке или исполнителю'), { status: 409, code: 'partycrm_order_conflict', conflicts })
        return PartyOrders.findOneAndUpdate({ _id: id, tenantId: context.tenantId, ...revisionFilter }, { $set: limitedPayload }, { returnDocument: 'after', ...(currentSession ? { session: currentSession } : {}) }).lean()
      }
      return limitedPayload.eventDate && limitedPayload.dateEnd && limitedPayload.assignedStaff?.length
        ? withPartyOrderStaffSchedule({ tenantId: context.tenantId, payload: limitedPayload, session, work })
        : work(session)
    } })
  } catch (cause) {
    return partyError(cause.status || 500, cause.code || 'partycrm_order_save_failed', cause.status ? cause.message : 'Не удалось сохранить заказ', 'validation', cause.conflicts ? { conflicts: maskPartyOrderConflicts(context, cause.conflicts) } : {})
  }

  if (!order) {
    return partyError(
      409,
      'partycrm_order_revision_conflict',
      'Заказ уже изменился. Обновите его перед сохранением.',
      'conflict'
    )
  }

  await recordPartyOrderAudit({
    context,
    order,
    previousOrder: currentOrder,
    action: 'order_updated',
    summary: 'Изменил заказ',
  })

  await syncPartyOrderCalendarAfterCrud({
    tenantId: context.tenantId,
    orderId: id,
    previousOrder: currentOrder,
  })

  await sendPartyPerformerAssignmentPushes({
    tenantId: context.tenantId,
    company: context.company,
    previousOrder: currentOrder,
    nextOrder: order,
    source: 'party-order-updated',
  })

  const inventory = await syncPartyOrderInventory({ tenantId: context.tenantId, order, staffId: context.staff?._id })
  if (nextStatus === 'canceled') await cancelPartyOrderTasks({ tenantId: context.tenantId, orderId: id, staffId: context.staff?._id })
  return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, order), ...(canPartyAccess(context, { resource: 'inventory', order }) ? { inventory: await filterPartyInventoryResult(context, inventory, 'inventory.reservations') } : {}) })
}

export async function DELETE(req, { params }) {
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: true,
  })
  if (error) return error

  const id = await getId(params)
  if (!isValidObjectId(id)) {
    return partyError(400, 'partycrm_invalid_order_id', 'Некорректный id')
  }

  const { searchParams } = new URL(req.url)
  const permanent = searchParams.get('permanent') === 'true'

  const PartyOrders = await getPartyOrderModel()
  const currentOrder = await PartyOrders.findOne({
    _id: id,
    tenantId: context.tenantId,
  }).lean()

  if (!currentOrder || !canPartyAccess(context, { resource: 'orders', action: 'read', order: currentOrder })) {
    return partyError(404, 'partycrm_order_not_found', 'Заказ не найден')
  }
  if (!canPartyAccess(context, { resource: 'orders', action: 'delete', order: currentOrder })) return partyError(403, 'partycrm_forbidden', 'Нет права отменять или удалять заказ')

  if (currentOrder.status === 'closed') {
    return partyError(
      409,
      'partycrm_order_closed_readonly',
      'Закрытый заказ нельзя удалить',
      'validation'
    )
  }

  if (permanent) {
    const immutableHistory = await getPartyOrderPermanentDeleteBlocker({ tenantId: context.tenantId, order: currentOrder })
    if (immutableHistory) return partyError(409, immutableHistory.code, immutableHistory.message, 'validation')
    const PartyTransactions = await getPartyTransactionModel()
    const groupPaymentPart = await PartyTransactions.findOne({
      tenantId: context.tenantId,
      orderId: id,
      groupPaymentId: { $ne: null },
    }).select('_id').lean()
    if (groupPaymentPart) {
      return partyError(
        409,
        'partycrm_order_group_payment_readonly',
        'Заказ с частью общего платежа нельзя удалить безвозвратно. Можно отменить заказ.',
        'validation'
      )
    }
    const financialHistory = await getPartyOrderPermanentDeleteBlocker({ tenantId: context.tenantId, order: currentOrder, Transactions: PartyTransactions })
    if (financialHistory) return partyError(409, financialHistory.code, financialHistory.message, 'validation')
    // Полное удаление заказа из БД
    let order
    try {
      order = await withPartyOrderVenueWrite({ tenantId: context.tenantId, previousOrder: currentOrder, nextOrder: null, work: ({ session }) => PartyOrders.findOneAndDelete({ _id: id, tenantId: context.tenantId, ...getPartyOrderWriteGuard(currentOrder) }, session ? { session } : {}).lean() })
    } catch (cause) {
      return partyError(cause.status || 500, cause.code || 'partycrm_order_delete_failed', cause.status ? cause.message : 'Не удалось удалить заказ')
    }

    if (!order) {
      return partyError(409, 'partycrm_order_changed', 'Заказ изменился. Обновите страницу и повторите действие.', 'validation')
    }

    await recordPartyOrderAudit({
      context,
      previousOrder: order,
      orderId: id,
      action: 'order_deleted',
      summary: 'Удалил заказ без возможности восстановления',
      changes: [],
    })

    await deletePartyOrderCalendarEventsAfterCrud({
      tenantId: context.tenantId,
      orderSnapshot: order,
    })

    const inventory = await syncPartyOrderInventory({ tenantId: context.tenantId, order, deleted: true })
    await cancelPartyOrderTasks({ tenantId: context.tenantId, orderId: id, staffId: context.staff?._id })
    return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, order), ...(canPartyAccess(context, { resource: 'inventory', order }) ? { inventory: await filterPartyInventoryResult(context, inventory, 'inventory.reservations') } : {}) })
  }

  // По умолчанию — отмена заказа (мягкое удаление)
  let order
  try {
    order = await withPartyOrderVenueWrite({ tenantId: context.tenantId, previousOrder: currentOrder, nextOrder: { ...currentOrder, status: 'canceled' }, work: ({ session }) => PartyOrders.findOneAndUpdate({ _id: id, tenantId: context.tenantId, ...getPartyOrderWriteGuard(currentOrder) }, { $set: { status: 'canceled' } }, { returnDocument: 'after', ...(session ? { session } : {}) }).lean() })
  } catch (cause) {
    return partyError(cause.status || 500, cause.code || 'partycrm_order_save_failed', cause.status ? cause.message : 'Не удалось отменить заказ')
  }

  if (!order) {
    return partyError(404, 'partycrm_order_not_found', 'Заказ не найден')
  }

  await recordPartyOrderAudit({
    context,
    order,
    previousOrder: currentOrder,
    action: 'order_canceled',
    summary: 'Отменил заказ',
  })

  await syncPartyOrderCalendarAfterCrud({
    tenantId: context.tenantId,
    orderId: id,
    previousOrder: currentOrder,
  })

  await sendPartyPerformerAssignmentPushes({
    tenantId: context.tenantId,
    company: context.company,
    previousOrder: currentOrder,
    nextOrder: order,
    source: 'party-order-canceled',
  })

  const inventory = await syncPartyOrderInventory({ tenantId: context.tenantId, order, staffId: context.staff?._id })
  await cancelPartyOrderTasks({ tenantId: context.tenantId, orderId: id, staffId: context.staff?._id })
  return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, order), ...(canPartyAccess(context, { resource: 'inventory', order }) ? { inventory: await filterPartyInventoryResult(context, inventory, 'inventory.reservations') } : {}) })
}
