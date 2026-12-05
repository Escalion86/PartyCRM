import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const readModule = async (path) => import(`data:text/javascript;base64,${Buffer.from(await readFile(new URL(path, root), 'utf8')).toString('base64')}`)
const { buildPartyInboxAllPipeline, buildPartyInboxOverduePipeline, parsePartyInboxCursor } = await readModule('helpers/partyInboxQuery.js')
const now = new Date('2026-09-13T10:00:00Z')
const date = (minutes) => new Date(+now + minutes * 60000)
const tenantId = 'company-a'
const channels = ['vk', 'avito', 'novofon']
const sources = channels.map((channel) => ({ channel, collectionName: channel }))
const field = (row, path) => path.split('.').reduce((value, key) => Array.isArray(value) && !/^\d+$/.test(key) ? value.map((item) => item[key]) : value?.[key], row)
const equal = (left, right) => left == null && right == null || (left instanceof Date && right instanceof Date ? +left === +right : left === right)

// A deliberately limited in-memory aggregation adapter. It executes the actual
// production pipelines against fixtures; it is not a real Mongo integration test.
function expr(value, row, vars = {}) {
  if (value instanceof Date || value == null) return value
  if (typeof value === 'string') return value.startsWith('$$') ? vars[value.slice(2)] : value.startsWith('$') ? field(row, value.slice(1)) : value
  if (Array.isArray(value)) return value.map((item) => expr(item, row, vars))
  if (typeof value !== 'object') return value
  const [op, input] = Object.entries(value)[0]
  if (op === '$regexMatch') return new RegExp(input.regex, input.options).test(expr(input.input, row, vars))
  if (op === '$convert') {
    const raw = expr(input.input, row, vars)
    if (raw == null) return input.onNull
    if (input.to === 'long') return BigInt(Math.trunc(raw))
    if (input.to === 'string') return typeof raw === 'number' && raw >= 1e10 ? raw.toExponential(4) : String(raw)
    const result = new Date(raw)
    return Number.isFinite(+result) ? result : input.onError
  }
  const args = expr(input, row, vars)
  switch (op) {
    case '$and': return args.every(Boolean)
    case '$eq': return equal(...args)
    case '$ne': return !equal(...args)
    case '$lt': return args[0] < args[1]
    case '$isNumber': return typeof args === 'number' || typeof args === 'bigint'
    case '$type': return args instanceof Date ? 'date' : typeof args
    case '$ifNull': return args[0] ?? args[1]
    case '$cond': return args[0] ? args[1] : args[2]
    case '$min': return args.reduce((left, right) => left < right ? left : right)
    case '$concat': return args.join('')
    case '$concatArrays': return args.flat()
    case '$arrayElemAt': return args[0][args[1]]
    case '$toString': return args == null ? null : String(args)
    default: throw new Error(`Unsupported expression ${op}`)
  }
}
function matches(row, filter, vars) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$expr') return expr(value, row, vars)
    if (key === '$or') return value.some((item) => matches(row, item, vars))
    if (key === '$and') return value.every((item) => matches(row, item, vars))
    const actual = field(row, key)
    if (value?.$regex !== undefined) return typeof actual === 'string' && new RegExp(value.$regex, value.$options).test(actual)
    if (value && typeof value === 'object' && !(value instanceof Date)) return Object.entries(value).every(([op, expected]) => {
      if (op === '$in') return expected.some((item) => equal(item, actual))
      if (op === '$ne') return !equal(actual, expected)
      if (op === '$lt') return actual < expected
      if (op === '$gt') return actual > expected
      if (op === '$gte') return actual >= expected
      if (op === '$type') return expected === 'date' && actual instanceof Date
      if (op === '$exists') return (actual !== undefined) === expected
      throw new Error(`Unsupported matcher ${op}`)
    })
    return equal(actual, value)
  })
}
function aggregate(input, pipeline, collections, vars = {}) {
  return pipeline.reduce((rows, stage) => {
    const [op, value] = Object.entries(stage)[0]
    if (op === '$match') return rows.filter((row) => matches(row, value, vars))
    if (op === '$sort') return [...rows].sort((a, b) => {
      for (const [key, direction] of Object.entries(value)) {
        const left = field(a, key), right = field(b, key)
        if (!equal(left, right)) return (left > right ? 1 : -1) * direction
      }
      return 0
    })
    if (op === '$skip') return rows.slice(value)
    if (op === '$limit') return rows.slice(0, value)
    if (op === '$unionWith') return [...rows, ...aggregate(collections[value.coll] || [], value.pipeline, collections, vars)]
    if (op === '$set') return rows.map((row) => ({ ...row, ...Object.fromEntries(Object.entries(value).map(([key, expression]) => [key, expr(expression, row, vars)])) }))
    if (op === '$unset') return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => ![value].flat().includes(key))))
    if (op === '$project') return rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => Object.values(value).includes(1) ? value[key] === 1 : value[key] !== 0)))
    if (op === '$lookup') return rows.map((row) => ({ ...row, [value.as]: aggregate(collections[value.from] || [], value.pipeline, collections, Object.fromEntries(Object.entries(value.let).map(([key, expression]) => [key, expr(expression, row, vars)]))) }))
    if (op === '$group') {
      const groups = new Map()
      for (const row of rows) {
        const id = expr(value._id, row, vars)
        if (!groups.has(id)) groups.set(id, { _id: id, ...Object.fromEntries(Object.entries(value).filter(([key]) => key !== '_id').map(([key, accumulator]) => {
          assert.deepEqual(Object.keys(accumulator), ['$first'])
          return [key, expr(accumulator.$first, row, vars)]
        })) })
      }
      return [...groups.values()]
    }
    throw new Error(`Unsupported stage ${op}`)
  }, input)
}

