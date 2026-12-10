import { parsePartyOrderContactRoles, PARTY_ORDER_CONTACT_ROLE_KEYS, normalizePartyOrderOtherContacts, validatePartyOrderContactSettingsOrder } from '@server/partyOrderContactRoles'
import { canPartyAccess, buildPartyOrderAccessFilter, filterPartyOrderForAccess, guardPartyOrderPatch } from '@helpers/partyRolePermissions'
import { getPartyWorkflow } from '@helpers/partyWorkflow'
import { canPartySetOffsiteOrder, PARTY_OFFSITE_DISABLED_MESSAGE } from '@helpers/partyCompanyModules'
import { maskPartyOrderConflicts } from '@helpers/partyOrderAccess'
import { filterPartyInventoryResult } from '@server/partyInventoryApi'
import { NextResponse } from 'next/server'
import { withPartyOrderVenueWrite } from '@server/partyVenueBookings'
import { withPartyOrderReportSummaries } from '@server/partyOrderReportSummaries'
import { withPartyOrderTaskSummaries } from '@server/partyOrderTaskSummaries'
import { hasPartyOrderCalendarQuery, parsePartyOrderCalendarQuery, buildPartyOrderCalendarInterval } from '@helpers/partyOrderCalendarQuery'
import { parsePartyOrderListQuery } from '@helpers/partyOrderListQuery'
import { partyOrderSortFields } from '@helpers/partyOrderSorting'
import { loadPartyOrderListPage } from '@server/partyOrderListPage'
import { syncPartyOrderInventory } from '@server/partyInventory'
import {
  getPartyClientModel,
  getPartyLocationModel,
  getPartyOrderModel,
  getPartyProposalModel,
  getPartyServiceModel,
  getPartyStaffModel,
  getPartyTransactionModel,
} from '@server/partyModels'
import {
  getPartyRequestContext,
  isValidObjectId,
  parseJsonBody,
  partyError,
} from '@server/partyApi'
import {
  findPartyOrderConflicts,
  hasPartyOrderConflicts,
  withPartyOrderStaffSchedule,
} from '@server/partyOrderConflicts'
import getPartyCompanyTariffAccessState from '@server/getPartyCompanyTariffAccess'
import { syncPartyOrderCalendarAfterCrud } from '@server/partyOrderCalendarHooks'
import {
  canCreatePartyOrderByTariff,
  filterPartyOrderPayloadByTariffAccess,
} from '@helpers/partyTariffAccess'
import { sendPartyPerformerAssignmentPushes } from '@server/partyPerformerPush'
import {
  normalizePartyAdditionalEvents,
  normalizePartyOrderResponsibleStaffId,
  normalizePartyOrderTiming,
} from '@server/partyOrderPayload'
import { applyPartyAssignmentConfirmationDefaults } from '@helpers/partyOrderAssignments'
import { recordPartyOrderAudit } from '@server/partyAuditLog'
import { buildPartyOpenPreparationFilter } from '@helpers/partyOrderPreparation'
import {
  normalizePartyOrderAgreedProposal,
  normalizePartyOrderCommercialRevision,
  normalizePartyOrderEventBrief,
  normalizePartyOrderItems,
} from '@server/partyOrderBrief'

const parseDate = (value) => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const parseMoney = (value) => {
  if (value === null || value === undefined || value === '') return 0
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) / 100 : 0
}

const normalizePaymentStatus = (value) =>
  ['none', 'wait_prepayment', 'prepaid', 'paid'].includes(value)
    ? value
    : 'none'

const parseOptionalDate = (value) => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export const getMonthRange = (value) => {
  const date = value instanceof Date && !Number.isNaN(value.getTime())
    ? value
    : new Date()
  return {
    monthStart: new Date(date.getFullYear(), date.getMonth(), 1),
    nextMonthStart: new Date(date.getFullYear(), date.getMonth() + 1, 1),
  }
}

const normalizePhone = (phone) => {
  if (!phone) return ''
  return String(phone).replace(/[^\d]/g, '')
}

const normalizeAddress = (value) => ({
  town: typeof value?.town === 'string' ? value.town.trim() : '',
  street: typeof value?.street === 'string' ? value.street.trim() : '',
  house: typeof value?.house === 'string' ? value.house.trim() : '',
  room: typeof value?.room === 'string' ? value.room.trim() : '',
  comment: typeof value?.comment === 'string' ? value.comment.trim() : '',
})

