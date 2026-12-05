import { createHash, randomBytes } from 'node:crypto'

const cookieName = 'partycrm_registration_attempt'
const tokenFormat = /^[\w-]{43}$/

export const createPartyRegistrationToken = () => randomBytes(32).toString('base64url')

export const hashPartyRegistrationToken = (token) =>
  createHash('sha256').update(token).digest('hex')

export const readPartyRegistrationAttemptHash = (request) => {
  const token = request.cookies.get(cookieName)?.value
  return token && tokenFormat.test(token) ? hashPartyRegistrationToken(token) : null
}

export const setPartyRegistrationCookie = (response, token = '') => {
  response.cookies.set(cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/party/auth/register',
    ...(!token ? { maxAge: 0 } : {}),
  })
  return response
}
