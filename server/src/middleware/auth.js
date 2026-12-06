import jwt from 'jsonwebtoken'
import { User, formatUser } from '../models/User.js'

function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    throw new Error('JWT_SECRET is missing. Add it to server/.env.')
  }
  return secret
}

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      email: user.email,
      authProvider: user.authProvider
    },
    getJwtSecret(),
    { expiresIn: '7d' }
  )
}

export async function requireAuth(request, response, next) {
  try {
    const authHeader = request.headers.authorization || ''
    if (!authHeader.startsWith('Bearer ')) {
      return response.status(401).json({ message: 'Authentication required.' })
    }

    const token = authHeader.slice(7).trim()
    if (!token) {
      return response.status(401).json({ message: 'Authentication required.' })
    }

    const payload = jwt.verify(token, getJwtSecret())
    const user = await User.findById(payload.sub)
    if (!user) {
      return response.status(401).json({ message: 'Session is no longer valid. Please sign in again.' })
    }

    request.user = formatUser(user)
    return next()
  } catch (error) {
    if (error.message?.includes('JWT_SECRET')) {
      return response.status(500).json({ message: 'Server authentication configuration is incomplete.' })
    }
    return response.status(401).json({ message: 'Invalid or expired session. Please sign in again.' })
  }
}
