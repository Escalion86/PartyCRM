import { NextResponse } from 'next/server'
import {
  getPartyRequestContext,
  parseJsonBody,
  partyError,
  isValidObjectId,
} from '@server/partyApi'
import { canPartyAccess } from '@helpers/partyRolePermissions'
import {
  ensurePartyOrderTypes,
  getPartyOrderTypes,
  normalizePartyOrderTypeTitle,
} from '@server/partyOrderTypes'
import {
  getConfiguredPartyBriefTemplate,
  getPartyBriefTemplateModel,
  publishPartyBriefTemplate,
} from '@server/partyBriefTemplates'
import { getPartyInvitationTemplateModel } from '@server/partyInvitations'
import { getPartyServiceModel } from '@server/partyModels'

export const dynamic = 'force-dynamic'

const invalid = (message) =>
  Object.assign(new Error(message), {
    status: 400,
    code: 'partycrm_order_type_invalid',
  })

const canManageBrief = (context) =>
  canPartyAccess(context, { resource: 'brief.manage', action: 'edit' })

const failure = (cause) => {
  if (cause.code === 11000)
    return partyError(
      409,
      'partycrm_order_type_duplicate',
      'Такой тип заказа уже существует'
    )
  if (cause.code === 20)
    return partyError(
      503,
      'partycrm_order_type_storage_unavailable',
      'Сохранение типа вместе с брифом временно недоступно.'
    )
  return partyError(
    cause.status || 500,
    cause.status ? cause.code : 'partycrm_order_type_failed',
    cause.status ? cause.message : 'Не удалось обработать тип заказа',
    cause.status === 403 ? 'permission' : cause.status ? 'validation' : 'server'
  )
}

export async function GET(req) {
  const params = req.nextUrl.searchParams
  const editor = params.get('editor') === 'true'
  const { context, error } = await getPartyRequestContext({
    req,
    allowLocationOwner: !editor,
    managementOnly: editor,
  })
  if (error) return error
  const canRead = editor
    ? canPartyAccess(context, { resource: 'orders.title', action: 'edit' })
    : canPartyAccess(context, { resource: 'orders.title' }) ||
      canPartyAccess(context, { resource: 'services' })
  if (!canRead)
    return partyError(
      403,
      'partycrm_forbidden',
      'Нет доступа к типам заказов',
      'permission'
    )

  try {
    if (!editor) {
      const all =
        ['owner', 'admin'].includes(context.role) &&
        params.get('all') === 'true'
      return NextResponse.json({
        success: true,
        data: await getPartyOrderTypes(context, { all }),
      })
    }

    const id = params.get('id')
    if (id && !isValidObjectId(id))
      throw invalid('Выберите тип заказа из справочника')
    const tenantId = context.tenantId
    const mayEditBrief = canManageBrief(context)
    const [Types, Invitations, Services] = await Promise.all([
      id ? ensurePartyOrderTypes(context.company) : null,
      getPartyInvitationTemplateModel(),
      mayEditBrief ? getPartyServiceModel() : null,
    ])
    const [orderType, invitationTemplates, brief, services] = await Promise.all(
      [
        id ? Types.findOne({ tenantId, _id: id }).lean() : null,
        Invitations.find({ tenantId })
          .select('title')
          .sort({ title: 1 })
          .lean(),
        id && mayEditBrief
          ? getConfiguredPartyBriefTemplate(tenantId, id)
          : null,
        Services
          ? Services.find({ tenantId })
              .select('title status')
              .sort({ title: 1 })
              .lean()
          : [],
      ]
    )
    if (id && !orderType)
      return partyError(
        404,
        'partycrm_order_type_not_found',
        'Тип заказа не найден'
      )
    return NextResponse.json({
      success: true,
      data: {
        orderType,
        invitationTemplates,
        brief,
        services,
        canManageBrief: mayEditBrief,
      },
    })
  } catch (cause) {
    return failure(cause)
  }
}

