import {
  getPartyVkConversationModel, getPartyVkMessageModel,
  getPartyAvitoConversationModel, getPartyAvitoMessageModel,
  getPartyTelegramConversationModel, getPartyTelegramMessageModel,
  getPartyCallModel, getPartyClientModel,
} from './partyModels'
import { getPartyInboxStateModel } from './partyInboxModels'
import { partyInboxKey, resolvePartyInboxOrderId, resolvePartyInboxStatus } from '@helpers/partyInboxCore'
import { getPartyInboxSlaView } from '@helpers/partyInboxSla'
import { buildPartyInboxAllPipeline, buildPartyInboxOverduePipeline } from '@helpers/partyInboxQuery'

export const partyInboxSources = {
  vk: { source: getPartyVkConversationModel, messages: getPartyVkMessageModel },
  avito: { source: getPartyAvitoConversationModel, messages: getPartyAvitoMessageModel },
  telegram: { source: getPartyTelegramConversationModel, messages: getPartyTelegramMessageModel },
  novofon: { source: getPartyCallModel },
}

const loadIncomingTokens = async ({ definition, Source, tenantId, ids }) => {
  if (!definition.messages || !ids.length) return new Map()
  const Messages = await definition.messages()
  // Aggregations do not cast ObjectIds automatically.
  const typedTenantId = Source.schema.path('tenantId').cast(tenantId)
  const incoming = await Messages.aggregate([
    { $match: { tenantId: typedTenantId, conversationId: { $in: ids }, direction: 'incoming' } },
    { $sort: { sentAt: -1, _id: -1 } },
    { $group: { _id: '$conversationId', messageId: { $first: '$_id' } } },
  ])
  return new Map(incoming.map((message) => [String(message._id), String(message.messageId)]))
}

export const mapPartyInboxItem = ({ row, state, channel, tokens, now, resolvedIncomingToken }) => {
  const sourceId = String(row._id)
  const incomingToken = resolvedIncomingToken ?? (channel === 'novofon' ? (row.direction === 'incoming' ? sourceId : '') : tokens?.get(sourceId) || '')
  const sla = getPartyInboxSlaView(state, now)
  return {
    id: partyInboxKey(channel, sourceId), channel, sourceId,
    title: row.clientName || row.phone || `Диалог ${channel}`,
    preview: row.lastMessageText || row.aiSummary || (channel === 'novofon' ? 'Телефонный звонок' : ''),
    lastActivityAt: row.lastMessageAt || row.startedAt || row.createdAt,
    incomingToken,
    status: resolvePartyInboxStatus(state, incomingToken, row.direction),
    salesStage: state?.salesStage || 'new',
    lostReason: state?.lostReason || '',
    nextContactAt: state?.nextContactAt || null,
    assigneeStaffId: state?.assigneeStaffId ? String(state.assigneeStaffId) : '',
    proposedAssigneeStaffId: state?.proposedAssigneeStaffId ? String(state.proposedAssigneeStaffId) : '',
    handoffProposedAt: state?.handoffProposedAt || null,
    revision: Number(state?.revision || 0),
    responseDueAt: sla.responseDueAt,
    overdue: sla.overdue,
    overdueAt: state?.overdueAt || null,
    slaOpen: sla.slaOpen,
    clientId: String((state ? state.clientId : row.clientId || row.linkedClientId) || ''),
    orderId: resolvePartyInboxOrderId(state, row),
    sourceOrderId: resolvePartyInboxOrderId(null, row),
  }
}

