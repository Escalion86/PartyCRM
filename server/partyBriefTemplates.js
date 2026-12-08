import { NextResponse } from 'next/server'
import { PRODUCTS } from './productContext'
import { getProductModel } from './productDbConnect'
import partyBriefTemplatesSchema from '@schemas/partyBriefTemplatesSchema'
import { canPartyAccess } from '@helpers/partyRolePermissions'
import {
  copyPartyBriefValues,
  getPartyApplicableBriefFields,
  getPartyArchivedBriefAnswers,
  getPartyBriefMissingFields,
  getPartyDefaultBriefTemplate,
  PARTY_BRIEF_FIELD_TYPES,
  PARTY_LEGACY_BRIEF_FIELDS,
  PARTY_BRIEF_COMMENT_FIELD,
  resolvePartyBriefTemplate,
  selectPartyOrderBriefTemplate,
} from '@helpers/partyBriefTemplates'
import { getPartyRequestContext, isValidObjectId, partyError } from './partyApi'
import { getPartyOrderModel, getPartyServiceModel, getPartyOrderTypeModel } from './partyModels'

const fail = (status, code, message) => {
  throw Object.assign(new Error(message), { status, code })
}
export const getPartyBriefTemplateModel = (orderTypeId = null) =>
  getProductModel({
    product: PRODUCTS.PARTYCRM,
    name: orderTypeId ? 'OrderTypeBriefTemplate' : 'BriefTemplate',
    collectionName: orderTypeId ? 'orderTypeBriefTemplates' : 'briefTemplates',
    schemaDefinition: partyBriefTemplatesSchema,
    schemaOptions: { timestamps: true },
    configureSchema: (schema) =>
      schema.index(orderTypeId ? { tenantId: 1, orderTypeId: 1, revision: 1 } : { tenantId: 1, revision: 1 }, { unique: true }),
  })

export const getConfiguredPartyBriefTemplate = async (
  tenantId,
  orderTypeId = null,
  session = null
) => {
  const Templates = await getPartyBriefTemplateModel(orderTypeId)
  const query = Templates.findOne({
    tenantId,
    ...(orderTypeId ? { orderTypeId } : {}),
  }).sort({ revision: -1 })
  if (session) query.session(session)
  return query.lean()
}

export const getPartyBriefTemplate = async (tenantId, orderTypeId = null) => {
  const template = await getConfiguredPartyBriefTemplate(tenantId, orderTypeId)
  if (template) return template
  if (orderTypeId) return { ...await getPartyBriefTemplate(tenantId), _id: undefined, orderTypeId, revision: 0 }
  return getPartyDefaultBriefTemplate()
}

export const getPartyBookingBriefTemplate = async (tenantId, orderTypeId) => {
  const typeTemplate = orderTypeId ? await getConfiguredPartyBriefTemplate(tenantId, orderTypeId) : null
  const companyTemplate = typeTemplate ? null : await getConfiguredPartyBriefTemplate(tenantId)
  return selectPartyOrderBriefTemplate(typeTemplate, companyTemplate)
}

export const getPartyBriefTemplateForOrder = async ({ tenantId, order }) => {
  if (!order || String(order.tenantId) !== String(tenantId))
    fail(404, 'partycrm_order_not_found', 'Заказ не найден')
  const template =
    order.status === 'closed' ? null : await getPartyBookingBriefTemplate(tenantId, order.orderTypeId)
  const resolved = resolvePartyBriefTemplate(
    order.eventBrief,
    template,
    order.status
  )
  const applicable = getPartyApplicableBriefFields(resolved, order.servicesIds || [])
  return {
    ...resolved,
    fields: applicable.some(({ id }) => id === PARTY_BRIEF_COMMENT_FIELD.id) &&
      !resolved.fields.some(({ id }) => id === PARTY_BRIEF_COMMENT_FIELD.id)
      ? [...resolved.fields, PARTY_BRIEF_COMMENT_FIELD]
      : resolved.fields,
    applicableFieldIds: applicable.map((field) => field.id),
  }
}

export const validatePartyBriefForTransition = async ({ tenantId, order }) => {
  const template = await getPartyBriefTemplateForOrder({ tenantId, order })
  const missingFields = getPartyBriefMissingFields(
    order.eventBrief,
    template,
    order.servicesIds || []
  )
  return { ok: missingFields.length === 0, missingFields, template }
}

