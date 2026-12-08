import { NextResponse } from 'next/server'
import { normalizePartyPoolAddress } from '@helpers/addressPool'
import { canPartyAccess } from '@helpers/partyRolePermissions'
import { getPartyRequestContext, parseJsonBody, partyError } from '@server/partyApi'

export async function POST(req) {
  const { context, error } = await getPartyRequestContext({ req, allowLocationOwner: true })
  if (error) return error

  const can = (resource, action) => canPartyAccess(context, { resource, action })
  if ((!can('orders', 'create') && !can('orders', 'edit')) ||
      (!can('orders.customAddress', 'edit') && !can('orders.clientAddress', 'edit'))) {
    return partyError(403, 'partycrm_address_suggestions_forbidden', 'Нет права редактировать адрес выезда', 'permission')
  }

  const body = await parseJsonBody(req)
  const query = typeof body.query === 'string' ? body.query.trim() : ''
  if (query.length < 3 || query.length > 300) {
    return partyError(400, 'partycrm_invalid_address_query', 'Введите от 3 до 300 символов адреса', 'validation')
  }

  const unavailable = () => partyError(
    503, 'partycrm_address_suggestions_unavailable', 'Подсказки временно недоступны. Введите адрес вручную.'
  )
  const token = process.env.PARTY_DADATA_API_KEY?.trim()
  if (!token) return unavailable()

  try {
    const response = await fetch('https://suggestions.dadata.ru/suggestions/api/4_1/rs/suggest/address', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Token ${token}`,
      },
      body: JSON.stringify({ query, count: 6 }),
      cache: 'no-store',
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(3500)]),
    })
    if (!response.ok) return unavailable()
    const { suggestions } = await response.json()
    if (!Array.isArray(suggestions)) return unavailable()
    const data = suggestions.slice(0, 6).flatMap(({ value, data: address }) => {
      if (typeof value !== 'string' || !value.trim() || !address) return []
      return [{
        label: value,
        address: normalizePartyPoolAddress({
          town: address.settlement_with_type || address.city_with_type || address.region_with_type,
          street: address.street_with_type,
          house: [address.house, address.block && [address.block_type, address.block].filter(Boolean).join(' ')].filter(Boolean).join(' '),
          room: address.flat && [address.flat_type, address.flat].filter(Boolean).join(' '),
        }),
      }]
    })
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return unavailable()
  }
}
