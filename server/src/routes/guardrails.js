import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { getGuardrailsOverview, simulateGuardrails } from '../controllers/guardrails.controller.js'

const router = express.Router()
router.use(requireAuth)
router.get('/overview', getGuardrailsOverview)
router.post('/simulate', simulateGuardrails)

export default router
