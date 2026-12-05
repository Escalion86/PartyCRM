import { NextResponse } from 'next/server'
import dbConnect from '@server/dbConnect'
import PhoneConfirms from '@models/PhoneConfirms'
import {
  findPartyUserByPhone,
  generateSmsCode,
  getExpiresAt,
  isValidNormalizedPhone,
  normalizePhone,
  safeApiError,
  sendSmsCode,
  validateFlow,
  verifyConfig,
} from '@server/phoneVerification'

const isCooldownActive = (date, cooldownSec) =>
  date && Date.now() - new Date(date).getTime() < cooldownSec * 1000

export const POST = async (req) => {
  const body = await req.json().catch(() => ({}))
  const requestedFlow = body.flow
  const phone = normalizePhone(body.phone)

  if (requestedFlow && !validateFlow(requestedFlow)) {
    return NextResponse.json(
      safeApiError('INVALID_FLOW', 'Некорректный режим проверки', 'flow'),
      { status: 400 }
    )
  }

  if (!isValidNormalizedPhone(phone)) {
    return NextResponse.json(
      safeApiError('INVALID_PHONE', 'Введите корректный номер телефона', 'phone'),
      { status: 400 }
    )
  }

  await dbConnect()

  const confirmQuery = requestedFlow
    ? { phone, flow: requestedFlow }
    : { phone }
  const confirm = await PhoneConfirms.findOne(confirmQuery)
  if (!confirm || (body.callId != null && confirm.callId !== Number(body.callId))) {
    return NextResponse.json(
      safeApiError(
        'CONFIRM_NOT_FOUND',
        'Сначала запустите проверку номера по звонку'
      ),
      { status: 404 }
    )
  }
  if (!confirm.expiresAt || +confirm.expiresAt <= Date.now()) {
    return NextResponse.json(safeApiError('SMS_EXPIRED', 'Срок проверки истёк. Запустите проверку номера заново.'), { status: 410 })
  }
  const flow = confirm.flow
  const user = await findPartyUserByPhone(phone)
  if (flow === 'register' && user) {
    return NextResponse.json(
      safeApiError('PHONE_ALREADY_USED', 'Пользователь с таким номером уже существует', 'phone'),
      { status: 409 }
    )
  }
  if (flow === 'recovery' && !user) {
    return NextResponse.json(
      safeApiError('PHONE_NOT_FOUND', 'Пользователь с таким номером не найден', 'phone'),
      { status: 404 }
    )
  }

  if (confirm.confirmed) {
    return NextResponse.json(
      { success: true, data: { smsSent: false, alreadyConfirmed: true } },
      { status: 200 }
    )
  }

  if (confirm.smsSendNum >= verifyConfig.maxSmsSends) {
    return NextResponse.json(
      safeApiError(
        'SMS_SEND_LIMIT',
        'Достигнут лимит отправки SMS-кодов'
      ),
      { status: 429 }
    )
  }

  if (isCooldownActive(confirm.smsSentAt, verifyConfig.smsCooldownSec)) {
    return NextResponse.json(
      safeApiError('SMS_RATE_LIMIT', 'Слишком частая отправка SMS-кода'),
      { status: 429 }
    )
  }

  const code = generateSmsCode()
  const sentAt = new Date()
  const current = { _id: confirm._id, callId: confirm.callId, confirmed: false }
  const reserved = await PhoneConfirms.updateOne(
    { ...current, smsSendNum: confirm.smsSendNum, expiresAt: { $gt: sentAt } },
    { $set: { code, tryNum: 0, smsSentAt: sentAt, expiresAt: getExpiresAt() }, $inc: { smsSendNum: 1 } },
  )
  if (!reserved.modifiedCount)
    return NextResponse.json(safeApiError('SMS_CHANGED', 'Проверка уже обновилась. Используйте последнее SMS.'), { status: 409 })
  let sendResult
  try {
    sendResult = await sendSmsCode({ phone, code, flow })
  } catch {
    sendResult = { ok: false, error: safeApiError('SMS_SEND_ERROR', 'Не удалось отправить SMS-код') }
  }

  if (!sendResult.ok) {
    await PhoneConfirms.updateOne(
      { ...current, code, smsSentAt: sentAt },
      { $set: { code: confirm.code, tryNum: confirm.tryNum, smsSentAt: confirm.smsSentAt, expiresAt: confirm.expiresAt }, $inc: { smsSendNum: -1 } },
    )
    return NextResponse.json(sendResult.error, { status: 503 })
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        smsSent: true,
        ...(sendResult.debugCode ? { debugCode: sendResult.debugCode } : {}),
      },
    },
    { status: 200 }
  )
}
