import express from 'express'
import bcrypt from 'bcryptjs'
import passport from 'passport'
import { User, formatUser } from '../models/User.js'
import { requireAuth, signAuthToken } from '../middleware/auth.js'
import { isGoogleOAuthConfigured } from '../config/passport.js'

const router = express.Router()
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function getSafeClientUrl() {
  const fallback = 'http://localhost:5173'
  const raw = (process.env.CLIENT_URL || fallback).trim()
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return fallback
    }
    return parsed.origin
  } catch {
    return fallback
  }
}

router.post('/register', async (request, response) => {
  try {
    const name = String(request.body.name || '').trim()
    const email = String(request.body.email || '').trim().toLowerCase()
    const password = String(request.body.password || '')

    if (name.length < 2 || name.length > 60) {
      return response.status(400).json({ message: 'Name must be between 2 and 60 characters.' })
    }
    if (!EMAIL_PATTERN.test(email) || email.length > 120) {
      return response.status(400).json({ message: 'Please enter a valid email address.' })
    }
    if (password.length < 6 || password.length > 128) {
      return response.status(400).json({ message: 'Password must be between 6 and 128 characters.' })
    }

    const existing = await User.findOne({ email })
    if (existing) {
      const msg = existing.authProvider === 'google'
        ? 'An account with this email already exists via Google Sign-In. Please continue with Google.'
        : 'An account with this email already exists.'
      return response.status(409).json({ message: msg })
    }

    const passwordHash = await bcrypt.hash(password, 10)
    const user = await User.create({
      name,
      email,
      passwordHash,
      authProvider: 'local',
      providers: [{ provider: 'local' }]
    })

    const token = signAuthToken(user)
    return response.status(201).json({ token, user: formatUser(user) })
  } catch (error) {
    if (error.code === 11000) {
      return response.status(409).json({ message: 'An account with this email already exists.' })
    }
    if (error.name === 'ValidationError') {
      return response.status(400).json({ message: 'Please check your account details and try again.' })
    }
    return response.status(500).json({ message: 'Could not create account.' })
  }
})

router.post('/login', async (request, response) => {
  try {
    const email = String(request.body.email || '').trim().toLowerCase()
    const password = String(request.body.password || '')

    if (!EMAIL_PATTERN.test(email) || !password) {
      return response.status(400).json({ message: 'Please enter your email and password.' })
    }

    const user = await User.findOne({ email }).select('+passwordHash')
    if (!user) {
      return response.status(401).json({ message: 'Invalid email or password.' })
    }

    if (!user.passwordHash) {
      return response.status(400).json({ message: 'This account uses Google Sign-In. Please click "Continue with Google".' })
    }

    const isMatch = user.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false
    if (!isMatch) {
      return response.status(401).json({ message: 'Invalid email or password.' })
    }

    const token = signAuthToken(user)
    return response.status(200).json({ token, user: formatUser(user) })
  } catch {
    return response.status(500).json({ message: 'Could not sign in right now.' })
  }
})

router.get('/me', requireAuth, (request, response) => {
  response.status(200).json({ user: request.user })
})

router.post('/logout', (_request, response) => {
  response.status(200).json({ message: 'Signed out successfully.' })
})

router.get('/google', (request, response, next) => {
  const clientUrl = getSafeClientUrl()
  if (!isGoogleOAuthConfigured()) {
    return response.redirect(`${clientUrl}/?authError=${encodeURIComponent('Google OAuth is not configured on the server yet.')}`)
  }

  return passport.authenticate('google', {
    scope: ['profile', 'email'],
    prompt: 'select_account',
    session: false
  })(request, response, next)
})

router.get('/google/callback', (request, response, next) => {
  const clientUrl = getSafeClientUrl()
  if (!isGoogleOAuthConfigured()) {
    return response.redirect(`${clientUrl}/?authError=${encodeURIComponent('Google OAuth is not configured on the server yet.')}`)
  }

  return passport.authenticate('google', { session: false }, (error, user, info) => {
    if (error || !user) {
      const message = info?.message || 'Google authentication failed. Please try again.'
      return response.redirect(`${clientUrl}/?authError=${encodeURIComponent(message)}`)
    }

    try {
      const token = signAuthToken(user)
      return response.redirect(`${clientUrl}/#token=${encodeURIComponent(token)}`)
    } catch {
      return response.redirect(`${clientUrl}/?authError=${encodeURIComponent('Server authentication configuration is incomplete.')}`)
    }
  })(request, response, next)
})

export default router