function fixtures() {
  const collections = { states: [], vk: [], avito: [], novofon: [], telegram: [] }
  function add(id, channel = 'vk', patch = {}, sourcePatch = {}) {
    const state = { _id: id, sourceId: id, tenantId, channel, status: 'needs_reply', ...patch }
    collections.states.push(state)
    collections[channel].push({ _id: id, tenantId, provider: 'novofon', lastMessageAt: date(0), startedAt: date(0), direction: 'incoming', ...sourcePatch })
    return state
  }
  return { collections, add }
}

test('overdue is global before pagination, preserves oldest, excludes foreign/orphan/unavailable sources', () => {
  const { collections, add } = fixtures()
  for (let i = 0; i < 160; i++) add(`fresh-${i}`, 'vk', { responseDueAt: date(10) })
  for (let i = 0; i < 105; i++) add(`due-${String(i).padStart(3, '0')}`, channels[i % 3], { responseDueAt: date(-200 + i) }, { lastMessageAt: date(-10000) })
  add('foreign-state', 'vk', { tenantId: 'company-b', responseDueAt: date(-500) })
  add('foreign-source', 'vk', { responseDueAt: date(-500) }, { tenantId: 'company-b' })
  add('different-provider', 'novofon', { responseDueAt: date(-500) }, { provider: 'other' })
  add('tariff-telegram', 'telegram', { responseDueAt: date(-500) })
  add('orphan', 'vk', { responseDueAt: date(-500) })
  collections.vk = collections.vk.filter((row) => row._id !== 'orphan')
  const run = (page) => aggregate(collections.states, buildPartyInboxOverduePipeline({ tenantId, sources, now, page }), collections)
  const first = run(0), second = run(1)
  assert.equal(first.length, 101)
  assert.equal(second.length, 5)
  assert.equal(first[0]._id, 'due-000')
  assert.equal(second[0]._id, 'due-100')
  assert.equal(new Set([...first.slice(0, 100), ...second].map((row) => row._id)).size, 105)
})

