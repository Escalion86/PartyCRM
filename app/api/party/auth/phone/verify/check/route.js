import { NextResponse } from 'next/server'
import dbConnect from '@server/dbConnect'
import PhoneConfirms from '@models/PhoneConfirms'
import {
  isValidNormalizedPhone,
  normalizePhone,
  safeApiError,
  telefonipCheckCall,
  verifyConfig,
} from '@server/phoneVerification'

const isExpired = (expiresAt) =>
  !expiresAt || new Date(expiresAt).getTime() <= Date.now()

export const POST = async (req) => {
  const body = await req.json().catch(() => ({}))
  const phone = normalizePhone(body.phone)
  const callId = Number(body.callId)

  if (!isValidNormalizedPhone(phone)) {
    return NextResponse.json(
      safeApiError('INVALID_PHONE', 'Введите корректный номер телефона', 'phone'),
      { status: 400 }
    )
  }
  if (!Number.isFinite(callId)) {
    return NextResponse.json(
      safeApiError('INVALID_CALL_ID', 'Некорректный идентификатор звонка', 'callId'),
      { status: 400 }
    )
  }

  await dbConnect()

  if (Object.hasOwn(body, 'code')) {
    const code = String(body.code ?? '').trim()
    const fail = (status, key, message) => NextResponse.json(safeApiError(key, message, 'code'), { status })
    if (!/^\d{4,6}$/.test(code)) return fail(400, 'INVALID_CODE', 'Введите цифры из SMS')
    const session = { phone, callId, flow: 'register', expiresAt: { $gt: new Date() } }
    const challenge = await PhoneConfirms.findOne(session).select('code confirmed tryNum smsSentAt').lean()
    if (!challenge || !challenge.smsSentAt) return fail(410, 'SMS_EXPIRED', 'Срок проверки истёк. Запустите проверку номера заново.')
    if (!challenge.confirmed) {
      const current = {
        ...session, _id: challenge._id, confirmed: false, code: challenge.code,
        smsSentAt: challenge.smsSentAt, tryNum: { $lt: verifyConfig.maxSmsCheckTries },
      }
      if (challenge.tryNum >= verifyConfig.maxSmsCheckTries)
        return fail(429, 'SMS_TRIES_LIMIT', 'Попытки закончились. Запросите новый код.')
      if (code !== challenge.code) {
        await PhoneConfirms.updateOne(current, { $inc: { tryNum: 1 } })
        return fail(400, 'SMS_INCORRECT', 'Неверный код. Проверьте последнее SMS.')
      }
      const result = await PhoneConfirms.updateOne(current, { $set: { confirmed: true, code: '' } })
      if (!result.modifiedCount && !(await PhoneConfirms.exists({ ...session, confirmed: true })))
        return fail(409, 'SMS_CHANGED', 'Код устарел. Проверьте последнее SMS или запросите новый код.')
    }
    return NextResponse.json({ success: true, data: { status: 'ok', confirmed: true } })
  }

  const confirm = await PhoneConfirms.findOne({
    phone,
    callId,
  })

  if (!confirm) {
    return NextResponse.json(
      safeApiError('CONFIRM_NOT_FOUND', 'Проверка номера не найдена'),
      { status: 404 }
    )
  }

  if (isExpired(confirm.expiresAt)) {
    return NextResponse.json(
      {
        success: true,
        data: {
          status: 'expired',
          confirmed: false,
        },
      },
      { status: 200 }
    )
  }

  if (
    confirm.lastCheckAt &&
    Date.now() - new Date(confirm.lastCheckAt).getTime() <
      verifyConfig.checkCooldownSec * 1000
  ) {
    return NextResponse.json(
      safeApiError('CHECK_RATE_LIMIT', 'Слишком частые проверки статуса'),
      { status: 429 }
    )
  }

  let checkResult
  try {
    checkResult = await telefonipCheckCall(callId)
  } catch (error) {
    console.error('[phone/verify/check] TELEFONIP unavailable', error)
    return NextResponse.json(
      safeApiError(
        'TELEFONIP_UNAVAILABLE',
        'Сервис подтверждения телефона временно недоступен'
      ),
      { status: 503 }
    )
  }

  const activeSession = { _id: confirm._id, callId, expiresAt: { $gt: new Date() } }
  const lastCheckAt = new Date()

  if (!checkResult.ok) {
    await PhoneConfirms.updateOne(activeSession, { $set: { lastCheckAt } })
    return NextResponse.json(checkResult.error, { status: 502 })
  }

  const status = checkResult.data.status
  const isOkStatus = status === 'ok' || status === 'success'
  const phoneMatched =
    !checkResult.data.authPhone || checkResult.data.authPhone === phone

  const updated = await PhoneConfirms.findOneAndUpdate(
    activeSession,
    { $set: { lastCheckAt, ...(isOkStatus && phoneMatched ? { confirmed: true, code: '' } : {}) } },
    { returnDocument: 'after' },
  )

  return NextResponse.json(
    {
      success: true,
      data: {
        status: updated ? status : 'expired',
        confirmed: Boolean(updated?.confirmed),
      },
    },
    { status: 200 }
  )
}
