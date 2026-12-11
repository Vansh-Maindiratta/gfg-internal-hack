import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { microSavingsService } from '../services/micro-savings.service.js'

const router = express.Router()
router.use(requireAuth)

router.get('/rules', async (request, response, next) => {
  try { return response.json(await microSavingsService.getStatus(request.user.id, request.user.email)) }
  catch (error) { return next(error) }
})

router.put('/rules', async (request, response, next) => {
  try { return response.json(await microSavingsService.updateRules(request.user.id, request.body, request.user.email)) }
  catch (error) { return next(error) }
})

router.put('/challenge', async (request, response, next) => {
  try { return response.json(await microSavingsService.saveChallenge(request.user.id, request.body, request.user.email)) }
  catch (error) { return next(error) }
})

router.post('/challenge/status', async (request, response, next) => {
  try { return response.json(await microSavingsService.setChallengeStatus(request.user.id, request.user.email, request.body?.status)) }
  catch (error) { return next(error) }
})

router.post('/finalize-day', async (request, response, next) => {
  try { return response.json(await microSavingsService.finalizeDay(request.user.id, request.user.email, request.body?.localDate)) }
  catch (error) { return next(error) }
})

export default router
