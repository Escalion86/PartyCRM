import { NextResponse } from 'next/server'
import { getPartyRequestContext, isValidObjectId, partyError } from '@server/partyApi'
import { getPartyClientModel, getPartyOrderModel } from '@server/partyModels'
import { partyDateAtTime } from '@helpers/partyWorkingSchedule'

export const dynamic = 'force-dynamic'

const literalSearch = (value) => ({ $regex: value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' })

const clientSearch = (query) => {
  if (!query) return {}
  const words = query.split(/\s+/u)
  const match = [{ $and: words.map((word) => {
    const text = literalSearch(word)
    return { $or: [{ firstName: text }, { secondName: text }, { thirdName: text }, { email: text }] }
  }) }]
  const digits = [...query.replace(/\D/g, '')]
  if (/^[\d\s()+.\-‐‑‒–—]+$/u.test(query) && digits.length >= 3) {
    if (digits.length === 11 && /^[78]$/.test(digits[0])) digits[0] = '[78]'
    // MongoDB can round a BSON double when formatting it in scientific notation.
    const phone = { $cond: [{ $isNumber: '$phone' }, { $convert: { input: '$phone', to: 'long', onError: '', onNull: '' } }, '$phone'] }
    match.push({ $expr: { $regexMatch: {
      input: { $convert: { input: phone, to: 'string', onError: '', onNull: '' } },
      regex: digits.join('[^0-9]*'),
    } } })
  }
  return { $or: match }
}

const dayRange = (query, timeZone) => {
  const local = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(query)
  const day = local ? `${local[3]}-${local[2]}-${local[1]}` : query
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const date = new Date(`${day}T00:00:00.000Z`)
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== day) return null
  date.setUTCDate(date.getUTCDate() + 1)
  return {
    $gte: partyDateAtTime(day, '00:00', timeZone),
    $lt: partyDateAtTime(date.toISOString().slice(0, 10), '00:00', timeZone),
  }
}

const orderSearch = (query, timeZone) => {
  if (!query) return {}
  const text = literalSearch(query)
  const match = [{ title: text }, { orderTypeSnapshot: text }]
  const date = dayRange(query, timeZone)
  if (date) match.push({ eventDate: date })
  if (isValidObjectId(query)) match.push({ _id: query })
  return { $or: match }
}

export async function GET(req) {
  const { context, error } = await getPartyRequestContext({ req, managementOnly: true })
  if (error) return error

  const params = new URL(req.url).searchParams
  const type = params.get('type')
  const query = params.get('q')?.trim() || ''
  const id = params.get('id')
  if (!['client', 'order'].includes(type) || id && !isValidObjectId(id)) {
    return partyError(400, 'invalid_inbox_reference', 'Некорректный запрос связанных записей', 'validation')
  }
  if (query.length > 120 || /[\u0000-\u001f\u007f]/.test(query)) {
    return partyError(400, 'invalid_search', 'Введите до 120 символов в поле поиска', 'validation')
  }

  try {
    const client = type === 'client'
    const Model = await (client ? getPartyClientModel() : getPartyOrderModel())
    const timeZone = context.company?.settings?.timeZone || 'Asia/Krasnoyarsk'
    const projection = client ? '_id firstName secondName thirdName phone email' : '_id title eventDate'
    const tenantId = context.tenantId
    const [results, selected] = await Promise.all([
      params.has('q') ? Model.find({
        tenantId,
        ...(client ? { status: { $ne: 'archived' }, ...clientSearch(query) } : orderSearch(query, timeZone)),
      }).select(projection).sort(client ? { firstName: 1, secondName: 1, _id: 1 } : { eventDate: -1, _id: -1 }).limit(21).lean() : [],
      id ? Model.findOne({ tenantId, _id: id }).select(projection).lean() : null,
    ])

    const option = (record) => ({
      id: String(record._id),
      label: client ? [record.firstName, record.secondName, record.thirdName].filter(Boolean).join(' ') || 'Клиент без имени' : record.title || 'Заказ без названия',
      detail: client ? [record.phone ? `+${String(record.phone).replace(/^\+/, '')}` : '', record.email].filter(Boolean).join(' · ') : record.eventDate
        ? new Date(record.eventDate).toLocaleString('ru-RU', { timeZone, dateStyle: 'short', timeStyle: 'short' }) : '',
    })
    return NextResponse.json({ success: true, data: {
      items: results.slice(0, 20).map(option), selected: selected ? option(selected) : null, hasMore: results.length > 20,
    } }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return partyError(500, 'inbox_references_load_failed', 'Не удалось найти связанные записи')
  }
}
