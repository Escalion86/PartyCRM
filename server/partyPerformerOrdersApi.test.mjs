import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { sanitizePartyOrderForPerformer } from '../helpers/partyPerformerOrders.js'
import { getPartyOrderPerformerContactIds } from '../helpers/partyOrderContacts.js'
import { buildPartyOrderAccessFilter, canPartyAccess } from '../helpers/partyRolePermissions.js'

const code = (await readFile(new URL('../app/api/party/performer/orders/route.js', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?from '[^']+'\r?\n/gm, '')
  .replace('export async function GET', 'async function GET')
const query = (value) => ({ sort() { return this }, select() { return this }, limit() { return this }, lean: async () => value })
const request = (search = '') => ({ url: `http://localhost/api/party/performer/orders${search}` })

test('performer GET hydrates customer and onsite within each tenant without querying payer or partner', async () => {
  const tenants = ['company-a', 'company-b']
  const filters = []
  const memberships = tenants.map((tenantId) => ({ tenantId, staffId: 'staff', role: 'performer', status: 'active', staff: { _id: 'staff', tenantId, role: 'performer', status: 'active' } }))
  const orders = tenants.map((tenantId) => ({
    _id: tenantId, tenantId, clientId: 'customer', assignedStaff: [{ staffId: 'staff' }],
    contactRoles: { onsiteClientId: 'onsite', partnerClientId: 'private-partner', payerClientId: 'private-payer', representAs: tenantId },
  }))
  const clients = tenants.flatMap((tenantId) => ['customer', 'onsite'].map((_id) => ({
    _id, tenantId, firstName: `${tenantId}-${_id}`, phone: `${tenantId}-phone`, internalNotes: 'secret',
  })))
  const emptyModel = async () => ({ find: () => query([]) })
  const deps = {
    NextResponse: { json: (body) => body },
    getPartyMembershipContext: async (options) => {
      assert.equal(options.excludeLocationOwners, true)
      return { sessionUser: { _id: 'user' }, memberships }
    },
    isValidObjectId: () => true,
    getPartyOrderModel: async () => ({ find: (filter) => ({ cast: () => filter }), aggregate: async ([{ $match: filter }]) => {
      assert.deepEqual(filter.$or.map((part) => ({ tenantId: part.tenantId, staffId: part.assignedStaff.$elemMatch.staffId })), tenants.map((tenantId) => ({ tenantId, staffId: 'staff' })))
      assert.ok(filter.$or.every((part) => part.$and), 'assignment scope must remain in every tenant branch')
      return orders
    } }),
    getPartyClientModel: async () => ({ find: (filter) => { filters.push(filter); return query(clients) } }),
    getPartyLocationModel: emptyModel, getPartyServiceModel: emptyModel, getPartyStaffModel: emptyModel,
    sanitizePartyOrderForPerformer,
    getPartyOrderPerformerContactIds, buildPartyOrderAccessFilter, canPartyAccess,
  }
  const GET = new Function(...Object.keys(deps), `${code}\nreturn GET`)(...Object.values(deps))
  const result = await GET(request())
  assert.deepEqual(filters[0].$or, tenants.flatMap((tenantId) => ['customer', 'onsite'].map((_id) => ({ _id, tenantId, status: { $ne: 'archived' } }))))
  assert.equal(result.data.length, 2)
  for (const [index, item] of result.data.entries()) {
    assert.equal(item.companyId, tenants[index])
    assert.equal(item.client.name, `${tenants[index]}-customer`)
    assert.equal(item.onsiteContact.name, `${tenants[index]}-onsite`)
    assert.deepEqual(Object.keys(item.onsiteContact), ['name', 'phone', 'email'])
    assert.equal(Object.hasOwn(item, 'contactRoles'), false)
  }
  assert.equal(JSON.stringify(result).includes('private-'), false)
  assert.equal(JSON.stringify(result).includes('secret'), false)
})

test('performer GET filters the same assignment before pagination and exposes a next page', async () => {
  const tenantId = 'company-a'
  const staffId = 'staff-a'
  const membership = { tenantId, staffId, role: 'performer', status: 'active', staff: { _id: staffId, tenantId, role: 'performer', status: 'active' } }
  const otherTenant = { ...membership, tenantId: 'company-b', staff: { ...membership.staff, tenantId: 'company-b' } }
  const orders = ['legacy-pending', 'pending'].map((_id) => ({ _id, tenantId, assignedStaff: [{ staffId }] }))
  const emptyModel = async () => ({ find: () => query([]) })
  const deps = {
    NextResponse: { json: (body) => body },
    getPartyMembershipContext: async () => ({ sessionUser: { _id: 'user' }, memberships: [membership, otherTenant] }),
    isValidObjectId: () => true,
    getPartyOrderModel: async () => ({ find: (filter) => ({ cast: () => filter }), aggregate: async (pipeline) => {
      assert.equal(pipeline[0].$match.$or.length, 1)
      const [branch] = pipeline[0].$match.$or
      assert.equal(branch.tenantId, tenantId)
      assert.deepEqual(branch.assignedStaff.$elemMatch, { staffId, confirmationStatus: { $in: ['pending', null, ''] } })
      assert.equal(pipeline[3].$sort.orderPhase, 1)
      assert.equal(pipeline[3].$sort.upcomingDate, 1)
      assert.equal(pipeline[3].$sort.eventDate, -1)
      assert.deepEqual(pipeline[4], { $skip: 1 })
      assert.deepEqual(pipeline[5], { $limit: 2 })
      return orders
    } }),
    getPartyClientModel: emptyModel, getPartyLocationModel: emptyModel, getPartyServiceModel: emptyModel, getPartyStaffModel: emptyModel,
    sanitizePartyOrderForPerformer, getPartyOrderPerformerContactIds, buildPartyOrderAccessFilter, canPartyAccess,
  }
  const GET = new Function(...Object.keys(deps), `${code}\nreturn GET`)(...Object.values(deps))
  const response = await GET(request('?companyId=company-a&confirmationStatus=pending&page=2&limit=1'))
  assert.deepEqual(response.data.map(({ _id }) => _id), ['legacy-pending'])
  assert.equal(response.nextPage, 3)
  assert.deepEqual(response.companies.map(({ companyId }) => companyId), ['company-a', 'company-b'])
})
