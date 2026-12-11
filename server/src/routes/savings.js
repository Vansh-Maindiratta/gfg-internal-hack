import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { savingsLiquidityService } from '../services/savings-liquidity.service.js'

const router = express.Router()
router.use(requireAuth)

router.get('/', async (request, response, next) => {
  try { return response.json(await savingsLiquidityService.history(request.user.id)) }
  catch (error) { return next(error) }
})

router.post('/', async (request, response, next) => {
  try { return response.status(201).json({ transaction: await savingsLiquidityService.deposit(request.user.id, request.body) }) }
  catch (error) { return next(error) }
})

router.get('/liquidity', async (request, response, next) => {
  try { return response.json(await savingsLiquidityService.overview(request.user.id, request.user.email)) }
  catch (error) { return next(error) }
})

router.post('/liquidity/confirm', async (request, response, next) => {
  try { return response.status(201).json({ transaction: await savingsLiquidityService.confirm(request.user.id, request.user.email, request.body) }) }
  catch (error) { return next(error) }
})

router.post('/liquidity/decline', async (request, response, next) => {
  try { return response.json(await savingsLiquidityService.decline(request.user.id, request.user.email, request.body)) }
  catch (error) { return next(error) }
})

export default router
