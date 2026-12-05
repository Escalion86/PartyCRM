import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const route = await readFile(new URL('../app/api/party/auth/phone/verify/check/route.js', import.meta.url), 'utf8')
const source = route.slice(route.indexOf('const isExpired')).replace('export const POST', 'const POST')
const sendRoute = await readFile(new URL('../app/api/party/auth/phone/verify/sms/send/route.js', import.meta.url), 'utf8')
const sendSource = sendRoute.slice(sendRoute.indexOf('const isCooldownActive')).replace('export const POST', 'const POST')
const phone = '79990000001'
const callId = 42

function fixture(overrides = {}, deliver = async () => ({ ok: true })) {
  const record = {
    _id: 'challenge', phone, callId, flow: 'register', expiresAt: new Date(Date.now() + 60000),
    smsSentAt: new Date(), smsSendNum: 1, code: '4321', confirmed: false, tryNum: 0, ...overrides,
  }
  const matches = (query) => Object.entries(query).every(([key, value]) => {
    if (value?.$gt) return record[key] > value.$gt
    if (value?.$lt) return record[key] < value.$lt
    return record[key] === value
  })
  const model = {
    findOne: (query) => {
      const read = async () => matches(query) ? { ...record } : null
      return { select: () => ({ lean: read }), then: (...args) => read().then(...args) }
    },
    exists: async (query) => matches(query),
    updateOne: async (query, patch) => {
      if (!matches(query)) return { modifiedCount: 0 }
      for (const [field, delta] of Object.entries(patch.$inc || {})) record[field] += delta
      Object.assign(record, patch.$set)
      return { modifiedCount: 1 }
    },
  }
  const deps = {
    NextResponse: Response, dbConnect: async () => {}, PhoneConfirms: model,
    isValidNormalizedPhone: () => true, normalizePhone: String,
    safeApiError: (code, message) => ({ success: false, error: { code, message } }),
    verifyConfig: { maxSmsCheckTries: 3, maxSmsSends: 4, smsCooldownSec: 30 },
    validateFlow: (flow) => flow === 'register', generateSmsCode: () => '7654',
    getExpiresAt: () => new Date(Date.now() + 60000), sendSmsCode: deliver,
    findPartyUserByPhone: async () => null,
    telefonipCheckCall: () => assert.fail('SMS проверяется без запроса к провайдеру звонков'),
  }
  const post = new Function(...Object.keys(deps), source + '\nreturn POST')(...Object.values(deps))
  const submit = (code, options = {}) => post({ json: async () => ({ phone, callId, code, ...options }) })
  const send = new Function(...Object.keys(deps), sendSource + '\nreturn POST')(...Object.values(deps))
  const resend = () => send({ json: async () => ({ phone, callId, flow: 'register' }) })
  return { record, submit, resend }
}

test('PartyCRM confirms only the current registration SMS and clears the used code', async () => {
  const { record, submit } = fixture()
  assert.equal((await submit('4321', { callId: 99 })).status, 410)
  assert.equal((await submit('1234')).status, 400)
  assert.equal(record.tryNum, 1)
  const result = await submit('4321')
  assert.equal((await result.json()).data.confirmed, true)
  assert.equal(record.code, '')
  assert.equal(record.confirmed, true)
})

test('PartyCRM rejects expired SMS, another flow and exhausted verification attempts', async () => {
  for (const overrides of [{ expiresAt: new Date(0) }, { flow: 'recovery' }]) {
    const { record, submit } = fixture(overrides)
    assert.equal((await submit('4321')).status, 410)
    assert.equal(record.confirmed, false)
  }
  const { record, submit } = fixture()
  await Promise.all(['1234', '2222', '3333', '4444'].map((code) => submit(code)))
  assert.equal(record.tryNum, 3)
  assert.equal((await submit('4321')).status, 429)
  assert.equal(record.confirmed, false)
})

test('PartyCRM resends one code and keeps the previous challenge if delivery fails', async () => {
  const { record, submit, resend } = fixture({ smsSentAt: new Date(0), tryNum: 3 })
  assert.equal((await resend()).status, 200)
  assert.equal(record.smsSendNum, 2)
  assert.equal(record.tryNum, 0)
  assert.equal((await resend()).status, 429)
  assert.equal((await submit('4321')).status, 400)
  assert.equal((await submit('7654')).status, 200)

  const failed = fixture({ smsSentAt: new Date(0) }, async () => { throw Error('provider offline') })
  assert.equal((await failed.resend()).status, 503)
  assert.equal(failed.record.smsSendNum, 1)
  assert.equal((await failed.submit('4321')).status, 200)
})