export const snapshotPartyBriefForClose = async ({ tenantId, order }) => {
  const template = await getPartyBriefTemplateForOrder({ tenantId, order })
  return {
    ...copyPartyBriefValues(order.eventBrief || {}),
    templateSnapshot: {
      title: template.title,
      orderTypeId: order.orderTypeId || null,
      revision: template.revision,
      fields: copyPartyBriefValues(template.fields),
      retiredFields: copyPartyBriefValues(template.retiredFields || []),
      applicableFieldIds: template.applicableFieldIds,
      applicabilityFrozen: true,
    },
  }
}

const normalizeFields = (fields) => {
  if (!Array.isArray(fields) || fields.length > 100)
    fail(400, 'partycrm_invalid_brief_fields', 'Допускается до 100 вопросов')
  const used = new Set()
  return fields.map((field) => {
    if (
      !field ||
      typeof field.id !== 'string' ||
      !/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(field.id) ||
      used.has(field.id)
    )
      fail(
        400,
        'partycrm_invalid_brief_field',
        'У каждого вопроса должен быть уникальный идентификатор'
      )
    used.add(field.id)
    const label = typeof field.label === 'string' ? field.label.trim() : ''
    if (
      !label ||
      label.length > 240 ||
      !Object.hasOwn(PARTY_BRIEF_FIELD_TYPES, field.type)
    )
      fail(
        400,
        'partycrm_invalid_brief_field',
        'Укажите название и тип вопроса'
      )
    const options = Array.isArray(field.options)
      ? [
          ...new Set(
            field.options
              .map((option) =>
                typeof option === 'string' ? option.trim() : ''
              )
              .filter(Boolean)
          ),
        ]
      : []
    if (
      field.type === 'select' &&
      (!options.length ||
        options.length > 50 ||
        options.some((option) => option.length > 200))
    )
      fail(
        400,
        'partycrm_invalid_brief_options',
        'Укажите от 1 до 50 вариантов ответа, каждый до 200 символов'
      )
    const legacyKey = field.legacyKey || null
    if (
      legacyKey &&
      !PARTY_LEGACY_BRIEF_FIELDS.some((entry) => entry.legacyKey === legacyKey)
    )
      fail(
        400,
        'partycrm_invalid_brief_binding',
        'Некорректная связь с прежним вопросом'
      )
    const rawServiceIds = field.serviceIds ?? []
    if (
      !Array.isArray(rawServiceIds) ||
      rawServiceIds.length > 200 ||
      rawServiceIds.some((id) => typeof id !== 'string' || !isValidObjectId(id))
    )
      fail(
        400,
        'partycrm_invalid_brief_services',
        'Выберите корректные услуги для вопроса'
      )
    const serviceIds = [
      ...new Set(rawServiceIds.map((id) => id.toLowerCase())),
    ].sort()
    return {
      id: field.id,
      label,
      type: field.type,
      ...(field.type === 'note' ? { content: typeof field.content === 'string' ? field.content.slice(0, 4000) : '' } : {}),
      options: field.type === 'select' ? options : [],
      legacyKey,
      required: field.type !== 'note' && field.required !== false,
      serviceIds,
    }
  })
}

export const planPartyBriefTemplateUpdate = (previous, body) => {
  const fields = normalizeFields(body.fields)
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title || title.length > 180)
    fail(
      400,
      'partycrm_invalid_brief_title',
      'Укажите название формы до 180 символов'
    )
  const previousById = new Map(
    [...(previous.retiredFields || []), ...(previous.fields || [])].map(
      (field) => [field.id, field]
    )
  )
  for (const field of fields) {
    const old = previousById.get(field.id)
    if (
      old &&
      (old.type !== field.type || (old.legacyKey || null) !== field.legacyKey)
    )
      fail(
        400,
        'partycrm_brief_field_type_changed',
        'Для нового типа создайте отдельный вопрос: прежние ответы должны сохранять свой смысл'
      )
  }
  const nextIds = new Set(fields.map((field) => field.id))
  const removed = (previous.fields || []).filter(
    (field) => !nextIds.has(field.id)
  )
  const retired = new Map(
    (previous.retiredFields || [])
      .filter((field) => !nextIds.has(field.id))
      .map((field) => [field.id, field])
  )
  for (const field of removed) {
    const choice = body.removedFieldPolicy?.[field.id]
    if (!['archive', 'keep'].includes(choice))
      fail(
        400,
        'partycrm_brief_removal_decision_required',
        `Выберите, оставить ли вопрос «${field.label}» или убрать с сохранением ответов`
      )
    if (choice === 'keep') fields.push(field)
    else
      retired.set(field.id, {
        ...field,
        retiredAtRevision: previous.revision + 1,
      })
  }
  return {
    title,
    fields,
    retiredFields: [...retired.values()],
    removedFields: removed.filter(
      (field) => body.removedFieldPolicy?.[field.id] === 'archive'
    ),
  }
}

