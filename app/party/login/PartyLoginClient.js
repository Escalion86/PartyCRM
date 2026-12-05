'use client'

import Link from 'next/link'
import { useMemo, useState, useRef, useCallback, useEffect } from 'react'
import { PhoneNumberField } from '@components/PhoneInput'
import { partyFetch } from '@helpers/partyImpersonationClient'
import {
  formatPhoneLocalDigits,
  getPhoneLocalDigits,
  normalizePhoneNumber,
} from '@helpers/phoneInput'
import { normalizeAuthPhoneForCall } from './authPhone.mjs'
import PartyVkIdOneTap from './PartyVkIdOneTap'

const normalizePhone = (value) => {
  return (
    normalizePhoneNumber(value) || String(value || '').replace(/[^\d]/g, '')
  )
}

const formatPhone = (value) => {
  const local = getPhoneLocalDigits(value)
  return local ? `+7 ${formatPhoneLocalDigits(local)}` : ''
}

const formatDisplayPhone = (phone) => {
  const digits = phone.replace(/[^\d]/g, '')
  if (digits.length !== 11) return phone
  return `+7 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9, 11)}`
}

const primaryButtonClass =
  'px-4 py-2 text-sm font-semibold text-white transition-colors rounded-md cursor-pointer bg-sky-600 hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60'

const secondaryButtonClass =
  'px-4 py-2 text-sm font-semibold transition-colors bg-white border rounded-md cursor-pointer text-sky-700 border-sky-200 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-60'

const interfaceRoleOptions = [
  { value: 'company', label: 'Я управляю компанией', roles: ['company'] },
  { value: 'performer', label: 'Я исполнитель', roles: ['performer'] },
  {
    value: 'both',
    label: 'И компания, и исполнитель',
    roles: ['company', 'performer'],
  },
]

