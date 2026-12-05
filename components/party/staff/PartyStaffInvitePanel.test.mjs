import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { createHookHost, nodes, textOf } from '../orders/partyOrderBoardTestHost.mjs'

const require = createRequire(import.meta.url)
const { transformSync } = require('next/dist/build/swc')
const source = await readFile(new URL('./PartyStaffInvitePanel.js', import.meta.url), 'utf8')
const { code } = transformSync(source, {
  filename: 'PartyStaffInvitePanel.js',
  jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } } },
  module: { type: 'commonjs' },
})
const active = { _id: 'existing-id', status: 'active' }

function panel(existing, confirm = () => true) {
  const calls = []
  const host = createHookHost(hooks => {
    const compiled = { exports: {} }
    const apiJson = async (url, options) => {
      const method = options.method || 'GET'
      calls.push({ method, url, headers: options.headers })
      assert.equal(url, '/api/party/staff/person/invite')
      assert.equal(options.headers['x-partycrm-company-id'], 'company')
      return { data: method === 'POST' ? { _id: 'new-id', status: 'active', inviteUrl: '/party/invite/demo' } : existing }
    }
    const dependencies = { react: hooks, '@helpers/apiClient': { apiJson } }
    new Function('require', 'module', 'exports', 'window', code)(
      key => dependencies[key] || require(key), compiled, compiled.exports, { confirm }
    )
    return compiled.exports.default
  }, { staffId: 'person', activeCompanyId: 'company' })
  const button = name => [...nodes(host.value)].find(node => node.type === 'button' && textOf(node) === name)
  const click = async name => {
    await button(name).props.onClick({ stopPropagation() {} })
    await host.flush()
  }
  return { calls, button, click }
}

test('one opening checks for an existing invitation and creates the first link even with a double click', async () => {
  const { calls, button } = panel(null)
  const open = button('Пригласить в систему').props.onClick
  const event = { stopPropagation() {} }
  await Promise.all([open(event), open(event)])
  assert.deepEqual(calls.map(call => call.method), ['GET', 'POST'])
  assert.ok(button('Скопировать ссылку'))
})

test('opening an active invite reads its status; only confirmed reissue replaces that invite', async () => {
  let confirmed = false
  const { calls, click, button } = panel(active, () => confirmed)
  await click('Пригласить в систему')
  await click('Скрыть приглашение')
  await click('Пригласить в систему')
  assert.equal(button('Скопировать ссылку'), undefined)
  await click('Перевыпустить ссылку')
  assert.deepEqual(calls.map(call => call.method), ['GET', 'GET'])
  confirmed = true
  await click('Перевыпустить ссылку')
  assert.deepEqual(calls.map(call => call.method), ['GET', 'GET', 'POST'])
  assert.equal(calls.at(-1).headers['x-replace-invite-id'], active._id)
  assert.ok(button('Скопировать ссылку'))
})

test('a revoked invitation stays revoked until the operator explicitly creates a new link', async () => {
  const { calls, click } = panel({ ...active, status: 'revoked' })
  await click('Пригласить в систему')
  assert.deepEqual(calls.map(call => call.method), ['GET'])
  await click('Создать новую ссылку')
  assert.deepEqual(calls.map(call => call.method), ['GET', 'GET', 'POST'])
})