test('SLA remains overdue after dialogue resolution; follow-up closes; earliest real deadline wins', () => {
  const { collections, add } = fixtures()
  add('resolved-sla', 'vk', { status: 'resolved', responseDueAt: date(-20), nextContactAt: date(-30) })
  add('resolved-contact', 'vk', { status: 'resolved', nextContactAt: date(-40) })
  add('answered-sla', 'vk', { responseDueAt: date(-30), respondedAt: date(-10) })
  add('follow-up', 'avito', { status: 'follow_up', responseDueAt: date(-10), nextContactAt: date(-25) })
  add('invalid-sla', 'vk', { responseDueAt: 'old-invalid', nextContactAt: date(-15) })
  add('deadline-now', 'vk', { responseDueAt: now })
  add('legacy-no-deadline')
  const result = aggregate(collections.states, buildPartyInboxOverduePipeline({ tenantId, sources, now }), collections)
  assert.deepEqual(result.map((row) => [row._id, +row.overdueAt]), [['follow-up', +date(-25)], ['resolved-sla', +date(-20)], ['invalid-sla', +date(-15)]])
})

test('sales stage filters before page boundaries and counts state-less historical conversations as new', () => {
  const { collections, add } = fixtures()
  for (let i = 0; i < 140; i++) add(`proposal-${i}`, 'vk', { salesStage: 'proposal' })
  collections.vk.push({ _id: 'legacy-no-state', tenantId, lastMessageAt: date(-900) })
  add('legacy-state', 'vk', {}, { lastMessageAt: date(-1000) })
  add('old-won', 'vk', { salesStage: 'won' }, { lastMessageAt: date(-1100) })
  add('foreign-won', 'vk', { salesStage: 'won' }, { tenantId: 'company-b' })
  const run = (salesStage, page = 0) => aggregate(collections.vk, buildPartyInboxAllPipeline({ tenantId, sources: [sources[0]], stateCollectionName: 'states', salesStage, page }), collections)
  assert.deepEqual(run('new').map((row) => row._id), ['legacy-no-state', 'legacy-state'])
  assert.deepEqual(run('won').map((row) => row._id), ['old-won'])
  assert.equal(run('proposal').length, 101)
  assert.equal(run('proposal', 1).length, 40)
})

test('stage lookup isolates company and channel, and overdue stage applies before pagination', () => {
  const { collections, add } = fixtures()
  add('same-id', 'vk', { tenantId: 'company-b', salesStage: 'won' })
  collections.states.push({ _id: 'other-channel', sourceId: 'same-id', tenantId, channel: 'avito', salesStage: 'lost' })
  const result = aggregate(collections.vk, buildPartyInboxAllPipeline({ tenantId, sources: [sources[0]], stateCollectionName: 'states', salesStage: 'new' }), collections)
  assert.equal(result.length, 1)
  for (let i = 0; i < 130; i++) add(`ignored-${i}`, 'vk', { salesStage: 'new', responseDueAt: date(-200) })
  add('target', 'avito', { salesStage: 'won', responseDueAt: date(-10) })
  assert.deepEqual(aggregate(collections.states, buildPartyInboxOverduePipeline({ tenantId, sources, now, salesStage: 'won' }), collections).map((row) => row._id), ['target'])
})

