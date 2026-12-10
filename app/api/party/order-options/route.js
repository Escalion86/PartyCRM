import { NextResponse } from 'next/server'
import { getPartyOrderTypes } from '@server/partyOrderTypes'
import { listPartyServicePackages } from '@server/partyServicePackages'
import { validatePartyBriefForTransition } from '@server/partyBriefTemplates'
import { isPartyCompanyModuleEnabled } from '@helpers/partyCompanyModules'
import { redactPartyServiceConfigurationPrices } from '@helpers/partyServiceConfiguration'
import { redactPartyLocationRentalConfiguration } from '@helpers/partyMultiPlaceBooking'
import { PARTY_ORDER_WIZARD_STEP } from '@helpers/partyOrderWizardSteps'
import {
  canOpenPartyOrderWizard,
  getPartyOrderWizardInitialStep,
} from '@helpers/partyOrderWizardStart'
import {
  getPartyRequestContext,
  partyError,
  isValidObjectId,
} from '@server/partyApi'
import {
  getPartyClientModel,
  getPartyStaffModel,
  getPartyServiceModel,
  getPartyLocationModel,
  getPartyOrderModel,
} from '@server/partyModels'
import {
  canPartyAccess,
  buildPartyOrderAccessFilter,
  isPartyRestrictedManagementContext,
} from '@helpers/partyRolePermissions'

const getInitialWizardStep = async ({ context, order, can, services, locations }) => {
  if (!canOpenPartyOrderWizard(order, can)) return null
  const step = getPartyOrderWizardInitialStep({ order, can, company: context.company, services, locations })
  if (step !== null || !can('orders.eventBrief', 'edit')) return step
  try {
    const brief = await validatePartyBriefForTransition({ tenantId: context.tenantId, order })
    return brief.ok ? null : PARTY_ORDER_WIZARD_STEP.brief
  } catch {
    // Keep the order editable if the brief template could not be loaded.
    return null
  }
}