export const publishPartyBriefTemplate = async ({ context, body, session = null }) => {
  if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0)
    fail(
      400,
      'partycrm_brief_revision_required',
      'Обновите форму перед сохранением'
    )
  const orderTypeId = body.orderTypeId || null
  if (orderTypeId) {
    const Types = await getPartyOrderTypeModel()
    if (!isValidObjectId(orderTypeId))
      fail(400, 'partycrm_order_type_invalid', 'Тип заказа не найден')
    const type = Types.exists({ _id: orderTypeId, tenantId: context.tenantId })
    if (session) type.session(session)
    if (!await type)
      fail(400, 'partycrm_order_type_invalid', 'Тип заказа не найден')
  }
  const previous = orderTypeId
    ? await getConfiguredPartyBriefTemplate(context.tenantId, orderTypeId, session) || {
        revision: 0,
        fields: [],
        retiredFields: [],
      }
    : await getPartyBriefTemplate(context.tenantId)
  if (previous.revision !== body.expectedRevision)
    fail(
      409,
      'partycrm_brief_revision_conflict',
      'Форма уже изменена. Обновите настройки.'
    )
  const plan = planPartyBriefTemplateUpdate(previous, body)
  const previousServiceIds = new Set(
    [...(previous.fields || []), ...(previous.retiredFields || [])]
      .flatMap((field) => field.serviceIds || [])
      .map(String)
  )
  const addedServiceIds = [
    ...new Set(plan.fields.flatMap((field) => field.serviceIds || [])),
  ].filter((id) => !previousServiceIds.has(id))
  if (addedServiceIds.length) {
    const Services = await getPartyServiceModel()
    const query = Services.find({
      tenantId: context.tenantId,
      _id: { $in: addedServiceIds },
    })
      .select('_id')
    if (session) query.session(session)
    const services = await query.lean()
    const found = new Set(services.map((service) => String(service._id)))
    if (addedServiceIds.some((id) => !found.has(id)))
      fail(
        400,
        'partycrm_invalid_brief_services',
        'Некоторые услуги недоступны в этой компании. Проверьте условия вопросов.'
      )
  }
  if (body.preview === true) {
    const Orders = await getPartyOrderModel()
    const openOrders = await Orders.find({
      tenantId: context.tenantId,
      orderTypeId,
      status: { $ne: 'closed' },
    })
      .select('_id eventBrief')
      .lean()
    return {
      ...plan,
      affectedOpenOrders: openOrders.length,
      archivedAnswerCount: openOrders.reduce(
        (sum, order) =>
          sum + getPartyArchivedBriefAnswers(order.eventBrief, plan).length,
        0
      ),
      previousRevision: previous.revision,
    }
  }
  const Templates = await getPartyBriefTemplateModel(orderTypeId)
  try {
    const data = {
      tenantId: context.tenantId,
      orderTypeId,
      title: plan.title,
      fields: plan.fields,
      retiredFields: plan.retiredFields,
      revision: previous.revision + 1,
      publishedByStaffId: isValidObjectId(context.staff?._id)
        ? context.staff._id
        : null,
    }
    const published = session
      ? (await Templates.create([data], { session }))[0]
      : await Templates.create(data)
    return published.toObject()
  } catch (error) {
    if (error?.code === 11000)
      fail(
        409,
        'partycrm_brief_revision_conflict',
        'Форма уже изменена. Обновите настройки.'
      )
    throw error
  }
}

export const partyBriefTemplateRoute =
  (handler, write = false) =>
  async (req) => {
    const { context, error } = await getPartyRequestContext({
      req,
      managementOnly: write,
      allowLocationOwner: !write,
      permissionAware: true,
    })
    if (error) return error
    try {
      if (
        write &&
        !canPartyAccess(context, { resource: 'brief.manage', action: 'edit' })
      )
        fail(403, 'partycrm_forbidden', 'Нет права изменять форму брифа')
      return NextResponse.json({
        success: true,
        data: await handler(req, context),
      })
    } catch (error) {
      return partyError(
        error.status || 500,
        error.status ? error.code : 'partycrm_brief_template_failed',
        error.status ? error.message : 'Не удалось получить форму брифа',
        error.status === 403 ? 'permission' : 'validation'
      )
    }
  }

