import { Strategy as GoogleStrategy } from 'passport-google-oauth20'
import { User } from '../models/User.js'

function hasConfiguredValue(value) {
  return Boolean(value && !value.trim().startsWith('<'))
}

export function isGoogleOAuthConfigured() {
  return (
    hasConfiguredValue(process.env.GOOGLE_CLIENT_ID) &&
    hasConfiguredValue(process.env.GOOGLE_CLIENT_SECRET) &&
    hasConfiguredValue(process.env.GOOGLE_CALLBACK_URL)
  )
}

export function configurePassport(passport) {
  if (!isGoogleOAuthConfigured()) {
    return false
  }

  passport.use(
    new GoogleStrategy(
      {
        clientID: process.env.GOOGLE_CLIENT_ID,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET,
        callbackURL: process.env.GOOGLE_CALLBACK_URL
      },
      async (_accessToken, _refreshToken, profile, done) => {
        try {
          const primaryEmail = profile.emails?.[0]
          const email = primaryEmail?.value ? primaryEmail.value.trim().toLowerCase() : ''
          const isEmailVerified = profile._json?.email_verified === true || primaryEmail?.verified === true

          if (!email || !isEmailVerified) {
            return done(null, false, { message: 'Google account email is missing or not verified.' })
          }

          let user = await User.findOne({ googleId: profile.id })
          if (user) {
            const nextAvatar = profile.photos?.[0]?.value || user.avatar || ''
            if (nextAvatar !== user.avatar) {
              user.avatar = nextAvatar
              await user.save()
            }
            return done(null, user)
          }

          const existingByEmail = await User.findOne({ email })
          if (existingByEmail) {
            if (existingByEmail.authProvider === 'local' || !existingByEmail.googleId) {
              return done(null, false, {
                message: 'An account with this email already exists using password login. Please sign in with your email and password.'
              })
            }
            return done(null, false, {
              message: 'This email is already associated with another Google account.'
            })
          }

          const displayName = (profile.displayName || email.split('@')[0] || 'Student').trim()
          const safeName = displayName.length >= 2 ? displayName.slice(0, 60) : `${displayName} User`.slice(0, 60)

          user = await User.create({
            name: safeName,
            email,
            googleId: profile.id,
            avatar: profile.photos?.[0]?.value || '',
            authProvider: 'google'
          })

          return done(null, user)
        } catch (error) {
          return done(error)
        }
      }
    )
  )

  return true
}