const core = await readModule('helpers/partyInboxCore.js')
const sla = await import('../helpers/partyInboxSla.js')
const serviceCode = (await readFile(new URL('server/partyInbox.js', root), 'utf8')).replace(/^import[\s\S]*?from '[^']+'\r?\n/gm, '').replaceAll('export const ', 'const ')
function service(collections) {
  const casts = []
  const schema = { path: (name) => ({ cast: (value) => { casts.push({ name, value }); return value } }) }
  const model = (name) => ({
    schema, collection: { name },
    aggregate: async (pipeline) => aggregate(collections[name] || [], pipeline, collections),
    find: (filter) => {
      let rows = (collections[name] || []).filter((row) => matches(row, filter))
      const query = {
        select: () => query,
        sort: (spec) => { rows = aggregate(rows, [{ $sort: spec }], collections); return query },
        skip: (count) => { rows = rows.slice(count); return query },
        limit: (count) => { rows = rows.slice(0, count); return query },
        lean: async () => rows,
      }
      return query
    },
  })
  const deps = {
    getPartyVkConversationModel: async () => model('vk'), getPartyVkMessageModel: async () => model('vkMessages'),
    getPartyAvitoConversationModel: async () => model('avito'), getPartyAvitoMessageModel: async () => model('avitoMessages'),
    getPartyTelegramConversationModel: async () => model('telegram'), getPartyTelegramMessageModel: async () => model('telegramMessages'),
    getPartyCallModel: async () => model('novofon'), getPartyInboxStateModel: async () => model('states'), getPartyClientModel: async () => model('clients'),
    partyInboxKey: core.partyInboxKey, resolvePartyInboxOrderId: core.resolvePartyInboxOrderId, resolvePartyInboxStatus: core.resolvePartyInboxStatus,
    getPartyInboxSlaView: sla.getPartyInboxSlaView, buildPartyInboxAllPipeline, buildPartyInboxOverduePipeline,
  }
  return { ...new Function(...Object.keys(deps), `${serviceCode}\nreturn { loadPartyInboxAll, loadPartyInboxOverdue }`)(...Object.values(deps)), casts }
}

test('global loader maps stage and uses sentAt tokens consistently with detail saving', async () => {
  const { collections, add } = fixtures()
  add('conversation', 'vk', { salesStage: 'proposal', status: 'resolved', revision: 3, acknowledgedIncomingToken: 'latest-sent' })
  collections.vkMessages = [
    { _id: 'latest-sent', tenantId, conversationId: 'conversation', direction: 'incoming', sentAt: date(-1), createdAt: date(-2) },
    { _id: 'later-import', tenantId, conversationId: 'conversation', direction: 'incoming', sentAt: date(-5), createdAt: now },
    { _id: 'foreign-message', tenantId: 'company-b', conversationId: 'conversation', direction: 'incoming', sentAt: now },
  ]
  const loader = service(collections)
  for (const salesStage of ['', 'proposal']) {
    const result = await loader.loadPartyInboxAll({ tenantId, channels: ['vk'], salesStage })
    assert.equal(result.items.length, 1)
    assert.equal(result.items[0].incomingToken, 'latest-sent')
    assert.equal(result.items[0].status, 'resolved')
    assert.equal(result.items[0].salesStage, 'proposal')
    assert.equal(result.items[0].revision, 3)
  }
  assert.ok(loader.casts.length >= 3)
  assert.ok(loader.casts.every((cast) => cast.name === 'tenantId' && cast.value === tenantId))
})

test('mixed inbox pages are global and a cursor survives inserts ahead of its boundary', async () => {
  const { collections, add } = fixtures()
  const id = (number) => number.toString(16).padStart(24, '0')
  for (let index = 1; index <= 101; index++) add(id(index), 'vk')
  add(id(101), 'avito')
  add(id(102), 'novofon', {}, { lastMessageAt: null, startedAt: null, createdAt: date(-10) })
  add(id(103), 'vk', {}, { tenantId: 'company-b', lastMessageAt: date(100) })
  const query = { tenantId, channels }
  const loader = service(collections)
  const first = await loader.loadPartyInboxAll(query)

  assert.equal(first.items.length, 100)
  assert.equal(first.items[0].id, `avito:${id(101)}`)
  assert.equal(first.items.at(-1).id, `vk:${id(3)}`)
  assert.equal(first.hasMore, true)
  const expected = [`vk:${id(2)}`, `vk:${id(1)}`, `novofon:${id(102)}`]
  assert.deepEqual((await loader.loadPartyInboxAll({ ...query, page: 1 })).items.map((item) => item.id), expected)

  add(id(104), 'vk', {}, { lastMessageAt: date(1) })
  const second = await loader.loadPartyInboxAll({ ...query, cursor: parsePartyInboxCursor(first.nextCursor) })
  assert.deepEqual(second.items.map((item) => item.id), expected)
  assert.equal(second.hasMore, false)
  assert.equal(second.nextCursor, null)
  assert.equal(new Set([...first.items, ...second.items].map((item) => item.id)).size, 103)
})