const formatAddressLine = (address) =>
  [
    address.town,
    address.street,
    address.house ? `д. ${address.house}` : '',
    address.room,
  ]
    .filter(Boolean)
    .join(', ') + (address.comment ? ` (${address.comment})` : '')

const normalizeAssignedStaff = (items) => {
  if (!Array.isArray(items)) return []
  const seen = new Set()
  return items
    .map((item) => {
      const staffId = String(item?.staffId || '').trim()
      if (!isValidObjectId(staffId) || seen.has(staffId)) return null
      seen.add(staffId)
      return {
        staffId,
        ...(Object.hasOwn(item, 'placeId') ? { placeId: String(item.placeId || '') } : {}),
        role: ['performer', 'admin', 'assistant'].includes(item.role)
          ? item.role
          : 'performer',
        payoutAmount: parseMoney(item.payoutAmount),
        payoutStatus: ['planned', 'ready', 'paid', 'canceled'].includes(
          item.payoutStatus
        )
          ? item.payoutStatus
          : 'planned',
        confirmationStatus: [
          'pending',
          'confirmed',
          'declined',
          'done',
        ].includes(item.confirmationStatus)
          ? item.confirmationStatus
          : 'pending',
      }
    })
    .filter(Boolean)
}

const normalizeServicesIds = (items) => {
  if (!Array.isArray(items)) return []
  const seen = new Set()
  return items
    .map((item) => String(item || '').trim())
    .filter((id) => {
      if (!isValidObjectId(id) || seen.has(id)) return false
      seen.add(id)
      return true
    })
}

const PARTY_TRANSACTION_CATEGORIES = new Set([
  'deposit',
  'final_payment',
  'client_payment',
  'payout',
  'refund',
  'taxes',
  'materials',
  'travel',
  'other',
])

const normalizeTransactions = (items) => {
  if (!Array.isArray(items)) return []
  return items
    .map((item) => ({
      amount: parseMoney(item?.amount),
      type: item?.type === 'expense' ? 'expense' : 'income',
      category: PARTY_TRANSACTION_CATEGORIES.has(String(item?.category || ''))
        ? item.category
        : item?.type === 'expense'
          ? 'other'
          : 'deposit',
      staffId:
        item?.type === 'expense' &&
        item?.category === 'payout' &&
        isValidObjectId(item?.staffId)
          ? String(item.staffId)
          : null,
      date: parseOptionalDate(item?.date),
      comment:
        typeof item?.comment === 'string'
          ? item.comment.trim().slice(0, 1000)
          : '',
      paymentMethod: ['transfer', 'account', 'cash', 'barter'].includes(
        item?.paymentMethod
      )
        ? item.paymentMethod
        : 'transfer',
    }))
    .filter((item) => item.amount > 0)
}

const normalizeOtherContacts = (items) => {
  return normalizePartyOrderOtherContacts(items)
}