export const dynamic = 'force-dynamic'
export async function GET(req) {
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: true,
  })
  if (error) return error
  if (!canPartyAccess(context, { resource: 'orders' }))
    return partyError(403, 'partycrm_forbidden', 'Нет доступа к заказам')
  const can = (resource, action = 'read') =>
    canPartyAccess(context, { resource, action })
  const canManageDirectories = ['owner', 'admin'].includes(context.role) && !isPartyRestrictedManagementContext(context)
  const requestedOrderId =
    req.nextUrl?.searchParams?.get('orderId') ||
    (req.url ? new URL(req.url).searchParams.get('orderId') : '')
  if (requestedOrderId && !isValidObjectId(requestedOrderId))
    return partyError(400, 'partycrm_invalid_order_id', 'Некорректный заказ')
  const [Clients, Staff, Services, Locations, Orders] = await Promise.all([
    getPartyClientModel(),
    getPartyStaffModel(),
    getPartyServiceModel(),
    getPartyLocationModel(),
    getPartyOrderModel(),
  ])
  const selectedOrder = requestedOrderId
    ? await Orders.findOne({
        _id: requestedOrderId,
        tenantId: context.tenantId,
      }).lean()
    : null
  if (
    requestedOrderId &&
    (!selectedOrder ||
      !canPartyAccess(context, { resource: 'orders', order: selectedOrder }))
  )
    return partyError(404, 'partycrm_order_not_found', 'Заказ не найден')
  const canChooseClient = can('orders.clientId', 'edit')
  const canReadClients =
    can('orders.client.name') ||
    can('orders.client.phone') ||
    can('orders.client.email')
  const canReadManager = can('orders.responsibleStaffId')
  const canReadClientAmount = can('finance.clientAmount')
  const canChooseStaff =
    can('orders.assignedStaff', 'edit') ||
    can('orders.responsibleStaffId', 'edit')
  const scopedOrders = selectedOrder
    ? [selectedOrder]
    : (canReadClients && !canChooseClient) ||
        can('orders.assignedStaff') ||
        can('finance.payouts') ||
        canReadManager
      ? await Orders.find(buildPartyOrderAccessFilter(context))
          .select(
            'clientId otherContacts.clientId assignedStaff.staffId responsibleStaffId'
          )
          .limit(120)
          .lean()
      : []
  const clientIds = scopedOrders
    .flatMap((order) => [
      order.clientId,
      ...(order.otherContacts || []).map((item) => item.clientId),
    ])
    .filter(Boolean)
  const teamIds = [
    ...new Set(
      scopedOrders.flatMap((order) =>
        (order.assignedStaff || []).map((assignment) =>
          String(assignment.staffId)
        )
      )
    ),
  ]
  const visibleStaffIds = [
    ...new Set([
      ...(can('orders.assignedStaff') || can('finance.payouts') ? teamIds : []),
      ...(canReadManager
        ? scopedOrders
            .map((order) => order.responsibleStaffId)
            .filter(Boolean)
            .map(String)
        : []),
    ]),
  ]
  const [clients, staff, services, locations, orderTypes, servicePackages] = await Promise.all([
    canReadClients
      ? Clients.find({
          tenantId: context.tenantId,
          status: { $ne: 'archived' },
          ...(!canChooseClient ? { _id: { $in: clientIds } } : {}),
        })
          .select(
            '_id firstName secondName thirdName phone email whatsapp telegram'
          )
          .sort({ firstName: 1 })
          .limit(500)
          .lean()
      : [],
    can('orders.assignedStaff') || can('finance.payouts') || canReadManager
      ? Staff.find({
          tenantId: context.tenantId,
          ...(selectedOrder
            ? { $or: [{ status: 'active' }, { _id: { $in: visibleStaffIds } }] }
            : { status: 'active' }),
          ...(!canChooseStaff ? { _id: { $in: visibleStaffIds } } : {}),
        })
          .select('_id firstName secondName role phone status')
          .limit(500)
          .lean()
      : [],
    can('orders.servicesIds') || can('orders.serviceTitle')
      ? Services.find({
          tenantId: context.tenantId,
          status: { $ne: 'archived' },
        })
          .select('_id title status duration availabilityConfigured orderTypeIds locationIds offsiteAllowed repeatable maxQuantity includedRentalMinutes configuration' + (canReadClientAmount ? ' price' : ''))
          .sort({ title: 1 })
          .limit(500)
          .lean()
      : [],
    can('orders.locationId')
      ? Locations.find({
          tenantId: context.tenantId,
          status: { $ne: 'archived' },
          ...(context.position?.orderScope?.locationIds?.length
            ? { _id: { $in: context.position.orderScope.locationIds } }
            : {}),
        })
          .select('_id title address status bookingEnabled capacity workingSchedule preparationMinutes cleanupMinutes rentalConfiguration' + (canReadClientAmount ? ' hourlyRentalRate' : ''))
          .sort({ title: 1 })
          .limit(500)
          .lean()
      : [],
    can('orders.title') ? getPartyOrderTypes(context) : [],
    can('orders.servicesIds', 'edit') ? listPartyServicePackages(context.tenantId) : [],
  ])
  const availableServiceIds = new Set(services.map(({ _id }) => String(_id)))
  const initialWizardStep = selectedOrder
    ? await getInitialWizardStep({ context, order: selectedOrder, can, services, locations })
    : null
  return NextResponse.json({
    success: true,
    data: {
      clients: clients.map((client) => ({
        _id: String(client._id),
        name: can('orders.client.name')
          ? [client.firstName, client.secondName, client.thirdName]
              .filter(Boolean)
              .join(' ')
          : 'Контакт',
        ...(can('orders.client.name')
          ? {
              nameParts: {
                firstName: client.firstName || '',
                secondName: client.secondName || '',
                thirdName: client.thirdName || '',
              },
            }
          : {}),
        ...(can('orders.client.phone')
          ? {
              phone: client.phone,
              whatsapp: client.whatsapp,
              telegram: client.telegram,
            }
          : {}),
        ...(can('orders.client.email') ? { email: client.email } : {}),
      })),
      staff: staff.map((person) => ({
        _id: String(person._id),
        name:
          [person.firstName, person.secondName].filter(Boolean).join(' ') ||
          'Сотрудник',
        role: person.role,
        ...(person.status ? { status: person.status } : {}),
        ...(can('staff.phone') &&
        (can('staff') || visibleStaffIds.includes(String(person._id)))
          ? { phone: person.phone }
          : {}),
      })),
      services: canReadClientAmount
        ? services
        : services.map((service) =>
            service.configuration
              ? { ...service, configuration: redactPartyServiceConfigurationPrices(service.configuration) }
              : service
          ),
      locations: canReadClientAmount
        ? locations
        : locations.map((location) => location.rentalConfiguration
          ? { ...location, rentalConfiguration: redactPartyLocationRentalConfiguration(location.rentalConfiguration) }
          : location),
      orderTypes,
      servicePackages: servicePackages.filter(({ entries }) => entries.every(({ serviceId }) => availableServiceIds.has(String(serviceId)))),
      ...(selectedOrder ? { initialWizardStep } : {}),
      context: {
        tenantId: context.tenantId,
        role: context.role,
        staff: context.staff,
        position: context.position,
        access: context.access,
        company: {
          _id: context.company._id,
          title: context.company.title,
          settings: {
            timeZone: context.company.settings?.timeZone,
            noOwnPremises: context.company.settings?.noOwnPremises === true,
            ...(canManageDirectories ? {
              leadSources: context.company.settings?.leadSources || [],
              towns: context.company.settings?.towns || [],
            } : {}),
            modules: { offsite: { enabled: isPartyCompanyModuleEnabled(context.company, 'offsite') } },
            ...(can('orders.eventDate') ? { workingSchedule: context.company.settings?.workingSchedule || null } : {}),
          },
        },
      },
    },
  })
}