test('real overdue loader returns 100 global mapped records and next page without duplicates', async () => {
  const { collections, add } = fixtures()
  for (let i = 0; i < 104; i++) add(`source-${String(i).padStart(3, '0')}`, channels[i % 3], { responseDueAt: date(-200 + i), salesStage: 'qualification' })
  const loader = service(collections)
  const first = await loader.loadPartyInboxOverdue({ tenantId, channels, now })
  const second = await loader.loadPartyInboxOverdue({ tenantId, channels, page: 1, now })
  assert.equal(first.items.length, 100)
  assert.equal(first.hasMore, true)
  assert.equal(second.items.length, 4)
  assert.equal(second.hasMore, false)
  assert.equal(new Set([...first.items, ...second.items].map((row) => row.id)).size, 104)
  assert.ok(first.items.every((row) => row.overdue && row.salesStage === 'qualification'))
  assert.equal(+first.items[0].overdueAt, +date(-200))
  assert.deepEqual(await loader.loadPartyInboxOverdue({ tenantId, channels: [], now }), { hasMore: false, items: [] })
})

test('search finds historic messages and linked clients before pagination and keeps tenant and channel boundaries', async () => {
  const { collections, add } = fixtures()
  for (let i = 0; i < 110; i++) add(`newer-${i}`, 'vk', { salesStage: 'proposal' })
  add('old-match', 'vk', { salesStage: 'proposal' }, { lastMessageAt: date(-10), lastMessageText: 'Другой текст' })
  add('foreign-source', 'vk', { salesStage: 'proposal' }, { tenantId: 'company-b', clientName: 'Квест (дети)' })
  add('foreign-message', 'vk', { salesStage: 'proposal' })
  add('foreign-client', 'vk', { salesStage: 'proposal', clientId: 'foreign-client' })
  add('other-stage', 'vk', { salesStage: 'lost' }, { clientName: 'Квест (дети)' })
  add('linked-client', 'vk', { salesStage: 'proposal', clientId: 'linked-client' })
  collections.vk.push({ _id: 'legacy-match', tenantId, clientName: 'Квест (дети)', lastMessageAt: date(-25) })
  collections.vkMessages = [
    { _id: 'older-message', tenantId, conversationId: 'old-match', text: 'Квест (дети)', sentAt: date(-15) },
    { _id: 'foreign-hit', tenantId: 'company-b', conversationId: 'foreign-message', text: 'Квест (дети)', sentAt: date(-15) },
  ]
  collections.clients = [
    { _id: 'linked-client', tenantId, firstName: 'Анна', secondName: 'Петрова', phone: '+7 (900) 100-11-22' },
    { _id: 'foreign-client', tenantId: 'company-b', firstName: 'Квест (дети)', phone: '+7 (900) 100-11-22' },
  ]
  const loader = service(collections)
  const query = { tenantId, channels: ['vk'], salesStage: 'proposal' }
  for (const [search, sourceId] of [['квест (дети)', 'old-match'], ['Анна Петрова', 'linked-client'], ['Петрова Анна', 'linked-client'], ['89001001122', 'linked-client']]) {
    const result = await loader.loadPartyInboxAll({ ...query, search })
    assert.deepEqual(result.items.map((row) => row.sourceId), [sourceId])
    assert.equal(result.hasMore, false)
  }
  assert.deepEqual((await loader.loadPartyInboxAll({ ...query, salesStage: 'new', search: 'квест (дети)' })).items.map((row) => row.sourceId), ['legacy-match'])
  assert.deepEqual((await loader.loadPartyInboxAll({ ...query, search: '.*' })).items, [])
})

