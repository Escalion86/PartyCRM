import { NextResponse } from 'next/server'
import { getPartyUserModel } from '@server/partyModels'
import dbConnect from '@server/dbConnect'
import PhoneConfirms from '@models/PhoneConfirms'
import {
  hashPartyPassword,
  normalizePartyEmail,
  normalizePartyInterfaceRoles,
  normalizePartyPhone,
  setPartySessionCookie,
} from '@server/partyAuth'
import { PARTY_WORKSPACE_TYPES } from '@server/partyEntry'
import {
  createPartyRegistrationToken,
  hashPartyRegistrationToken,
  readPartyRegistrationAttemptHash,
  setPartyRegistrationCookie,
} from '@server/partyRegistrationAttempt'

const confirmationRequired = () => NextResponse.json(
  { success: false, error: 'Сначала подтвердите номер телефона в этом браузере' },
  { status: 403 }
)

export async function POST(req) {
  const body = await req.json().catch(() => ({}))
  const phone = normalizePartyPhone(body.phone)
  const password = String(body.password || '')
  const interfaceRoles = normalizePartyInterfaceRoles(body.interfaceRoles)
  const consentTerms = body?.consentTerms === true
  const consentPrivacyPolicy = body?.consentPrivacyPolicy === true
  const consentPersonalData = body?.consentPersonalData === true

  if (!phone || !password) {
    return NextResponse.json(
      { success: false, error: 'Укажите телефон и пароль' },
      { status: 400 }
    )
  }
  if (phone.length !== 11) {
    return NextResponse.json(
      { success: false, error: 'Некорректный номер телефона' },
      { status: 400 }
    )
  }
  if (password.length < 8) {
    return NextResponse.json(
      { success: false, error: 'Пароль должен быть не менее 8 символов' },
      { status: 400 }
    )
  }
  if (!consentTerms || !consentPrivacyPolicy || !consentPersonalData) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Для регистрации необходимо принять Пользовательское соглашение, Политику конфиденциальности и Согласие на обработку персональных данных',
      },
      { status: 400 }
    )
  }

  const attemptHash = readPartyRegistrationAttemptHash(req)
  if (!attemptHash) return confirmationRequired()
  const confirmedAttempt = (registrationAttemptHash) => ({
    phone,
    flow: 'register',
    registrationAttemptHash,
    confirmed: true,
    expiresAt: { $gt: new Date() },
  })
  await dbConnect()
  if (!(await PhoneConfirms.exists(confirmedAttempt(attemptHash)))) return confirmationRequired()

  const PartyUsers = await getPartyUserModel()
  const existingUser = await PartyUsers.findOne({ phone }).lean()
  if (existingUser) {
    return NextResponse.json(
      {
        success: false,
        error: 'Пользователь PartyCRM с таким номером уже существует',
      },
      { status: 409 }
    )
  }

  const passwordHash = await hashPartyPassword(password)
  const claimHash = hashPartyRegistrationToken(createPartyRegistrationToken())
  const claim = await PhoneConfirms.updateOne(confirmedAttempt(attemptHash), {
    $set: { registrationAttemptHash: claimHash },
  })
  if (claim.modifiedCount !== 1) return confirmationRequired()

  let user = null
  try {
    const now = new Date()
    const lastWorkspace = interfaceRoles.includes(PARTY_WORKSPACE_TYPES.COMPANY)
      ? PARTY_WORKSPACE_TYPES.COMPANY
      : interfaceRoles.includes(PARTY_WORKSPACE_TYPES.PERFORMER)
        ? PARTY_WORKSPACE_TYPES.PERFORMER
        : ''
    user = await PartyUsers.create({
      phone,
      email: normalizePartyEmail(body.email),
      password: passwordHash,
      firstName: String(body.firstName || '').trim().slice(0, 100),
      secondName: String(body.secondName || '').trim().slice(0, 100),
      interfaceRoles,
      lastWorkspace,
      lastLoginAt: now,
    })
  } catch (error) {
    if (error?.code === 11000) {
      return NextResponse.json(
        {
          success: false,
          error: 'Пользователь PartyCRM с таким номером уже существует',
        },
        { status: 409 }
      )
    }
    // Let this browser retry a failed write without reviving an attempt replaced meanwhile.
    await PhoneConfirms.updateOne(confirmedAttempt(claimHash), {
      $set: { registrationAttemptHash: attemptHash },
    }).catch(() => {})
    throw error
  }

  const response = NextResponse.json(
    {
      success: true,
      data: {
        user: {
          _id: String(user._id),
          phone: user.phone,
          email: user.email,
          firstName: user.firstName,
          secondName: user.secondName,
          interfaceRoles: normalizePartyInterfaceRoles(user.interfaceRoles),
          lastWorkspace: user.lastWorkspace || '',
          performerOnboardingCompletedAt:
            user.performerOnboardingCompletedAt || null,
        },
      },
    },
    { status: 201 }
  )
  return setPartySessionCookie(setPartyRegistrationCookie(response), user)
}