export const normalizeOrderPayload = (
  body,
  { fallbackResponsibleStaffId = null } = {}
) => {
  const placeType =
    body.placeType === 'client_address' ? 'client_address' : 'company_location'
  const locationId =
    placeType === 'company_location' && isValidObjectId(body.locationId)
      ? String(body.locationId)
      : null
  const clientId = isValidObjectId(body.clientId) ? String(body.clientId) : null

  const clientAddress = normalizeAddress(body.clientAddress)
  const customAddressFallback = formatAddressLine(clientAddress)
  const timing = normalizePartyOrderTiming({
    eventDate: body.eventDate,
    dateEnd: body.dateEnd,
    durationMinutes: body.durationMinutes,
  })

  return {
    title: typeof body.title === 'string' ? body.title.trim() : '',
    status: ['draft', 'active', 'canceled', 'closed'].includes(body.status)
      ? body.status
      : 'draft',
    workflowStageId: typeof body.workflowStageId === 'string' ? body.workflowStageId : '',
    clientId,
    contactRoles: body.contactRoles,
    client: {
      name:
        typeof body.client?.name === 'string' ? body.client.name.trim() : '',
      phone: normalizePhone(body.client?.phone),
      email:
        typeof body.client?.email === 'string'
          ? body.client.email.trim().toLowerCase()
          : '',
    },
    eventDate: timing.eventDate,
    dateEnd: timing.dateEnd,
    durationMinutes: timing.durationMinutes,
    placeType,
    locationId,
    customAddress:
      typeof body.customAddress === 'string' && body.customAddress.trim()
        ? body.customAddress.trim()
        : customAddressFallback,
    clientAddress,
    servicesIds: normalizeServicesIds(body.servicesIds),
    serviceTitle:
      typeof body.serviceTitle === 'string' ? body.serviceTitle.trim() : '',
    eventBrief: normalizePartyOrderEventBrief(body.eventBrief),
    orderItems: normalizePartyOrderItems(body.orderItems, { isValidObjectId }),
    agreedProposal: normalizePartyOrderAgreedProposal(body.agreedProposal, {
      isValidObjectId,
    }),
    commercialRevision: normalizePartyOrderCommercialRevision(
      body.commercialRevision
    ),
    contractAmount:
      body.contractAmount !== undefined
        ? parseMoney(body.contractAmount)
        : parseMoney(body.clientPayment?.totalAmount),
    transactions: normalizeTransactions(body.transactions),
    additionalEvents: normalizePartyAdditionalEvents(body.additionalEvents, {
      isValidObjectId,
    }),
    otherContacts: normalizeOtherContacts(body.otherContacts),
    // Keep legacy clientPayment synchronized for old UI/data readers.
    clientPayment: {
      totalAmount:
        body.contractAmount !== undefined
          ? parseMoney(body.contractAmount)
          : parseMoney(body.clientPayment?.totalAmount),
      prepaidAmount: parseMoney(body.clientPayment?.prepaidAmount),
      status: normalizePaymentStatus(body.clientPayment?.status),
    },
    assignedStaff: normalizeAssignedStaff(body.assignedStaff),
    responsibleStaffId: normalizePartyOrderResponsibleStaffId(
      body.responsibleStaffId,
      {
        fallbackStaffId: fallbackResponsibleStaffId,
        isValidObjectId,
      }
    ),
    adminComment:
      typeof body.adminComment === 'string' ? body.adminComment.trim() : '',
    performerComment:
      typeof body.performerComment === 'string'
        ? body.performerComment.trim()
        : '',
  }
}