test('overdue and status filters use saved deadlines and the latest incoming message before pagination', async () => {
  const { collections, add } = fixtures()
  for (let i = 0; i < 110; i++) add(`ignored-${i}`, 'vk', { status: 'resolved', responseDueAt: date(-200) })
  add('reopened', 'vk', { status: 'resolved', responseDueAt: date(-100), acknowledgedIncomingToken: 'old-message' })
  add('confirmed', 'vk', { status: 'resolved', responseDueAt: date(-90), acknowledgedIncomingToken: 'confirmed-message' })
  add('call', 'novofon', { status: 'follow_up', nextContactAt: date(-50), acknowledgedIncomingToken: 'call' }, { transcript: 'Согласовали ведущего', linkedOrderId: 'call-order' })
  collections.vkMessages = [
    { _id: 'new-message', tenantId, conversationId: 'reopened', direction: 'incoming', text: 'Согласовали ведущего', sentAt: date(-10) },
    { _id: 'old-message', tenantId, conversationId: 'reopened', direction: 'incoming', text: 'Согласовали ведущего', sentAt: date(-20) },
    { _id: 'confirmed-message', tenantId, conversationId: 'confirmed', direction: 'incoming', text: 'Согласовали ведущего', sentAt: date(-30) },
  ]
  const loader = service(collections)
  const query = { tenantId, channels, now, search: 'ведущего' }
  const reopened = await loader.loadPartyInboxOverdue({ ...query, status: 'needs_reply' })
  assert.deepEqual(reopened.items.map((row) => [row.sourceId, row.status, row.incomingToken]), [['reopened', 'needs_reply', 'new-message']])
  const call = await loader.loadPartyInboxOverdue({ ...query, status: 'follow_up' })
  assert.deepEqual(call.items.map((row) => [row.sourceId, row.status, row.orderId]), [['call', 'follow_up', 'call-order']])
  assert.deepEqual((await loader.loadPartyInboxAll({ tenantId, channels: ['vk'], status: 'needs_reply' })).items.map((row) => row.sourceId), ['reopened'])
})

const routeCode = (await readFile(new URL('app/api/party/inbox/route.js', root), 'utf8')).replace(/^import[\s\S]*?from '[^']+'\r?\n/gm, '').replace('export const dynamic', 'const dynamic').replace('export async function GET', 'async function GET')
function listRoute({ denied = false, telegramAllowed = false } = {}) {
  const calls = []
  const optionsModel = { find: (filter) => { assert.equal(filter.tenantId, tenantId); const query = { select: () => query, sort: () => query, limit: () => query, lean: async () => [] }; return query } }
  const deps = {
    NextResponse: { json: (body, options) => ({ body, status: options?.status || 200, headers: options?.headers }) },
    getPartyRequestContext: async ({ managementOnly }) => { assert.equal(managementOnly, true); return denied ? { error: { status: 403 } } : { context: { tenantId } } },
    partyError: (status, code) => ({ status, code }),
    getPartyCompanyTariffAccessState: async () => ({ access: { allowTelegramIntegration: telegramAllowed } }),
    loadPartyInboxOverdue: async (args) => { calls.push({ scope: 'overdue', ...args }); return { items: [{ id: 'oldest' }], hasMore: true } },
    loadPartyInboxAll: async (args) => { calls.push({ scope: 'all', ...args }); return { items: [], hasMore: false, nextCursor: null } },
    getPartyClientModel: async () => optionsModel, getPartyOrderModel: async () => optionsModel, getPartyStaffModel: async () => optionsModel,
    PARTY_INBOX_CHANNELS: core.PARTY_INBOX_CHANNELS, PARTY_INBOX_SALES_STAGES: core.PARTY_INBOX_SALES_STAGES, PARTY_INBOX_STATUSES: core.PARTY_INBOX_STATUSES,
    parsePartyInboxCursor,
  }
  const GET = new Function(...Object.keys(deps), `${routeCode}\nreturn GET`)(...Object.values(deps))
  return { calls, get: (search = '') => GET({ url: `http://localhost/api/party/inbox?${search}` }) }
}