const preparePatch = async ({ body, tenantId, create }) => {
  const allowed = new Set(
    create
      ? ['title', 'invitationTemplateId', 'brief']
      : [
          'id',
          'expectedRevision',
          'title',
          'active',
          'invitationTemplateId',
          'brief',
        ]
  )
  if (
    !Object.keys(body).length ||
    Object.keys(body).some((key) => !allowed.has(key))
  )
    throw invalid('Проверьте поля типа заказа')
  if (
    !create &&
    (typeof body.id !== 'string' ||
      !isValidObjectId(body.id) ||
      !Number.isSafeInteger(body.expectedRevision) ||
      body.expectedRevision < 0)
  )
    throw invalid('Обновите тип заказа и повторите изменение')

  const patch = {}
  if (create || body.title !== undefined) {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title || title.length > 180)
      throw invalid('Укажите название типа до 180 символов')
    patch.title = title
    patch.normalizedTitle = normalizePartyOrderTypeTitle(title)
  }
  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean')
      throw invalid('Проверьте состояние типа')
    patch.active = body.active
  }
  if (body.invitationTemplateId !== undefined) {
    const id = body.invitationTemplateId
    if (id !== null) {
      if (typeof id !== 'string' || !isValidObjectId(id))
        throw invalid('Выберите шаблон пригласительного')
      const Templates = await getPartyInvitationTemplateModel()
      if (!(await Templates.exists({ _id: id, tenantId })))
        throw invalid('Шаблон пригласительного не найден')
    }
    patch.invitationTemplateId = id
  }
  return patch
}

const save = (create) => async (req) => {
  const { context, error } = await getPartyRequestContext({
    req,
    managementOnly: true,
  })
  if (error) return error
  const tenantId = context.tenantId
  const body = await parseJsonBody(req)

  try {
    if (!canPartyAccess(context, { resource: 'orders.title', action: 'edit' }))
      return partyError(
        403,
        'partycrm_forbidden',
        'Нет права изменять типы заказов',
        'permission'
      )
    const brief = body.brief
    if (brief !== undefined) {
      if (!canManageBrief(context))
        return partyError(
          403,
          'partycrm_forbidden',
          'Нет права изменять форму брифа',
          'permission'
        )
      if (
        !brief ||
        Array.isArray(brief) ||
        typeof brief !== 'object' ||
        Object.keys(brief).some(
          (key) =>
            ![
              'title',
              'fields',
              'expectedRevision',
              'removedFieldPolicy',
            ].includes(key)
        )
      )
        throw invalid('Проверьте поля брифа')
    }

    const patch = await preparePatch({ body, tenantId, create })
    if (!Object.keys(patch).length && !brief) throw invalid('Укажите изменения')
    const Types = await ensurePartyOrderTypes(context.company)
    const write = async (session = null) => {
      let data
      if (create) {
        const values = { tenantId, ...patch }
        data = session
          ? (await Types.create([values], { session }))[0]
          : await Types.create(values)
      } else {
        data = await Types.findOneAndUpdate(
          { _id: body.id, tenantId, revision: body.expectedRevision },
          { $set: patch, $inc: { revision: 1 } },
          { returnDocument: 'after', runValidators: true, session }
        ).lean()
        if (!data)
          throw Object.assign(new Error('Тип уже изменён. Откройте редактор снова.'), {
            status: 409,
            code: 'partycrm_order_type_changed',
          })
      }

      if (brief)
        await publishPartyBriefTemplate({
          context,
          body: { ...brief, orderTypeId: String(data._id) },
          session,
        })
      return data
    }

    let data
    if (brief) {
      const Templates = await getPartyBriefTemplateModel(true)
      await Promise.all([Types.init(), Templates.init()])
      const session = await Types.db.startSession()
      try {
        data = await session.withTransaction(() => write(session))
      } finally {
        await session.endSession()
      }
    } else data = await write()
    return NextResponse.json(
      { success: true, data },
      { status: create ? 201 : 200 }
    )
  } catch (cause) {
    return failure(cause)
  }
}

export const POST = save(true)
export const PATCH = save(false)