export const validateOrderReferences = async ({
  tenantId,
  payload,
  orderId = null,
  previous = null,
}) => {
  const parsedContactRoles = parsePartyOrderContactRoles(payload.contactRoles)
  if (parsedContactRoles.error) {
    return partyError(400, 'partycrm_invalid_contact_roles', parsedContactRoles.error, 'validation')
  }
  payload.contactRoles = parsedContactRoles.value
  const settingsError = validatePartyOrderContactSettingsOrder(payload)
  if (settingsError) return partyError(400, 'partycrm_invalid_contact_roles', settingsError, 'validation')
  const clientIds = [
    ...PARTY_ORDER_CONTACT_ROLE_KEYS.map((key) => payload.contactRoles[key]),
    payload.clientId,
    ...(payload.otherContacts ?? []).map((item) => item.clientId),
  ].filter(Boolean)

  if (clientIds.length > 0) {
    const PartyClients = await getPartyClientModel()
    const uniqueClientIds = [...new Set(clientIds)]
    const count = await PartyClients.countDocuments({
      _id: { $in: uniqueClientIds },
      tenantId,
      status: { $ne: 'archived' },
    })
    if (count !== uniqueClientIds.length) {
      return partyError(
        400,
        'partycrm_client_not_found',
        'Один или несколько выбранных клиентов не найдены',
        'validation'
      )
    }
  }

  if (payload.locationId && payload.bookingVersion !== 2) {
    const PartyLocations = await getPartyLocationModel()
    const location = await PartyLocations.findOne({
      _id: payload.locationId,
      tenantId,
      status: { $ne: 'archived' },
    }).select('_id rentalConfiguration').lean()
    if (!location) {
      return partyError(
        400,
        'partycrm_location_not_found',
        'Выбранная точка не найдена',
        'validation'
      )
    }
    if (location.rentalConfiguration && String(previous?.locationId || '') !== String(payload.locationId))
      return partyError(409, 'partycrm_multi_place_editor_required', 'Откройте мастер заказа, чтобы настроить аренду площадки', 'validation')
  }

  if (payload.assignedStaff.length > 0) {
    const ids = payload.assignedStaff.map((item) => item.staffId)
    const PartyStaff = await getPartyStaffModel()
    const count = await PartyStaff.countDocuments({
      _id: { $in: ids },
      tenantId,
      status: { $ne: 'archived' },
    })
    if (count !== ids.length) {
      return partyError(
        400,
        'partycrm_staff_not_found',
        'Один или несколько исполнителей не найдены',
        'validation'
      )
    }
  }

  const responsibleStaffIds = [
    payload.responsibleStaffId,
    ...(payload.additionalEvents ?? []).map((item) => item.responsibleStaffId),
  ].filter(Boolean)

  if (responsibleStaffIds.length > 0) {
    const uniqueIds = [...new Set(responsibleStaffIds.map(String))]
    const PartyStaff = await getPartyStaffModel()
    const count = await PartyStaff.countDocuments({
      _id: { $in: uniqueIds },
      tenantId,
      status: { $ne: 'archived' },
    })
    if (count !== uniqueIds.length) {
      return partyError(
        400,
        'partycrm_responsible_staff_not_found',
        'Выбранный ответственный сотрудник не найден',
        'validation'
      )
    }
  }

  const uniqueServiceIds = [...new Set(payload.servicesIds.map(String))]

  if (uniqueServiceIds.length > 0 && payload.bookingVersion !== 2) {
    const PartyServices = await getPartyServiceModel()
    const count = await PartyServices.countDocuments({
      _id: { $in: uniqueServiceIds },
      tenantId,
      status: { $ne: 'archived' },
    })
    if (count !== uniqueServiceIds.length) {
      return partyError(
        400,
        'partycrm_service_not_found',
        'Одна или несколько услуг не найдены',
        'validation'
      )
    }
  }

  const snapshotServiceIds = [
    ...new Set(
      (payload.orderItems ?? [])
        .map((item) => item.serviceId)
        .filter(Boolean)
        .map(String)
    ),
  ]
  if (snapshotServiceIds.length > 0) {
    const PartyServices = await getPartyServiceModel()
    const count = await PartyServices.countDocuments({
      _id: { $in: snapshotServiceIds },
      tenantId,
    })
    if (count !== snapshotServiceIds.length) {
      return partyError(
        400,
        'partycrm_service_not_found',
        'Одна из услуг согласованного состава недоступна в этой компании',
        'validation'
      )
    }
  }

  if (![1, 2].includes(payload.bookingVersion)) {
    const existingIds = new Set([
      ...(previous?.servicesIds || []),
      ...(previous?.orderItems || []).map((item) => item.serviceId).filter(Boolean),
    ].map(String))
    const selectedIds = new Set([...(payload.servicesIds || []).map(String), ...snapshotServiceIds])
    const addedIds = [...selectedIds].filter((id) => !existingIds.has(id))
    if (addedIds.length) {
      const PartyServices = await getPartyServiceModel()
      const configurationCount = await PartyServices.countDocuments({
        _id: { $in: addedIds },
        tenantId,
        configuration: { $ne: null },
      })
      if (configurationCount)
        return partyError(
          400,
          'partycrm_service_configuration_requires_booking',
          'Для настройки параметров услуги откройте последовательную форму заказа',
          'validation'
        )
    }
  }

  if (payload.bookingVersion !== 2 && payload.assignedStaff.some((assignment) => assignment.placeId))
    return partyError(400, 'partycrm_invalid_assignment_place', 'Площадку для исполнителя можно выбрать в многоместном заказе', 'validation')

  if (payload.agreedProposal?.proposalId) {
    const PartyProposals = await getPartyProposalModel()
    const proposal = await PartyProposals.exists({
      _id: payload.agreedProposal.proposalId,
      tenantId,
      ...(orderId ? { orderId } : {}),
    })
    if (!proposal) {
      return partyError(
        400,
        'partycrm_proposal_not_found',
        'Принятое коммерческое предложение не найдено',
        'validation'
      )
    }
  }

  return null
}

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