test('list GET validates query and authorization before the global loader', async () => {
  const denied = listRoute({ denied: true })
  assert.equal((await denied.get()).status, 403)
  assert.equal(denied.calls.length, 0)
  const route = listRoute()
  for (const search of ['page=-1', 'page=1.5', 'scope=unknown', 'salesStage=__proto__', 'cursor=junk']) assert.equal((await route.get(search)).status, 400)
  assert.equal(route.calls.length, 0)
  const result = await route.get('scope=all&salesStage=proposal&page=2')
  assert.equal(result.status, 200)
  assert.deepEqual(route.calls, [{ scope: 'all', tenantId, channels, cursor: null, page: 2, salesStage: 'proposal', search: '', status: '' }])
  assert.equal(result.body.data.options, null)
})

test('list GET overdue uses one global loader with tariff channels and keeps first-page options', async () => {
  const route = listRoute({ telegramAllowed: true })
  const result = await route.get('scope=overdue&salesStage=lost')
  assert.equal(route.calls.length, 1)
  assert.deepEqual(route.calls[0], { scope: 'overdue', tenantId, channels: ['vk', 'avito', 'telegram', 'novofon'], page: 0, salesStage: 'lost', search: '', status: '' })
  assert.deepEqual(result.body.data.items, [{ id: 'oldest' }])
  assert.equal(result.body.data.hasMore, true)
  assert.equal(result.body.data.scope, 'overdue')
  assert.ok(result.body.data.options)
  assert.equal(result.headers['Cache-Control'], 'private, no-store')
})

test('list GET validates and forwards search, channel and status before pagination without enabling an unavailable channel', async () => {
  const route = listRoute()
  for (const query of ['channel=invalid', 'status=__proto__', 'q=' + 'a'.repeat(121), 'q=%00']) {
    assert.equal((await route.get(query)).status, 400)
  }
  assert.equal(route.calls.length, 0)
  const result = await route.get('channel=avito&status=follow_up&q=%20текст%20&page=2')
  assert.equal(result.status, 200)
  assert.deepEqual(route.calls, [{ scope: 'all', tenantId, channels: ['avito'], cursor: null, status: 'follow_up', search: 'текст', page: 2, salesStage: '' }])
  assert.deepEqual(result.body.data.channels, channels)
  assert.equal((await route.get('channel=telegram')).status, 200)
  assert.deepEqual(route.calls[1].channels, [])
})

test('list GET accepts an activity cursor and can omit legacy client and order previews', async () => {
  const route = listRoute()
  const cursor = `${+now}:avito:${'a'.repeat(24)}`
  assert.equal((await route.get(`scope=overdue&cursor=${cursor}`)).status, 400)
  const next = await route.get(`scope=all&cursor=${cursor}`)
  assert.deepEqual(route.calls[0].cursor, { date: now, channel: 'avito', sourceId: 'a'.repeat(24) })
  assert.equal(next.body.data.options, null)
  const start = await route.get('options=staff')
  assert.deepEqual(start.body.data.options, { staff: [] })
  assert.deepEqual((await route.get()).body.data.options, { staff: [], clients: [], orders: [], truncated: false })
})

const referencesCode = (await readFile(new URL('app/api/party/inbox/references/route.js', root), 'utf8')).replace(/^import[\s\S]*?from '[^']+'\r?\n/gm, '').replace('export const dynamic', 'const dynamic').replace('export async function GET', 'async function GET')
const workingScheduleCode = (await readFile(new URL('helpers/partyWorkingSchedule.js', root), 'utf8')).replace(/^import[\s\S]*?from '[^']+'\r?\n/gm, '').replaceAll('export const ', 'const ')
const partyDateAtTime = new Function(`${workingScheduleCode}\nreturn partyDateAtTime`)()