export const loadPartyInboxOverdue = async ({ tenantId, channels, page = 0, salesStage = '', search = '', status = '', now = new Date() }) => {
  if (!channels.length) return { hasMore: false, items: [] }
  const [State, models, Clients] = await Promise.all([
    getPartyInboxStateModel(),
    Promise.all(channels.map(async (channel) => {
      const definition = partyInboxSources[channel]
      const [Source, Messages] = await Promise.all([definition.source(), search || status ? definition.messages?.() : undefined])
      return { channel, Source, Messages }
    })),
    search ? getPartyClientModel() : undefined,
  ])
  const states = await State.aggregate(buildPartyInboxOverduePipeline({
    tenantId: State.schema.path('tenantId').cast(tenantId),
    sources: models.map(({ channel, Source, Messages }) => ({ channel, collectionName: Source.collection.name, messagesCollectionName: Messages?.collection.name })),
    clientCollectionName: Clients?.collection.name, page, salesStage, search, status, now,
  }))
  const rows = states.slice(0, 100)
  const tokensByChannel = status ? null : new Map(await Promise.all(models.map(async ({ channel, Source }) => [channel, await loadIncomingTokens({
    definition: partyInboxSources[channel], Source, tenantId,
    ids: rows.filter((state) => state.channel === channel).map((state) => state.sourceId),
  })])))
  return {
    hasMore: states.length > 100,
    items: rows.map((state) => mapPartyInboxItem({ row: state.sourceRow, state, channel: state.channel, tokens: tokensByChannel?.get(state.channel), resolvedIncomingToken: state.inboxIncomingToken, now })),
  }
}

export const loadPartyInboxAll = async ({ tenantId, channels, cursor, page = 0, salesStage = '', search = '', status = '' }) => {
  if (!channels.length) return { hasMore: false, items: [], nextCursor: null }
  const [State, models, Clients] = await Promise.all([
    getPartyInboxStateModel(),
    Promise.all(channels.map(async (channel) => {
      const definition = partyInboxSources[channel]
      const [Source, Messages] = await Promise.all([definition.source(), search || status ? definition.messages?.() : undefined])
      return { channel, Source, Messages }
    })),
    search ? getPartyClientModel() : undefined,
  ])
  const { Source } = models[0]
  const filtered = Boolean(salesStage || search || status)
  const sources = await Source.aggregate(buildPartyInboxAllPipeline({
    tenantId: Source.schema.path('tenantId').cast(tenantId),
    sources: models.map(({ channel, Source: ChannelSource, Messages }) => ({ channel, collectionName: ChannelSource.collection.name, messagesCollectionName: Messages?.collection.name })),
    stateCollectionName: State.collection.name,
    clientCollectionName: Clients?.collection.name, salesStage, search, status, page,
    cursor: cursor && { ...cursor, sourceId: Source.schema.path('_id').cast(cursor.sourceId) },
  }))
  const hasMore = sources.length > 100
  const rows = sources.slice(0, 100)
  const channelRows = models.map((model) => ({
    ...model, ids: rows.filter((row) => row.inboxChannel === model.channel).map((row) => row._id),
  })).filter(({ ids }) => ids.length)
  const [states, tokenEntries] = await Promise.all([
    filtered ? rows.flatMap((row) => row.inboxState ? [row.inboxState] : []) : channelRows.length ? State.find({
      tenantId, $or: channelRows.map(({ channel, ids }) => ({ channel, sourceId: { $in: ids } })),
    }).lean() : [],
    status ? [] : Promise.all(channelRows.map(async ({ channel, Source: ChannelSource, ids }) => [channel, await loadIncomingTokens({
      definition: partyInboxSources[channel], Source: ChannelSource, tenantId, ids,
    })])),
  ])
  const statesById = new Map(states.map((state) => [partyInboxKey(state.channel, state.sourceId), state]))
  const tokensByChannel = new Map(tokenEntries)
  const last = rows.at(-1)
  return {
    hasMore,
    nextCursor: hasMore ? `${+last.inboxActivityAt}:${last.inboxChannel}:${last._id}` : null,
    items: rows.map((row) => mapPartyInboxItem({
      row, state: statesById.get(partyInboxKey(row.inboxChannel, row._id)), channel: row.inboxChannel,
      tokens: tokensByChannel.get(row.inboxChannel), resolvedIncomingToken: row.inboxIncomingToken,
    })),
  }
}