export async function GET(req) {
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: true,
  })
  if (error) return error
  if (!canPartyAccess(context, { resource: 'orders' })) return partyError(403, 'partycrm_forbidden', 'Нет доступа к заказам')

  const searchParams = new URL(req.url).searchParams
  let list
  if (searchParams.has('view')) {
    if (searchParams.get('view') !== 'list') return partyError(400, 'partycrm_invalid_order_list_query', 'Неизвестный вид списка заказов', 'validation')
    try { list = parsePartyOrderListQuery(searchParams, context) }
    catch (cause) { return partyError(cause.status || 400, cause.code || 'partycrm_invalid_order_list_query', cause.message, 'validation') }
  }
  if (hasPartyOrderCalendarQuery(searchParams) && !canPartyAccess(context, { resource: 'orders.eventDate' })) return partyError(403, 'partycrm_calendar_forbidden', 'Календарь недоступен без права просмотра даты заказа')
  let calendar
  try { calendar = parsePartyOrderCalendarQuery(searchParams) }
  catch (cause) { return partyError(cause.status || 400, cause.code || 'partycrm_invalid_calendar_range', cause.message, 'validation') }
  const preparationFilter = searchParams.get('preparation')
  if (preparationFilter && preparationFilter !== 'open') return partyError(400, 'partycrm_invalid_preparation_filter', 'Некорректный фильтр подготовки', 'validation')
  const PartyOrders = await getPartyOrderModel()
  const accessFilter = {
    ...buildPartyOrderAccessFilter(context),
    status: { $ne: 'canceled' },
    ...(preparationFilter === 'open' ? buildPartyOpenPreparationFilter() : {}),
  }
  const listPage = list ? await loadPartyOrderListPage({ context, list, accessFilter, findOrders: (filter, sort, limit) => {
    if (!list.sorting) return PartyOrders.find(filter).sort(sort).limit(limit).lean()
    const query = PartyOrders.find(filter)
    query.cast(PartyOrders)
    return PartyOrders.aggregate([{ $addFields: partyOrderSortFields(list.sorting) }, { $match: query.getFilter() }, { $sort: sort }, { $limit: limit }])
  } }) : null
  const fetchedOrders = listPage ? listPage.orders : await PartyOrders.find(calendar ? { $and: [
    accessFilter,
    buildPartyOrderCalendarInterval(calendar, canPartyAccess(context, { resource: 'orders.dateEnd' })),
    ...(calendar.cursor ? [{ _id: { $gt: calendar.cursor } }] : []),
  ] } : accessFilter)
    .sort(calendar ? { _id: 1 } : { eventDate: 1, createdAt: -1 })
    .limit(calendar ? 121 : 120)
    .lean()
  const orders = (calendar ? fetchedOrders.slice(0, 120) : fetchedOrders).map(({ _partySortValue: _sort, _partyUndated: _undated, ...order }) => order)
  const nextCursor = calendar && fetchedOrders.length > 120 ? String(orders.at(-1)._id) : null
  const assignmentStaffIds = [
    ...new Set(
      orders.flatMap((order) =>
        (Array.isArray(order.assignedStaff) ? order.assignedStaff : [])
          .map((item) => String(item?.staffId || ''))
          .filter(Boolean)
      )
    ),
  ]
  const PartyStaff = await getPartyStaffModel()
  const orderIds = orders.map((order) => String(order._id))
  const PartyTransactions = await getPartyTransactionModel()
  const [assignmentStaff, transactions] = await Promise.all([
    assignmentStaffIds.length
      ? PartyStaff.find({
          _id: { $in: assignmentStaffIds },
          tenantId: context.tenantId,
          status: { $ne: 'archived' },
        })
          .select('_id authUserId linkedAuthUserId')
          .lean()
      : Promise.resolve([]),
    orderIds.length
      ? PartyTransactions.find({
          tenantId: context.tenantId,
          orderId: { $in: orderIds },
        })
          .sort({ date: -1, createdAt: -1 })
          .lean()
      : Promise.resolve([]),
  ])
  const ordersWithAssignmentDefaults = orders.map((order) => ({
    ...order,
    assignedStaff: applyPartyAssignmentConfirmationDefaults({
      assignedStaff: order.assignedStaff,
      staff: assignmentStaff,
    }),
  }))
  const transactionsByOrderId = transactions.reduce((map, transaction) => {
    const orderId = String(transaction.orderId)
    if (!map.has(orderId)) map.set(orderId, [])
    map.get(orderId).push({
      _id: String(transaction._id),
      expectationId: transaction.expectationId ? String(transaction.expectationId) : null,
      groupPaymentId: transaction.groupPaymentId
        ? String(transaction.groupPaymentId)
        : null,
      amount: Number(transaction.amount || 0),
      type: transaction.type,
      category: transaction.category,
      staffId: transaction.staffId ? String(transaction.staffId) : null,
      date: transaction.date ? new Date(transaction.date).toISOString() : null,
      comment: transaction.comment || '',
      paymentMethod: transaction.paymentMethod || 'transfer',
    })
    return map
  }, new Map())
  const ordersWithTransactions = ordersWithAssignmentDefaults.map((order) => {
    const orderTransactions = transactionsByOrderId.get(String(order._id))
    return {
      ...order,
      transactions:
        orderTransactions && orderTransactions.length > 0
          ? orderTransactions
          : order.transactions,
    }
  })

  const withReports = await withPartyOrderReportSummaries({ context, orders: ordersWithTransactions })
  const withTasks = list?.quick === 'tasks' ? withReports : await withPartyOrderTaskSummaries({ context, orders: withReports })
  return NextResponse.json({ success: true, data: withTasks.map((order) => filterPartyOrderForAccess(context, order)).filter(Boolean), ...(listPage ? { meta: listPage.meta } : calendar ? { meta: { nextCursor, dateFrom: calendar.dateFrom.toISOString(), dateTo: calendar.dateTo.toISOString() } } : {}) })
}

