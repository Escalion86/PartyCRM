import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { PARTY_INBOX_SALES_STAGES, PARTY_INBOX_STATUSES } from '../../../helpers/partyInboxCore.js'
import { createHookHost, nodes, textOf } from '../orders/partyOrderBoardTestHost.mjs'

const require = createRequire(import.meta.url)
const { transformSync } = require('next/dist/build/swc')
const source = (await readFile(new URL('./PartyInboxClient.js', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?from ['"][^'"]+['"]\r?\n/gm, '')
  .replace('export default function PartyInboxClient', 'function PartyInboxClient')
const compiled = transformSync(source, {
  jsc: {
    parser: { syntax: 'ecmascript', jsx: true },
    transform: { react: { runtime: 'classic', pragma: 'h' } },
    target: 'es2022',
  },
  module: { type: 'commonjs' },
}).code

test('resolving an inbox conversation warns about clearing its follow-up and changing back restores the field', async () => {
  const item = {
    id: 'vk:conversation', channel: 'vk', status: 'follow_up', revision: 1,
    nextContactAt: '2026-12-05T05:30:00.000Z', title: 'Заявка на праздник',
  }
  const requests = []
  const request = async (_url, options) => {
    if (options.method === 'PATCH') requests.push(JSON.parse(options.body))
    return { ok: true, json: async () => ({ success: true, data: { item, messages: [] } }) }
  }
  const h = (type, props, ...children) => ({ type, props: { ...props, children } })
  const host = createHookHost((hooks) => {
    const bindings = {
      ...hooks, h, PARTY_INBOX_STATUSES, PARTY_INBOX_SALES_STAGES, partyFetch: request,
      dynamic: () => () => null, PartyInboxReferenceField: () => null, usePartyUnsavedChanges() {},
      readStoredPartyActiveCompanyId: () => '', React: { Fragment: 'fragment' },
    }
    return new Function(...Object.keys(bindings), `${compiled}\nreturn InboxDetail`)(...Object.values(bindings))
  }, {
    item, companyId: 'company', now: +new Date('2026-12-04T00:00:00.000Z'), options: { staff: [] }, onItemUpdated() {},
  })

  const find = (predicate) => [...nodes(host.value)].find(predicate)
  const field = () => find((node) => node.type === 'input' && node.props.type === 'datetime-local')
  const changeStatus = (value) => find((node) => node.type === 'select' && Object.hasOwn(PARTY_INBOX_STATUSES, node.props.value)).props.onChange({ target: { value } })
  host.render()
  await host.flush()
  const original = field().props.value
  assert.ok(original)
  changeStatus('resolved')
  assert.equal(field().props.disabled, true)
  assert.equal(field().props.value, '')
  assert.match(textOf(host.value), /Следующий контакт будет удалён при сохранении/)
  changeStatus('follow_up')
  assert.equal(field().props.disabled, false)
  assert.equal(field().props.value, original)
  assert.doesNotMatch(textOf(host.value), /будет удалён/)
  changeStatus('resolved')
  await find((node) => node.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(requests[0].status, 'resolved')
  assert.equal(requests[0].nextContactAt, null)
  assert.match(textOf(host.value), /Обращение сохранено\. Следующий контакт удалён/)
  host.dispose()
})