const withoutServiceConditions = (fields) =>
  (fields || []).map(({ serviceIds: _serviceIds, ...field }) => field)

const maskBriefServiceConditions = (template, fields = template.fields) => ({
  ...template,
  fields: withoutServiceConditions(fields),
  retiredFields: withoutServiceConditions(template.retiredFields),
})

export const readPartyBriefTemplate = async (req, context) => {
  const params = new URL(req.url).searchParams
  const orderId = params.get('orderId')
  const orderTypeId = params.get('orderTypeId') || null
  const draftRequest = params.get('bookingDraft') === '1'
  if (draftRequest) {
    let order
    if (orderId) {
      if (!isValidObjectId(orderId))
        fail(400, 'partycrm_invalid_order_id', 'Некорректный заказ')
      const Orders = await getPartyOrderModel()
      order = await Orders.findOne({ _id: orderId, tenantId: context.tenantId }).lean()
      if (!order || !canPartyAccess(context, { resource: 'orders.eventBrief', order }))
        fail(404, 'partycrm_order_not_found', 'Заказ не найден')
      if (String(order.orderTypeId || '') !== String(orderTypeId || '') &&
          !canPartyAccess(context, { resource: 'orders.title', action: 'edit', order }))
        fail(403, 'partycrm_forbidden', 'Нет права менять тип заказа')
    } else if (!canPartyAccess(context, { resource: 'orders', action: 'create' }) ||
        !canPartyAccess(context, { resource: 'orders.eventBrief' })) {
      fail(403, 'partycrm_forbidden', 'Нет права просматривать бриф заявки')
    }

    if (orderTypeId) {
      const Types = await getPartyOrderTypeModel()
      if (!isValidObjectId(orderTypeId) || !await Types.exists({ _id: orderTypeId, tenantId: context.tenantId }))
        fail(404, 'partycrm_order_type_not_found', 'Тип заказа не найден')
    }
    const canReadServices = canPartyAccess(context, { resource: 'orders.servicesIds', order })
    if (order?.status === 'closed') {
      const template = await getPartyBriefTemplateForOrder({ tenantId: context.tenantId, order })
      return canReadServices ? template : maskBriefServiceConditions(template)
    }
    const template = await getPartyBookingBriefTemplate(context.tenantId, orderTypeId)
    return canReadServices
      ? template
      : maskBriefServiceConditions(template, getPartyApplicableBriefFields(template, order?.servicesIds))
  }
  if (!orderId) {
    if (!['owner', 'admin'].includes(context.role) && !(orderTypeId && canPartyAccess(context, { resource: 'orders', action: 'create' }) && canPartyAccess(context, { resource: 'orders.eventBrief' })))
      fail(403, 'partycrm_forbidden', 'Выберите доступный заказ')
    if (orderTypeId) {
      const Types = await getPartyOrderTypeModel()
      if (!isValidObjectId(orderTypeId) || !await Types.exists({ _id: orderTypeId, tenantId: context.tenantId })) fail(404, 'partycrm_order_type_not_found', 'Тип заказа не найден')
    }
    const template = await getPartyBriefTemplate(context.tenantId, orderTypeId)
    const canManage = canPartyAccess(context, {
      resource: 'brief.manage',
      action: 'edit',
    })
    const Services = canManage ? await getPartyServiceModel() : null
    const services = Services
      ? await Services.find({ tenantId: context.tenantId })
          .select('_id title status')
          .lean()
      : []
    return {
      ...template,
      canManage,
      serviceOptions: services.map((service) => ({
        _id: String(service._id),
        title: service.title || 'Услуга',
        status: service.status,
      })),
    }
  }
  if (!isValidObjectId(orderId))
    fail(400, 'partycrm_invalid_order_id', 'Некорректный заказ')
  const Orders = await getPartyOrderModel()
  const order = await Orders.findOne({
    _id: orderId,
    tenantId: context.tenantId,
  }).lean()
  if (
    !order ||
    !canPartyAccess(context, { resource: 'orders.eventBrief', order })
  )
    fail(404, 'partycrm_order_not_found', 'Заказ не найден')
  const template = await getPartyBriefTemplateForOrder({
    tenantId: context.tenantId,
    order,
  })
  if (canPartyAccess(context, { resource: 'orders.servicesIds', order }))
    return template
  return maskBriefServiceConditions(template)
}
