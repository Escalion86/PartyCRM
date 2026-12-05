import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import * as registration from './partyRegistrationAttempt.js'

const readRoute = async (path) => (await readFile(new URL(`../app/api/party/auth/${path}/route.js`, import.meta.url), 'utf8'))
  .trimStart()
  .replace(/^import[\s\S]*?from '[^']+'\r?\n/gm, '')
  .replace(/^export /gm, '')

const [startSource, checkSource, registerSource] = await Promise.all([
  readRoute('phone/verify/start'),
  readRoute('phone/verify/check'),
  readRoute('register'),
])

const phone = '79990000001'
const registrationBody = {
  phone,
  password: 'synthetic-password',
  consentTerms: true,
  consentPrivacyPolicy: true,
  consentPersonalData: true,
}

function fixture({ beforeHash, beforeCreate } = {}) {
  let record = null
  let callId = 0
  let usersCreated = 0
  const matches = (query) => record && Object.entries(query).every(([key, value]) => {
    if (value?.$gt) return record[key] > value.$gt
    if (value?.$lt) return record[key] < value.$lt
    return record[key] === value
  })
  const update = (patch) => Object.assign(record, patch.$set)
  const model = {
    findOne: (query) => {
      const read = async () => matches(query) ? { ...record } : null
      return { select: () => ({ lean: read }), then: (...args) => read().then(...args) }
    },
    findOneAndUpdate: async (query, patch, options) => {
      if (!matches(query)) {
        if (!options.upsert) return null
        record = { _id: 'challenge' }
      }
      return update(patch)
    },
    exists: async (query) => matches(query),
    updateOne: async (query, patch) => {
      if (!matches(query)) return { modifiedCount: 0 }
      update(patch)
      return { modifiedCount: 1 }
    },
  }
  const deps = {
    ...registration,
    NextResponse: { json: (body, { status = 200 } = {}) => {
      const cookieWrites = []
      return { body, status, cookieWrites, cookies: { set: (...args) => cookieWrites.push(args) } }
    } },
    dbConnect: async () => {}, PhoneConfirms: model,
    normalizePhone: String, isValidNormalizedPhone: () => true,
    validateFlow: (flow) => ['register', 'recovery'].includes(flow),
    getExpiresAt: () => new Date(Date.now() + 60000),
    findPartyUserByPhone: async () => null,
    telefonipStartCall: async () => ({ ok: true, data: { id: ++callId } }),
    telefonipCheckCall: async () => ({ ok: true, data: { status: 'ok', authPhone: phone } }),
    safeApiError: (code, message) => ({ success: false, error: { code, message } }),
    verifyConfig: { startCooldownSec: 0, ttlMin: 1, checkCooldownSec: 0, maxSmsCheckTries: 3 },
    getPartyUserModel: async () => ({
      findOne: () => ({ lean: async () => null }),
      create: async (payload) => {
        await beforeCreate?.()
        usersCreated += 1
        return { ...payload, _id: 'new-user' }
      },
    }),
    PARTY_WORKSPACE_TYPES: { COMPANY: 'company', PERFORMER: 'performer' },
    normalizePartyPhone: String, normalizePartyEmail: () => '',
    normalizePartyInterfaceRoles: () => ['performer'],
    hashPartyPassword: async () => {
      await beforeHash?.()
      return 'synthetic-password-hash'
    },
    setPartySessionCookie: (response) => response,
  }
  const load = (source) => new Function(...Object.keys(deps), `${source}\nreturn POST`)(...Object.values(deps))
  const start = load(startSource)
  const check = load(checkSource)
  const register = load(registerSource)

  return {
    async start() {
      const response = await start({ json: async () => ({ phone, flow: 'register' }) })
      assert.equal(response.status, 200)
      const [[name, token, options]] = response.cookieWrites
      assert.equal(options.httpOnly, true)
      assert.equal(options.sameSite, 'lax')
      assert.equal(options.path, '/api/party/auth/register')
      assert.equal(JSON.stringify(response.body).includes(token), false)
      assert.equal(record.registrationAttemptHash === token, false)
      assert.equal(record.registrationAttemptHash === registration.hashPartyRegistrationToken(token), true)
      return { name, token, callId: response.body.data.id }
    },
    async confirm(attempt, method) {
      const sms = method === 'sms' ? { code: '4321' } : {}
      if (method === 'sms') Object.assign(record, { code: sms.code, smsSentAt: new Date() })
      const response = await check({ json: async () => ({ phone, callId: attempt.callId, ...sms }) })
      assert.equal(response.status, 200)
      assert.equal(response.body.data.confirmed, true)
    },
    register: (attempt) => register({
      json: async () => registrationBody,
      cookies: { get: (name) => attempt?.name === name ? { value: attempt.token } : undefined },
    }),
    expire: () => { record.expiresAt = new Date(0) },
    usersCreated: () => usersCreated,
  }
}

for (const method of ['call', 'sms']) {
  test(`PartyCRM completes ${method} registration only in the browser that started confirmation`, async () => {
    const app = fixture()
    const attempt = await app.start()
    assert.equal((await app.register(attempt)).status, 403)
    await app.confirm(attempt, method)
    assert.equal((await app.register()).status, 403)
    assert.equal((await app.register({ ...attempt, token: registration.createPartyRegistrationToken() })).status, 403)
    const response = await app.register(attempt)
    assert.equal(response.status, 201)
    const [[name, value, options]] = response.cookieWrites
    assert.equal(name, attempt.name)
    assert.equal(value, '')
    assert.equal(options.maxAge, 0)
    assert.equal(options.path, '/api/party/auth/register')
    assert.equal((await app.register(attempt)).status, 403)
    assert.equal(app.usersCreated(), 1)
  })
}

test('PartyCRM rejects a replaced attempt during registration and an expired current attempt', async () => {
  let current
  const app = fixture({ beforeHash: async () => {
    current = await app.start()
    await app.confirm(current, 'call')
  } })
  const previous = await app.start()
  await app.confirm(previous, 'call')
  assert.equal((await app.register(previous)).status, 403)
  assert.equal(previous.token === current.token, false)
  app.expire()
  assert.equal((await app.register(current)).status, 403)
  assert.equal(app.usersCreated(), 0)
})

test('PartyCRM permits retry after a transient write failure and accepts only one concurrent claim', async () => {
  let writes = 0
  const app = fixture({ beforeCreate: async () => {
    if (writes++ === 0) throw new Error('test write failure')
  } })
  const attempt = await app.start()
  await app.confirm(attempt, 'call')
  await assert.rejects(() => app.register(attempt), /test write failure/)
  const results = await Promise.all([app.register(attempt), app.register(attempt)])
  assert.deepEqual(results.map(({ status }) => status).sort(), [201, 403])
  assert.equal(app.usersCreated(), 1)
})
