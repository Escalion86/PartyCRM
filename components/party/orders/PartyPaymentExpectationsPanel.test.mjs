import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import {
  PARTY_EXPECTATION_STATUSES,
  partyExpectationLabel,
} from '../../../helpers/partyPaymentExpectations.js'
import { formatPartyLocalDateTime, parsePartyLocalDateTime } from '../../../helpers/partyWorkingSchedule.js'
import { createHookHost, nodes, textOf } from './partyOrderBoardTestHost.mjs'

const require = createRequire(import.meta.url)
const { transformSync } = require('next/dist/build/swc')
const source = (await readFile(new URL('./PartyPaymentExpectationsPanel.js', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '')
  .replace('export default function PartyPaymentExpectationsPanel', 'function PartyPaymentExpectationsPanel')
const compiled = transformSync(source, {
  jsc: {
    parser: { syntax: 'ecmascript', jsx: true },
    transform: { react: { runtime: 'classic', pragma: 'h' } },
    target: 'es2022',
  },
  module: { type: 'commonjs' },
}).code

test('a fulfilled payment remains recorded when updating the order fails, and retry only fetches the order', async () => {
  const record = {
    _id: 'payment', type: 'income', category: 'deposit', amount: 1500, paid: 0,
    remaining: 1500, status: 'pending', dueAt: '2026-12-10T00:00:00.000Z',
    paymentMethod: 'cash', revision: 1, fulfillments: [],
  }
  const order = { _id: 'order', status: 'active' }
  const date = '2026-12-04T17:15:00.000Z'
  const latest = { ...order, transactions: [{ amount: 1500, date }] }
  const requests = []
  const saved = []
  const h = (type, props, ...children) => ({ type, props: { ...props, children } })
  let summaryReads = 0
  const apiJson = async (url, options) => {
    requests.push([url, options.method || 'GET'])
    if (url === '/api/party/payment-expectations?orderId=order') return { data: [record] }
    if (url === '/api/party/payment-expectations/payment' && options.method === 'PATCH') {
      assert.equal(JSON.parse(options.body).date, date)
      return { data: { ...record, status: 'completed', paid: 1500, remaining: 0 } }
    }
    assert.equal(url, '/api/party/orders/order')
    if (++summaryReads === 1) throw new Error('Временная ошибка чтения')
    return { data: latest }
  }
  const host = createHookHost((hooks) => {
    const bindings = {
      h, ...hooks, apiJson, formatPartyLocalDateTime, parsePartyLocalDateTime,
      PARTY_EXPECTATION_STATUSES, partyExpectationLabel,
      canPartyAccess: () => true, usePartyUnsavedChanges() {}, PartyInitialExpectations: () => null,
    }
    return new Function(...Object.keys(bindings), `${compiled}\nreturn PartyPaymentExpectationsPanel`)(...Object.values(bindings))
  }, {
    companyId: 'company', order, context: { company: { settings: { timeZone: 'Asia/Krasnoyarsk' } } },
    onSaved: (result) => saved.push(result),
  })
  const find = (predicate) => [...nodes(host.value)].find(predicate)
  const button = (label) => find((node) => node.type === 'button' && textOf(node) === label)
  host.render()
  await host.flush()
  button('Записать исполнение').props.onClick()
  find((node) => node.type === 'input' && node.props.type === 'datetime-local').props.onChange({ target: { value: '2026-12-05T00:15' } })
  await button('Подтвердить фактический платёж').props.onClick()
  assert.match(textOf(host.value), /Платёж записан\. Не удалось обновить итог заказа\./)
  assert.match(textOf(host.value), /Исполнена/)
  assert.equal(button('Подтвердить фактический платёж'), undefined)
  assert.deepEqual(saved, [])
  await button('Обновить итог').props.onClick()
  assert.deepEqual(saved, [latest])
  assert.deepEqual(requests, [
    ['/api/party/payment-expectations?orderId=order', 'GET'],
    ['/api/party/payment-expectations/payment', 'PATCH'],
    ['/api/party/orders/order', 'GET'],
    ['/api/party/orders/order', 'GET'],
  ])
  assert.equal(button('Обновить итог'), undefined)
  host.dispose()
})