export const applyPartyAssignmentAccountDefaults = async ({
  tenantId,
  payload,
}) => {
  if (!Array.isArray(payload?.assignedStaff) || payload.assignedStaff.length === 0) {
    return payload
  }

  const PartyStaff = await getPartyStaffModel()
  const staff = await PartyStaff.find({
    _id: { $in: payload.assignedStaff.map((item) => item.staffId) },
    tenantId,
    status: { $ne: 'archived' },
  })
    .select('_id authUserId linkedAuthUserId')
    .lean()

  return {
    ...payload,
    assignedStaff: applyPartyAssignmentConfirmationDefaults({
      assignedStaff: payload.assignedStaff,
      staff,
    }),
  }
}

export async function POST(req) {
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: true,
  })
  if (error) return error
  if (!canPartyAccess(context, { resource: 'orders', action: 'create' })) return partyError(403, 'partycrm_forbidden', 'Нет права создавать заказы')

  const body = await parseJsonBody(req)
  if (body.bookingVersion !== 2 && Object.hasOwn(body, 'places'))
    return partyError(400, 'partycrm_multi_place_editor_required', 'Откройте мастер многоместного заказа', 'validation')
  if (body.bookingVersion === 2 && Array.isArray(body.assignedStaff) &&
      new Set(body.assignedStaff.map((entry) => String(entry?.staffId || '').toLowerCase())).size !== body.assignedStaff.length)
    return partyError(400, 'partycrm_invalid_assignment_place', 'Исполнителя можно назначить на заказ только один раз', 'validation')
  if (body.bookingVersion !== 1 && ['serviceSelections', 'servicePackages'].some((field) => Object.hasOwn(body, field)))
    return partyError(
      400,
      'partycrm_service_configuration_requires_booking',
      'Для настройки параметров услуги откройте последовательную форму заказа',
      'validation'
    )
  if (['fulfillment', 'pricingSnapshot', 'orderTypeSnapshot', 'createRequestKey', 'createRequestActorId', 'createRequestFingerprint'].some((field) => Object.hasOwn(body, field))) return partyError(400, 'partycrm_order_server_fields', 'Используйте отдельное действие для отметки проведения', 'validation')
  if (body.status === 'closed' || body.status === 'canceled') return partyError(400, 'partycrm_invalid_initial_status', 'Создайте заявку, затем используйте действие закрытия или отмены')
  if ((body.transactions || []).some((transaction) => transaction.category === 'payout')) return partyError(400, 'partycrm_use_payout_action', 'Выплату исполнителю проводите отдельным действием после сохранения заказа')
  const hasInitialExpectations = body.initialExpectations !== undefined
  if (hasInitialExpectations && (!Array.isArray(body.initialExpectations) || body.initialExpectations.length > 50)) {
    return partyError(400, 'partycrm_booking_invalid', 'Допускается до 50 ожидаемых платежей при создании', 'validation')
  }
  const requestKey = req.headers?.get('Idempotency-Key')
  let initialPayment, createIdentity, createService, linkInboxOrder
  if (requestKey || body.initialPayment !== undefined || hasInitialExpectations || body.inboxId !== undefined) {
    try {
      if (body.inboxId !== undefined) {
        const { preparePartyInboxOrderLink } = await import('@server/partyInboxOrder')
        linkInboxOrder = await preparePartyInboxOrderLink({ context, inboxId: body.inboxId })
      }
      createService = await import('@server/partyOrderCreatePayment')
      initialPayment = body.initialPayment !== undefined ? createService.parsePartyInitialPayment(body.initialPayment) : null
      createIdentity = createService.buildPartyOrderCreateIdentity({ key: requestKey, context, body })
      if (initialPayment && !canPartyAccess(context, { resource: 'finance.payments', action: 'edit' })) return partyError(403, 'partycrm_initial_payment_forbidden', 'Нет права записывать аванс', 'permission')
      const replay = await createService.findPartyOrderCreateReplay({ context, identity: createIdentity })
      if (replay) return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, replay), replayed: true })
    } catch (cause) {
      return partyError(cause.status || 500, cause.code || 'partycrm_initial_payment_failed', cause.status ? cause.message : 'Не удалось подготовить сохранение заказа')
    }
  }
  const ordinaryBody = { ...body }
  delete ordinaryBody.initialPayment
  delete ordinaryBody.initialExpectations
  delete ordinaryBody.completeBooking
  delete ordinaryBody.inboxId
  const createBody = { ...ordinaryBody, ...(Array.isArray(body.assignedStaff) ? { assignedStaff: body.assignedStaff.map((entry) => ({
    staffId: entry?.staffId, role: entry?.role, payoutAmount: entry?.payoutAmount,
    ...(entry && Object.hasOwn(entry, 'placeId') ? { placeId: entry.placeId } : {}),
  })) } : {}) }
  const baseline = normalizeOrderPayload({})
  const changedFields = Object.fromEntries(Object.entries(createBody).filter(([key, value]) => !['_id', 'workflowStageId', 'bookingVersion'].includes(key) && JSON.stringify(value) !== JSON.stringify(baseline[key])))
  const normalizedPayload = normalizeOrderPayload(createBody, {
    fallbackResponsibleStaffId: context.staff?._id,
  })
  if (!canPartySetOffsiteOrder(context.company, normalizedPayload))
    return partyError(409, 'partycrm_offsite_disabled', PARTY_OFFSITE_DISABLED_MESSAGE, 'validation')
  const createGuard = guardPartyOrderPatch(context, changedFields, { ...normalizedPayload, tenantId: context.tenantId, workflowStageId: getPartyWorkflow(context.company).initialStageId })
  if (!createGuard.ok) return partyError(403, 'partycrm_forbidden_order_fields', 'Нет права менять некоторые поля заказа', 'permission', { fields: createGuard.forbiddenFields })
  // Applying an accepted proposal is the only API allowed to create this link.
  let payload = {
    ...normalizedPayload,
    workflowStageId: getPartyWorkflow(context.company).initialStageId,
    eventBrief: { ...normalizedPayload.eventBrief, templateSnapshot: null },
    agreedProposal: {},
    commercialRevision: 0,
  }
  try {
    if ([1, 2].includes(body.bookingVersion)) {
      const { preparePartyOrderBooking } = await import('@server/partyOrderBooking')
      payload = await preparePartyOrderBooking({ context, body, payload })
    }
  } catch (cause) { return partyError(cause.status || 500, cause.code || 'partycrm_booking_failed', cause.status ? cause.message : 'Не удалось подготовить заказ', 'validation') }

  if (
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
  })
  if (referenceError) return referenceError
  const payloadWithAssignmentDefaults = await applyPartyAssignmentAccountDefaults({
    tenantId: context.tenantId,
    payload,
  })
  const payloadWithClient = await buildOrderClientSnapshot({
    tenantId: context.tenantId,
    payload: payloadWithAssignmentDefaults,
  })

  const PartyOrders = await getPartyOrderModel()
  const { monthStart, nextMonthStart } = getMonthRange(payload.eventDate)
  const currentMonthOrdersCount = await PartyOrders.countDocuments({
    tenantId: context.tenantId,
    status: { $ne: 'canceled' },
    eventDate: { $gte: monthStart, $lt: nextMonthStart },
  })
  const { access } = await getPartyCompanyTariffAccessState(context.company)
  const limitState = canCreatePartyOrderByTariff({
    access,
    currentMonthOrdersCount,
  })
  if (!limitState.ok) {
    return partyError(
      403,
      limitState.code,
      limitState.message,
      'permission'
    )
  }

  const limitedPayload = filterPartyOrderPayloadByTariffAccess(
    payloadWithClient,
    access
  )

  let order
  try {
    const hasPaymentExpectations = Boolean(body.initialExpectations?.length)
    // Keep the existing serialized conflict checks for scheduled orders.
    const hasScheduledTime = Boolean(limitedPayload.eventDate && limitedPayload.dateEnd)
    if (initialPayment || hasPaymentExpectations || linkInboxOrder || (createIdentity && hasScheduledTime)) {
      let expectations = []
      if (hasPaymentExpectations) {
        const { parsePartyInitialExpectations } = await import('@server/partyPaymentExpectations')
        expectations = parsePartyInitialExpectations({ context, payload: { ...limitedPayload, tenantId: context.tenantId }, values: body.initialExpectations })
      }
      const outcome = await createService.createPartyOrderWithPayment({ context, identity: createIdentity, payment: initialPayment, expectations, payload: limitedPayload, linkInboxOrder, checkConflicts: async (session) => {
        const work = async (currentSession) => {
          const conflicts = await findPartyOrderConflicts({ PartyOrders, tenantId: context.tenantId, payload: limitedPayload, session: currentSession, checkLocation: false })
          if (hasPartyOrderConflicts(conflicts)) throw Object.assign(new Error('Найдены пересечения по исполнителям'), { status: 409, code: 'partycrm_order_conflict', conflicts })
        }
        if (hasScheduledTime && limitedPayload.assignedStaff?.length)
          await withPartyOrderStaffSchedule({ tenantId: context.tenantId, payload: limitedPayload, session, work })
        else await work(session)
      } })
      order = outcome.order
      if (outcome.replayed) return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, order), replayed: true })
    } else {
      if (hasInitialExpectations && (limitedPayload.transactions?.length || Number(limitedPayload.clientPayment?.prepaidAmount || 0))) {
        return partyError(400, 'partycrm_initial_payment_invalid', 'Укажите полученный аванс только в поле «Аванс при создании»', 'validation')
      }
      if (createIdentity) await PartyOrders.init()
      order = await withPartyOrderVenueWrite({ tenantId: context.tenantId, nextOrder: limitedPayload, work: async ({ session, legacy }) => {
        const work = async (currentSession) => {
          const conflicts = await findPartyOrderConflicts({ PartyOrders, tenantId: context.tenantId, payload: limitedPayload, session: currentSession, checkLocation: legacy })
          if (hasPartyOrderConflicts(conflicts)) throw Object.assign(new Error('Найдены пересечения по точке или исполнителю'), { status: 409, code: 'partycrm_order_conflict', conflicts })
          const payload = { ...limitedPayload, ...createIdentity, tenantId: context.tenantId }
          return currentSession ? (await PartyOrders.create([payload], { session: currentSession }))[0] : PartyOrders.create(payload)
        }
        return hasScheduledTime && limitedPayload.assignedStaff?.length
          ? withPartyOrderStaffSchedule({ tenantId: context.tenantId, payload: limitedPayload, session, work })
          : work(session)
      } })
    }
  } catch (cause) {
    if (cause.code === 11000 && createIdentity) {
      try {
        const replay = await createService.findPartyOrderCreateReplay({ context, identity: createIdentity })
        if (replay) return NextResponse.json({ success: true, data: filterPartyOrderForAccess(context, replay), replayed: true })
      } catch (replayError) {
        cause = replayError
      }
    }
    return partyError(cause.status || 500, cause.code || 'partycrm_order_save_failed', cause.status ? cause.message : 'Не удалось сохранить заказ', 'validation', cause.conflicts ? { conflicts: maskPartyOrderConflicts(context, cause.conflicts) } : {})
  }

  await recordPartyOrderAudit({
    context,
    order,
    action: 'order_created',
    summary: initialPayment ? 'Создал заказ и записал полученный аванс' : 'Создал заказ',
    changes: [],
    ...(initialPayment ? { metadata: { initialPayment: { amount: initialPayment.amount, paymentMethod: initialPayment.paymentMethod, source: 'manual' } } } : {}),
  })

  await syncPartyOrderCalendarAfterCrud({
    tenantId: context.tenantId,
    orderId: String(order._id),
  })

  await sendPartyPerformerAssignmentPushes({
    tenantId: context.tenantId,
    company: context.company,
    nextOrder: order,
    source: 'party-order-created',
  })

  const inventory = await syncPartyOrderInventory({ tenantId: context.tenantId, order, staffId: context.staff?._id })
  const safeOrder = filterPartyOrderForAccess(context, order.toObject ? order.toObject() : order)
  return NextResponse.json({ success: true, data: safeOrder, ...(canPartyAccess(context, { resource: 'inventory', order }) ? { inventory: await filterPartyInventoryResult(context, inventory, 'inventory.reservations') } : {}) }, { status: 201 })
}