const RegistrationChoices = ({
  interfaceRoleMode,
  setInterfaceRoleMode,
  termsAccepted,
  setTermsAccepted,
  privacyAccepted,
  setPrivacyAccepted,
  personalDataAccepted,
  setPersonalDataAccepted,
  requireConsents = true,
}) => (
  <>
    <div className="grid gap-2">
      <p className="text-sm font-medium text-black/65">
        Как вы будете пользоваться PartyCRM
      </p>
      <div className="grid gap-2">
        {interfaceRoleOptions.map((option) => (
          <label
            key={option.value}
            className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors ${
              interfaceRoleMode === option.value
                ? 'border-sky-600 bg-sky-50 text-sky-900'
                : 'border-sky-100 bg-white text-slate-700 hover:bg-sky-50'
            }`}
          >
            <input
              type="radio"
              name="party-interface-role"
              value={option.value}
              checked={interfaceRoleMode === option.value}
              onChange={() => setInterfaceRoleMode(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>

    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input
        type="checkbox"
        required={requireConsents}
        checked={termsAccepted}
        onChange={(event) => setTermsAccepted(event.target.checked)}
        className="mt-1"
      />
      <span>
        Принимаю{' '}
        <Link href="/terms" className="text-sky-700 underline">
          Пользовательское соглашение
        </Link>
      </span>
    </label>

    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input
        type="checkbox"
        required={requireConsents}
        checked={privacyAccepted}
        onChange={(event) => setPrivacyAccepted(event.target.checked)}
        className="mt-1"
      />
      <span>
        Принимаю{' '}
        <Link href="/privacy" className="text-sky-700 underline">
          Политику конфиденциальности
        </Link>
      </span>
    </label>

    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input
        type="checkbox"
        required={requireConsents}
        checked={personalDataAccepted}
        onChange={(event) => setPersonalDataAccepted(event.target.checked)}
        className="mt-1"
      />
      <span>
        Согласен с{' '}
        <Link href="/personal-data-consent" className="text-sky-700 underline">
          Согласием на обработку персональных данных
        </Link>
      </span>
    </label>
  </>
)

const Field = ({
  label,
  value,
  onChange,
  type = 'text',
  readOnly = false,
  name,
  autoComplete,
  showPasswordToggle = false,
  passwordVisible = false,
  onTogglePasswordVisibility,
}) => {
  const isPasswordField = type === 'password'
  const canTogglePassword = isPasswordField && showPasswordToggle
  const passwordInputType =
    canTogglePassword && passwordVisible ? 'text' : 'password'

  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium text-black/65">{label}</span>
      <span className="relative">
        {type === 'phone' ? (
          <span className="flex min-h-10 items-center rounded-md border border-sky-100 bg-white px-3 focus-within:border-sky-500">
            <PhoneNumberField
              label={label}
              name={name}
              value={value}
              onChange={(phone) =>
                onChange(
                  phone
                    ? `+7 ${formatPhoneLocalDigits(String(phone).slice(1))}`
                    : ''
                )
              }
              autoComplete={autoComplete}
              readOnly={readOnly}
              copyPasteButtons={false}
              tone="party"
            />
          </span>
        ) : (
          <input
            name={name}
            type={
              type === 'phone'
                ? 'text'
                : isPasswordField
                  ? passwordInputType
                  : type
            }
            inputMode={type === 'phone' ? 'tel' : undefined}
            autoComplete={autoComplete}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            readOnly={readOnly}
            className={`h-10 w-full rounded-md border border-sky-100 bg-white px-3 outline-none focus:border-sky-500 ${
              canTogglePassword ? 'pr-11' : ''
            } ${readOnly ? 'bg-slate-50 text-slate-400' : ''}`}
          />
        )}
        {canTogglePassword && (
          <button
            type="button"
            aria-label={
              passwordInputType === 'password'
                ? 'Показать пароль'
                : 'Скрыть пароль'
            }
            onClick={onTogglePasswordVisibility}
            className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-sky-50 hover:text-sky-700 focus:ring-2 focus:ring-sky-500 focus:outline-none"
          >
            <svg
              aria-hidden="true"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M2.25 12s3.75-6.75 9.75-6.75S21.75 12 21.75 12 18 18.75 12 18.75 2.25 12 2.25 12z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 9.75a2.25 2.25 0 110 4.5 2.25 2.25 0 010-4.5z"
              />
            </svg>
          </button>
        )}
      </span>
    </label>
  )
}

const safeCallbackUrl = (value) => {
  if (!value || !value.startsWith('/') || value.startsWith('//'))
    return '/party/entry'
  if (value.startsWith('/login') || value.startsWith('/api/'))
    return '/party/entry'
  return value
}

const POLL_INTERVAL_MS = 3000

export default function PartyLoginClient({
  callbackUrl = '/party/entry',
  initialMode = 'login',
  inviteToken = '',
}) {
  const [mode, setMode] = useState(
    initialMode === 'register' ? 'register' : 'login'
  )
  const [interfaceRoleMode, setInterfaceRoleMode] = useState(
    inviteToken ? 'performer' : 'both'
  )
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [passwordRepeat, setPasswordRepeat] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [passwordRepeatVisible, setPasswordRepeatVisible] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [secondName, setSecondName] = useState('')
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [privacyAccepted, setPrivacyAccepted] = useState(false)
  const [personalDataAccepted, setPersonalDataAccepted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Phone verification state
  const [verifyStep, setVerifyStep] = useState('idle') // idle | calling | waiting | confirmed
  const [verifyCallId, setVerifyCallId] = useState(null)
  const [verifyAuthPhone, setVerifyAuthPhone] = useState('')
  const [verifyError, setVerifyError] = useState('')
  const [verifyLoading, setVerifyLoading] = useState(false)
  const [smsSent, setSmsSent] = useState(false)
  const [smsCode, setSmsCode] = useState('')
  const [smsSending, setSmsSending] = useState(false)
  const pollRef = useRef(null)

  const normalizedCallbackUrl = useMemo(
    () => safeCallbackUrl(callbackUrl),
    [callbackUrl]
  )

  // Явный номер этапа регистрации: 1 — ввод телефона и подтверждение, 2 — остальные данные
  const [registerStage, setRegisterStage] = useState(1)
  const isRegister = mode === 'register'
  const showStage1 = isRegister && registerStage === 1
  const showStage2 = isRegister && registerStage === 2
  const interfaceRoles = useMemo(
    () =>
      interfaceRoleOptions.find((option) => option.value === interfaceRoleMode)
        ?.roles || ['company', 'performer'],
    [interfaceRoleMode]
  )

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => stopPolling()
  }, [stopPolling])

  useEffect(() => {
    if (initialMode !== 'register' || !inviteToken) return undefined

    let active = true
    partyFetch(`/api/party/invites/${encodeURIComponent(inviteToken)}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}))
        if (!response.ok || payload?.success === false) {
          throw new Error(
            payload?.error?.message || 'Приглашение недействительно'
          )
        }
        return payload?.data?.registrationPrefill
      })
      .then((registrationPrefill) => {
        if (!active || !registrationPrefill) return
        setPhone(formatPhone(registrationPrefill.phone || ''))
        setFirstName(registrationPrefill.firstName || '')
        setSecondName(registrationPrefill.secondName || '')
        setInterfaceRoleMode(
          registrationPrefill.interfaceRoleMode === 'company'
            ? 'company'
            : 'performer'
        )
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.message || 'Не удалось загрузить данные приглашения'
          )
        }
      })

    return () => {
      active = false
    }
  }, [initialMode, inviteToken])

  const startPhoneVerification = async () => {
    setVerifyError('')
    setSmsSent(false)
    setSmsCode('')
    const normalizedPhone = normalizePhone(phone)
    if (normalizedPhone.length !== 11) {
      setVerifyError('Укажите телефон в формате РФ')
      return
    }

    setVerifyLoading(true)
    setVerifyStep('calling')
    try {
      const response = await partyFetch('/api/party/auth/phone/verify/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalizedPhone, flow: 'register' }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload?.success) {
        setVerifyError(
          payload?.error?.message || 'Не удалось запустить проверку'
        )
        setVerifyStep('idle')
        return
      }
      setVerifyCallId(payload.data.id)
      setVerifyAuthPhone(normalizeAuthPhoneForCall(payload.data.auth_phone))
      setVerifyStep('waiting')
      startPolling(payload.data.id, normalizedPhone)
    } catch (err) {
      setVerifyError('Ошибка соединения')
      setVerifyStep('idle')
    } finally {
      setVerifyLoading(false)
    }
  }

  const startPolling = (callId, normalizedPhone) => {
    stopPolling()
    const timer = setInterval(async () => {
      try {
        const response = await partyFetch('/api/party/auth/phone/verify/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: normalizedPhone, callId }),
        })
        const payload = await response.json().catch(() => ({}))
        if (pollRef.current !== timer || !payload?.success) return

        const { confirmed, status } = payload.data
        if (confirmed) {
          stopPolling()
          setVerifyStep('confirmed')
          setRegisterStage(2)
        } else if (status === 'expired') {
          stopPolling()
          setVerifyStep('idle')
          setVerifyError('Время проверки истекло. Попробуйте снова.')
        }
      } catch (err) {
        // Игнорируем ошибки поллинга
      }
    }, POLL_INTERVAL_MS)
    pollRef.current = timer
  }

  const requestSmsCode = async () => {
    setSmsSending(true)
    setVerifyError('')
    const normalizedPhone = normalizePhone(phone)
    try {
      const response = await partyFetch('/api/party/auth/phone/verify/sms/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalizedPhone, flow: 'register', callId: verifyCallId }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || !payload?.success) {
        setVerifyError(payload?.error?.message || 'Не удалось отправить SMS')
        return
      }
      setSmsSent(true)
      setSmsCode('')
      stopPolling()
      if (payload.data?.alreadyConfirmed) {
        setVerifyStep('confirmed')
        setRegisterStage(2)
      }
    } catch (err) {
      setVerifyError('Ошибка отправки SMS')
    } finally {
      setSmsSending(false)
    }
  }

  const submitStage1 = async (event) => {
    event.preventDefault()
    if (verifyLoading || smsSending) return
    if (verifyStep === 'idle') return startPhoneVerification()
    if (verifyStep !== 'waiting' || !smsSent) return
    setVerifyLoading(true)
    setVerifyError('')
    try {
      const response = await partyFetch('/api/party/auth/phone/verify/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalizePhone(phone), callId: verifyCallId, code: smsCode }),
      })
      const payload = await response.json()
      if (!response.ok || !payload.data?.confirmed) {
        setVerifyError(payload.error?.message || 'Не удалось подтвердить номер.')
        return
      }
      setVerifyStep('confirmed')
      setRegisterStage(2)
    } catch {
      setVerifyError('Нет связи. Проверьте подключение и повторите проверку кода.')
    } finally {
      setVerifyLoading(false)
    }
  }

  const submitStage2 = async (event) => {
    event.preventDefault()
    setError('')

    if (password.length < 8) {
      setError('Пароль должен быть не менее 8 символов')
      return
    }
    if (password !== passwordRepeat) {
      setError('Пароли не совпадают')
      return
    }

    const normalizedPhone = normalizePhone(phone)

    setLoading(true)
    try {
      const response = await partyFetch('/api/party/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizedPhone,
          password,
          firstName,
          secondName,
          interfaceRoles,
          consentTerms: termsAccepted,
          consentPrivacyPolicy: privacyAccepted,
          consentPersonalData: personalDataAccepted,
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload?.success === false) {
        setError(payload?.error || 'Не удалось зарегистрироваться')
        return
      }
      window.location.replace(normalizedCallbackUrl)
    } catch {
      setError('Сервис регистрации временно недоступен')
    } finally {
      setLoading(false)
    }
  }

  const submitLogin = async (event) => {
    event.preventDefault()
    setError('')

    const normalizedPhone = normalizePhone(phone)
    if (normalizedPhone.length !== 11) {
      setError('Укажите телефон в формате РФ')
      return
    }
    if (password.length < 8) {
      setError('Пароль должен быть не менее 8 символов')
      return
    }

    setLoading(true)
    try {
      const response = await partyFetch('/api/party/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizedPhone,
          password,
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok || payload?.success === false) {
        setError(payload?.error || 'Не удалось войти')
        return
      }
      window.location.replace(normalizedCallbackUrl)
    } catch {
      setError('Сервис авторизации временно недоступен')
    } finally {
      setLoading(false)
    }
  }

  const switchMode = () => {
    setError('')
    setVerifyStep('idle')
    setVerifyError('')
    setVerifyCallId(null)
    setSmsSent(false)
    setRegisterStage(1)
    stopPolling()
    setMode((value) => (value === 'login' ? 'register' : 'login'))
  }

  const authPhoneDisplay = verifyAuthPhone
    ? formatDisplayPhone(verifyAuthPhone)
    : ''

  const phoneDisplay = formatDisplayPhone(normalizePhone(phone))

  return (
    <section className="mx-auto max-w-xl px-5 py-10">
      <p className="text-sm font-semibold text-sky-700 uppercase">PartyCRM</p>
      <h1 className="font-futuraPT mt-3 text-3xl font-semibold sm:text-4xl">
        {isRegister ? 'Регистрация компании' : 'Вход в PartyCRM'}
      </h1>
      <p className="mt-4 leading-7 text-slate-700">
        Создайте рабочее пространство компании или войдите, чтобы управлять
        заявками, площадками, исполнителями и подготовкой мероприятий.
      </p>

      {error && (
        <div className="border-danger/30 bg-danger/10 text-danger mt-5 rounded-md border p-3 text-sm">
          {error}
        </div>
      )}

      {/* ── ЛОГИН ── */}
      {!isRegister && (
        <form
          onSubmit={submitLogin}
          className="mt-6 grid gap-4 rounded-lg border border-sky-100 bg-white p-5 shadow-sm shadow-sky-950/5"
        >
          <PartyVkIdOneTap flow="login" callbackUrl={normalizedCallbackUrl} />
          <Field
            label="Телефон"
            value={phone}
            onChange={setPhone}
            type="phone"
            name="phone"
            autoComplete="tel"
          />
          <Field
            label="Пароль"
            type="password"
            value={password}
            onChange={setPassword}
            name="password"
            autoComplete="current-password"
            showPasswordToggle
            passwordVisible={passwordVisible}
            onTogglePasswordVisibility={() =>
              setPasswordVisible((visible) => !visible)
            }
          />

          <button
            type="submit"
            disabled={loading}
            className={primaryButtonClass}
          >
            {loading ? 'Подождите...' : 'Войти'}
          </button>
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={switchMode}
          >
            Зарегистрироваться в PartyCRM
          </button>
        </form>
      )}

      {/* ── РЕГИСТРАЦИЯ: ЭТАП 1 — телефон и подтверждение ── */}
      {showStage1 && (
        <form
          onSubmit={submitStage1}
          className="mt-6 grid gap-4 rounded-lg border border-sky-100 bg-white p-5 shadow-sm shadow-sky-950/5"
        >
          <PartyVkIdOneTap
            flow="register"
            callbackUrl={normalizedCallbackUrl}
            interfaceRoles={interfaceRoles}
            consentTerms={termsAccepted}
            consentPrivacyPolicy={privacyAccepted}
            consentPersonalData={personalDataAccepted}
          >
            <RegistrationChoices
              interfaceRoleMode={interfaceRoleMode}
              setInterfaceRoleMode={setInterfaceRoleMode}
              termsAccepted={termsAccepted}
              setTermsAccepted={setTermsAccepted}
              privacyAccepted={privacyAccepted}
              setPrivacyAccepted={setPrivacyAccepted}
              personalDataAccepted={personalDataAccepted}
              setPersonalDataAccepted={setPersonalDataAccepted}
              requireConsents={false}
            />
          </PartyVkIdOneTap>
          <Field
            label="Телефон"
            value={phone}
            onChange={setPhone}
            readOnly={verifyStep !== 'idle'}
            type="phone"
            name="phone"
            autoComplete="tel"
          />

          <div className="rounded-lg border border-sky-100 bg-sky-50/50 p-4">
            {/* idle */}
            {verifyStep === 'idle' && (
              <div className="grid gap-3">
                <p className="text-sm text-slate-600">
                  Для регистрации необходимо подтвердить номер телефона
                </p>
                {verifyError && (
                  <div role="alert" className="border-danger/30 bg-danger/10 text-danger rounded-md border p-2 text-xs">
                    {verifyError}
                  </div>
                )}
              </div>
            )}

            {/* calling */}
            {verifyStep === 'calling' && (
              <div className="grid gap-2 text-sm text-slate-600">
                <div className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-sky-500" />
                  Подготавливаем номер для проверки...
                </div>
                {verifyError && (
                  <div className="border-danger/30 bg-danger/10 text-danger rounded-md border p-2 text-xs">
                    {verifyError}
                  </div>
                )}
              </div>
            )}

            {/* waiting */}
            {verifyStep === 'waiting' && (
              <div className="grid gap-3">
                <div className="text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-3 w-3 animate-pulse rounded-full bg-amber-500" />
                    {smsSent ? 'Введите код из последнего SMS' : `Ожидаем звонок${authPhoneDisplay ? ` на номер ${authPhoneDisplay}` : ''}`}
                  </div>
                </div>
                {verifyError && (
                  <div className="border-danger/30 bg-danger/10 text-danger rounded-md border p-2 text-xs">
                    {verifyError}
                  </div>
                )}
                {!smsSent && verifyAuthPhone && (
                  <a
                    href={`tel:${verifyAuthPhone}`}
                    className={`${secondaryButtonClass} inline-flex items-center gap-2 no-underline`}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                      />
                    </svg>
                    Позвонить (бесплатно)
                  </a>
                )}
                <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={requestSmsCode}
                      disabled={smsSending || verifyLoading}
                      className={secondaryButtonClass}
                    >
                      {smsSending
                        ? 'Отправляем SMS...'
                        : smsSent ? 'Отправить новый код' : 'Получить код по SMS'}
                    </button>
                  {smsSent && <button type="button" className={secondaryButtonClass} disabled={verifyLoading || smsSending} onClick={() => {
                    setSmsSent(false)
                    setSmsCode('')
                    setVerifyError('')
                    startPolling(verifyCallId, normalizePhone(phone))
                  }}>Подтвердить звонком</button>}
                  <button
                    type="button"
                    disabled={verifyLoading || smsSending}
                    onClick={() => {
                      stopPolling()
                      setVerifyStep('idle')
                      setVerifyError('')
                      setSmsSent(false)
                    }}
                    className={secondaryButtonClass}
                  >
                    Отмена
                  </button>
                </div>
                {smsSent && (
                  <label className="grid gap-1 text-sm font-medium">
                    Код из SMS
                    <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4,6}" maxLength={6} required autoFocus value={smsCode}
                      onChange={(event) => setSmsCode(event.target.value.replace(/\D/g, ''))} className="min-h-11 rounded-md border border-slate-400 px-3" />
                  </label>
                )}
              </div>
            )}

            {/* confirmed */}
            {verifyStep === 'confirmed' && (
              <div className="flex items-center gap-2 text-sm font-semibold text-green-700">
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M5 13l4 4L19 7"
                  />
                </svg>
                Телефон подтверждён ✓
              </div>
            )}
          </div>

          {verifyStep === 'idle' ? (
            <button
              type="submit"
              disabled={verifyLoading}
              className={primaryButtonClass}
            >
              {verifyLoading ? 'Звоним...' : 'Подтвердить номер телефона'}
            </button>
          ) : verifyStep === 'waiting' && smsSent ? (
            <button type="submit" className={primaryButtonClass} disabled={verifyLoading || smsSending || smsCode.length < 4}>
              {verifyLoading ? 'Проверяем код…' : 'Подтвердить код'}
            </button>
          ) : verifyStep === 'calling' || verifyStep === 'waiting' ? (
            <button type="button" disabled className={primaryButtonClass}>
              Ожидаем звонок...
            </button>
          ) : null}

          <button
            type="button"
            className={secondaryButtonClass}
            onClick={switchMode}
            disabled={smsSending || verifyLoading}
          >
            У меня уже есть аккаунт PartyCRM
          </button>
        </form>
      )}

      {/* ── РЕГИСТРАЦИЯ: ЭТАП 2 — данные аккаунта ── */}
      {showStage2 && (
        <form
          onSubmit={submitStage2}
          className="mt-6 grid gap-4 rounded-lg border border-sky-100 bg-white p-5 shadow-sm shadow-sky-950/5"
        >
          {/* Телефон — показан, но не редактируется */}
          <Field
            label="Телефон"
            value={phoneDisplay}
            readOnly
            name="phone"
            autoComplete="tel"
          />

          <div className="flex items-center gap-2 text-sm font-semibold text-green-700">
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
            Номер подтверждён
          </div>

          <Field
            label="Пароль"
            type="password"
            value={password}
            onChange={setPassword}
            name="new-password"
            autoComplete="new-password"
            showPasswordToggle
            passwordVisible={passwordVisible}
            onTogglePasswordVisibility={() =>
              setPasswordVisible((visible) => !visible)
            }
          />
          <Field
            label="Повторите пароль"
            type="password"
            value={passwordRepeat}
            onChange={setPasswordRepeat}
            name="password-repeat"
            autoComplete="new-password"
            showPasswordToggle
            passwordVisible={passwordRepeatVisible}
            onTogglePasswordVisibility={() =>
              setPasswordRepeatVisible((visible) => !visible)
            }
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Имя"
              value={firstName}
              onChange={setFirstName}
              name="given-name"
              autoComplete="given-name"
            />
            <Field
              label="Фамилия"
              value={secondName}
              onChange={setSecondName}
              name="family-name"
              autoComplete="family-name"
            />
          </div>

          <RegistrationChoices
            interfaceRoleMode={interfaceRoleMode}
            setInterfaceRoleMode={setInterfaceRoleMode}
            termsAccepted={termsAccepted}
            setTermsAccepted={setTermsAccepted}
            privacyAccepted={privacyAccepted}
            setPrivacyAccepted={setPrivacyAccepted}
            personalDataAccepted={personalDataAccepted}
            setPersonalDataAccepted={setPersonalDataAccepted}
          />

          <button
            type="submit"
            disabled={loading}
            className={primaryButtonClass}
          >
            {loading ? 'Создаём аккаунт...' : 'Создать аккаунт PartyCRM'}
          </button>

          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => {
              setRegisterStage(1)
              setVerifyStep('idle')
              setVerifyError('')
              stopPolling()
            }}
          >
            ← Назад к подтверждению телефона
          </button>
        </form>
      )}
    </section>
  )
}
