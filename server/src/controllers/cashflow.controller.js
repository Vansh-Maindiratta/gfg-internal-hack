import { cashFlowService } from '../services/cashflow.service.js'

export async function getCashFlow(request, response, next) {
  try {
    const cashFlow = await cashFlowService.get(request.user.id, request.user.email)
    return response.status(200).json(cashFlow)
  } catch (error) { return next(error) }
}