function referencesRoute({ clients = [], orders = [], denied = false } = {}) {
  const calls = []
  const model = (collection) => {
    const find = (filter, one = false) => {
      assert.equal(filter.tenantId, tenantId)
      calls.push(filter)
      let rows = collection.filter((row) => matches(row, filter))
      const query = {
        select: () => query,
        sort: (spec) => { rows = aggregate(rows, [{ $sort: spec }], {}); return query },
        limit: (count) => { rows = rows.slice(0, count); return query },
        lean: async () => one ? rows[0] : rows,
      }
      return query
    }
    return { find, findOne: (filter) => find(filter, true) }
  }
  const deps = {
    NextResponse: { json: (body, options) => ({ body, status: options?.status || 200, headers: options?.headers }) },
    getPartyRequestContext: async ({ managementOnly }) => {
      assert.equal(managementOnly, true)
      return denied ? { error: { status: 403 } } : { context: { tenantId, company: { settings: { timeZone: 'Asia/Krasnoyarsk' } } } }
    },
    partyError: (status, code) => ({ status, code }),
    isValidObjectId: (id) => /^[a-f\d]{24}$/i.test(id),
    getPartyClientModel: async () => model(clients), getPartyOrderModel: async () => model(orders), partyDateAtTime,
  }
  const GET = new Function(...Object.keys(deps), `${referencesCode}\nreturn GET`)(...Object.values(deps))
  return { calls, get: (params) => GET({ url: `http://localhost/api/party/inbox/references?${new URLSearchParams(params)}` }) }
}

test('inbox reference search finds clients beyond legacy previews and scopes selected records to the company', async () => {
  const id = 'a'.repeat(24)
  const foreignId = 'b'.repeat(24)
  const client = { _id: id, tenantId, firstName: 'Юлия', secondName: 'Соколова', phone: 79001001122, email: 'demo@example.invalid' }
  const clients = [
    ...Array.from({ length: 510 }, (_, index) => ({ _id: `other-${index}`, tenantId, firstName: 'Анна' })), client,
    { ...client, _id: foreignId, tenantId: 'company-b' },
  ]
  const route = referencesRoute({ clients })
  const initial = await route.get({ type: 'client', q: '' })
  assert.equal(initial.body.data.items.length, 20)
  assert.equal(initial.body.data.hasMore, true)
  for (const q of ['Соколова Юлия', '8 (900) 100-11-22', 'demo@example.invalid']) {
    const result = await route.get({ type: 'client', q, id: foreignId })
    assert.deepEqual(result.body.data.items.map((item) => item.id), [id])
    assert.equal(result.body.data.selected, null)
  }
  const retained = await referencesRoute({ clients: [{ ...client, status: 'archived' }] }).get({ type: 'client', q: 'Юлия', id })
  assert.deepEqual(retained.body.data.items, [])
  assert.equal(retained.body.data.selected.id, id)
})

test('inbox order search matches title and company-local day, and validates before database access', async () => {
  const denied = referencesRoute({ denied: true })
  assert.equal((await denied.get({ type: 'order', q: 'Заказ' })).status, 403)
  assert.equal(denied.calls.length, 0)
  const orders = [
    { _id: 'target', tenantId, title: 'Праздник (вечер)', eventDate: new Date('2026-12-04T18:00:00.000Z') },
    { _id: 'before', tenantId, title: 'Другой заказ', eventDate: new Date('2026-12-04T16:59:00.000Z') },
    { _id: 'foreign', tenantId: 'company-b', title: 'Праздник (вечер)', eventDate: new Date('2026-12-04T18:00:00.000Z') },
  ]
  const route = referencesRoute({ orders })
  assert.equal((await route.get({ type: 'staff' })).status, 400)
  assert.equal((await route.get({ type: 'order', id: 'foreign', q: 'Заказ' })).status, 400)
  assert.equal(route.calls.length, 0)
  for (const q of ['Праздник (вечер)', '05.12.2026', '2026-12-05']) {
    assert.deepEqual((await route.get({ type: 'order', q })).body.data.items.map((item) => item.id), ['target'])
  }
  assert.deepEqual((await route.get({ type: 'order', q: '.*' })).body.data.items, [])
})
