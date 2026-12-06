import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import mongoose from 'mongoose'
import passport from 'passport'
import { fileURLToPath } from 'node:url'
import { Profile } from './models/Profile.js'
import { configurePassport } from './config/passport.js'
import { requireAuth } from './middleware/auth.js'
import authRoutes, { getSafeClientUrl } from './routes/auth.js'

export function createApp() {
  const app = express()

  app.use(cors({
    origin: getSafeClientUrl(),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  }))
  app.use(express.json())

  configurePassport(passport)
  app.use(passport.initialize())

  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' })
  })

  app.use('/api/auth', authRoutes)

  app.get('/api/profile', requireAuth, async (request, response) => {
    try {
      const profile = await Profile.findOne({
        $or: [{ userId: request.user.id }, { email: request.user.email }]
      })
      return response.status(200).json({ profile: profile || null })
    } catch {
      return response.status(500).json({ message: 'Could not load your profile.' })
    }
  })

  app.post('/api/profile', requireAuth, async (request, response) => {
    try {
      const { name, allowance, stipend = 0, fixedBills, savingsGoal } = request.body
      const email = request.user.email
      const profileName = String(name || request.user.name || '').trim()

      const profile = await Profile.findOneAndUpdate(
        { email },
        {
          userId: request.user.id,
          name: profileName,
          email,
          allowance,
          stipend,
          fixedBills,
          savingsGoal
        },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      )
      return response.status(200).json({ message: 'Profile saved', profile })
    } catch (error) {
      if (error.name === 'ValidationError' || error.name === 'CastError') {
        return response.status(400).json({ message: 'Check the profile details and enter valid values.' })
      }
      return response.status(500).json({ message: 'Could not save the profile.' })
    }
  })

  app.use((_request, response) => response.status(404).json({ message: 'Route not found.' }))

  return app
}

async function start() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is missing. Add it to server/.env.')
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is missing. Add it to server/.env.')

  const port = process.env.PORT || 5000
  const app = createApp()

  await mongoose.connect(process.env.MONGODB_URI)
  app.listen(port, () => console.log(`Server running at http://localhost:${port}`))
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isEntryPoint) {
  start().catch(error => {
    console.error(error.message)
    process.exit(1)
  })
}
