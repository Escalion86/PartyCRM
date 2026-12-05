import { NextResponse } from 'next/server'
import {
  getPartyClientModel,
  getPartyLocationModel,
  getPartyOrderModel,
  getPartyServiceModel,
  getPartyStaffModel,
} from '@server/partyModels'
import getPartyMembershipContext from '@server/getPartyMembershipContext'
import { isValidObjectId, partyError } from '@server/partyApi'
import { sanitizePartyOrderForPerformer } from '@helpers/partyPerformerOrders'
import { getPartyOrderPerformerContactIds } from '@helpers/partyOrderContacts'
import { buildPartyOrderAccessFilter, canPartyAccess } from '@helpers/partyRolePermissions'

const assignmentStatuses = new Set(['all', 'pending', 'confirmed', 'done', 'declined'])

export async function GET(req) {
  const { sessionUser, memberships } = await getPartyMembershipContext({ excludeLocationOwners: true })

  if (!sessionUser?._id) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'unauthorized',
          type: 'auth',
          message: 'Не авторизован',
        },
      },
      { status: 401 }
    )
  }

  const activeMemberships = memberships.filter(
    (membership) =>
      membership.status === 'active' &&
      !membership.isDeveloperAccess &&
      isValidObjectId(membership.staffId) &&
      canPartyAccess(membership, { resource: 'orders' })
  )

  const search = new URL(req.url).searchParams
  const companyId = search.get('companyId') || ''
  const confirmationStatus = search.get('confirmationStatus') || 'all'
  const page = Number(search.get('page') ?? 1)
  const limit = Number(search.get('limit') ?? 120)
  const offset = (page - 1) * limit
  if (
    (companyId && !isValidObjectId(companyId)) ||
    !assignmentStatuses.has(confirmationStatus) ||
    !Number.isSafeInteger(page) || page < 1 ||
    !Number.isSafeInteger(limit) || limit < 1 || limit > 120 ||
    !Number.isSafeInteger(offset)
  ) return partyError(400, 'partycrm_invalid_assignment_filters', 'Проверьте фильтры назначений', 'validation')

  const companies = [...new Map(activeMemberships.map((membership) => [
    String(membership.tenantId),
    { companyId: String(membership.tenantId), title: membership.company?.title || 'Компания' },
  ])).values()]
  const filteredMemberships = companyId
    ? activeMemberships.filter((membership) => String(membership.tenantId) === companyId)
    : activeMemberships
  if (!filteredMemberships.length) {
    return NextResponse.json({ success: true, data: [], companies, nextPage: null })
  }

  const assignmentFilter = confirmationStatus === 'all'
    ? {}
    : { confirmationStatus: confirmationStatus === 'pending' ? { $in: ['pending', null, ''] } : confirmationStatus }

  const PartyOrders = await getPartyOrderModel()
  // Use schema casting for tenant, staff and location IDs before aggregation.
  const match = PartyOrders.find({
    status: { $ne: 'canceled' },
    $or: filteredMemberships.map((membership) => ({
      ...buildPartyOrderAccessFilter(membership),
      assignedStaff: { $elemMatch: { staffId: String(membership.staffId), ...assignmentFilter } },
    })),
  }).cast()
  const candidates = await PartyOrders.aggregate([
    { $match: match },
    { $set: { orderPhase: { $switch: {
      branches: [
        { case: { $eq: ['$status', 'closed'] }, then: 2 },
        { case: { $eq: [{ $ifNull: ['$eventDate', null] }, null] }, then: 1 },
        { case: { $gte: ['$eventDate', new Date()] }, then: 0 },
      ],
      default: 2,
    } } } },
    { $set: { upcomingDate: { $cond: [{ $eq: ['$orderPhase', 0] }, '$eventDate', null] } } },
    { $sort: { orderPhase: 1, upcomingDate: 1, eventDate: -1, createdAt: -1, _id: 1 } },
    { $skip: offset },
    { $limit: limit + 1 },
    { $unset: ['orderPhase', 'upcomingDate'] },
  ])
  const orders = candidates.slice(0, limit)
  const nextPage = candidates.length > limit ? page + 1 : null
  if (!orders.length) {
    return NextResponse.json({ success: true, data: [], companies, nextPage })
  }

  const locationPairs = orders
    .map((order) => ({
      tenantId: String(order.tenantId),
      locationId: String(order.locationId || ''),
    }))
    .filter((pair) => pair.locationId)
  const locationFilters = [
    ...new Map(
      locationPairs.map((pair) => [
        `${pair.tenantId}:${pair.locationId}`,
        pair,
      ])
    ).values(),
  ]
  const PartyLocations = await getPartyLocationModel()
  const PartyClients = await getPartyClientModel()
  const PartyServices = await getPartyServiceModel()
  const PartyStaff = await getPartyStaffModel()
  const locations = locationFilters.length
    ? await PartyLocations.find({
        $or: locationFilters.map((pair) => ({
          _id: pair.locationId,
          tenantId: pair.tenantId,
        })),
      }).lean()
    : []
  const clientFilters = [
    ...new Map(
      orders
        .flatMap((order) => getPartyOrderPerformerContactIds(order).map((clientId) => ({
          tenantId: String(order.tenantId || ''),
          clientId: String(clientId || ''),
        })))
        .filter((pair) => pair.tenantId && pair.clientId)
        .map((pair) => [`${pair.tenantId}:${pair.clientId}`, pair])
    ).values(),
  ]
  const clients = clientFilters.length
    ? await PartyClients.find({
        $or: clientFilters.map((pair) => ({
          _id: pair.clientId,
          tenantId: pair.tenantId,
          status: { $ne: 'archived' },
        })),
      })
        .select('_id tenantId firstName secondName thirdName phone email whatsapp viber telegram instagram vk')
        .lean()
    : []
  const serviceFilters = [
    ...new Map(
      orders
        .flatMap((order) =>
          (order.servicesIds ?? []).map((serviceId) => ({
            tenantId: String(order.tenantId),
            serviceId: String(serviceId || ''),
          }))
        )
        .filter((pair) => pair.serviceId)
        .map((pair) => [`${pair.tenantId}:${pair.serviceId}`, pair])
    ).values(),
  ]
  const services = serviceFilters.length
    ? await PartyServices.find({
        $or: serviceFilters.map((pair) => ({
          _id: pair.serviceId,
          tenantId: pair.tenantId,
          status: { $ne: 'archived' },
        })),
      })
        .select('_id title')
        .lean()
    : []
  const responsibleStaffFilters = [
    ...new Map(
      orders
        .map((order) => ({
          tenantId: String(order.tenantId),
          staffId: String(order.responsibleStaffId || ''),
        }))
        .filter((pair) => pair.staffId)
        .map((pair) => [`${pair.tenantId}:${pair.staffId}`, pair])
    ).values(),
  ]
  const responsibleStaff = responsibleStaffFilters.length
    ? await PartyStaff.find({
        $or: responsibleStaffFilters.map((pair) => ({
          _id: pair.staffId,
          tenantId: pair.tenantId,
          status: { $ne: 'archived' },
        })),
      })
        .select('_id tenantId firstName secondName phone email role')
        .lean()
    : []
  const locationsById = new Map(
    locations.map((location) => [
      `${String(location.tenantId)}:${String(location._id)}`,
      location,
    ])
  )
  const clientsById = new Map(
    clients.map((client) => [
      `${String(client.tenantId)}:${String(client._id)}`,
      client,
    ])
  )
  const servicesById = new Map(
    services.map((service) => [String(service._id), service])
  )
  const staffById = new Map(
    responsibleStaff.map((person) => [
      `${String(person.tenantId)}:${String(person._id)}`,
      person,
    ])
  )
  const membershipsByStaffId = new Map(
    activeMemberships.map((membership) => [
      `${String(membership.tenantId)}:${String(membership.staffId)}`,
      membership,
    ])
  )

  return NextResponse.json({
    success: true,
    companies,
    nextPage,
    data: orders
      .map((order) => {
        const membership = (order.assignedStaff ?? [])
          .filter((item) => confirmationStatus === 'all' || (item.confirmationStatus || 'pending') === confirmationStatus)
          .map((item) => membershipsByStaffId.get(`${String(order.tenantId)}:${String(item.staffId)}`))
          .find((item) => item && canPartyAccess(item, { resource: 'orders', order }))
        if (!membership) return null
        const context = { ...membership, staff: membership.staff, position: membership.position }
        const can = (resource, action = 'read') => canPartyAccess(context, { resource, action, order })
        if (!can('orders')) return null
        const result = sanitizePartyOrderForPerformer({
          order,
          membership,
          locationsById,
          clientsById,
          servicesById,
          staffById,
          canViewContacts: can('orders.client.name') || can('orders.client.phone') || can('orders.client.email'),
          contactFieldAccess: { name: can('orders.client.name'), phone: can('orders.client.phone'), email: can('orders.client.email'), channels: can('orders.client.phone') },
        })
        const fields = Object.fromEntries(['title', 'eventDate', 'dateEnd', 'placeType', 'locationId', 'customAddress', 'servicesIds', 'serviceTitle', 'performerComment', 'responsibleStaffId'].map((field) => [field, can(`orders.${field}`)]))
        for (const field of ['title', 'eventDate', 'dateEnd', 'placeType', 'customAddress', 'serviceTitle', 'performerComment', 'responsibleStaffId']) if (!fields[field]) delete result[field]
        if (!fields.locationId) delete result.location
        if (!fields.servicesIds && !fields.serviceTitle) { delete result.serviceTitle; delete result.serviceTitles }
        if (!fields.responsibleStaffId) delete result.responsibleStaff
        if (result.assignment && !can('finance.ownPayout') && !can('finance.payouts')) { delete result.assignment.payoutAmount; delete result.assignment.payoutStatus }
        if (!can('orders.contactRoles')) delete result.communicationInstructions
        if (can('orders.eventBrief')) result.eventBrief = order.eventBrief || {}
        result.permissions = { fields, canViewBrief: can('orders.eventBrief'), canViewContacts: can('orders.client.name') || can('orders.client.phone') || can('orders.client.email'), canViewTasks: can('tasks'), canViewOwnPayout: can('finance.ownPayout') || can('finance.payouts'), canViewPayout: can('finance.ownPayout') || can('finance.payouts'), canViewReports: can('reports'), canViewPreparation: can('orders.preparation'), canViewFinancialSettlement: can('reports.finance') || can('finance.payouts'), canViewFinancialTasks: can('finance.payments') || can('finance.expenses') || can('finance.payouts'), canChangeAssignment: can('orders.ownAssignment', 'edit') }
        return result
      })
      .filter(Boolean),
  })
}
