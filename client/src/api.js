const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const JSON_HEADERS = { 'Content-Type': 'application/json' }
const DEFAULT_TIMEOUT_MS = readTimeout(import.meta.env.VITE_API_TIMEOUT_MS, 90000)
const UPLOAD_TIMEOUT_MS = readTimeout(import.meta.env.VITE_UPLOAD_TIMEOUT_MS, 180000)
const activeRequests = new Map()
const requestListeners = new Set()
let requestSequence = 0
let requestSnapshot = { count: 0, detail: '' }

function publishRequestState() {
  const details = [...activeRequests.values()]
  requestSnapshot = { count: details.length, detail: details.at(-1) || '' }
  requestListeners.forEach(listener => listener())
}

export function subscribeToApiRequests(listener) {
  requestListeners.add(listener)
  return () => requestListeners.delete(listener)
}

export function getApiRequestSnapshot() {
  return requestSnapshot
}

function readTimeout(value, fallback) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 5000 && parsed <= 300000 ? parsed : fallback
}

export class ApiRequestError extends Error {
  constructor(message, { code, outcomeUnknown = false, operation = 'request' } = {}) {
    super(message)
    this.name = 'ApiRequestError'
    this.code = code || 'API_ERROR'
    this.outcomeUnknown = outcomeUnknown
    this.operation = operation
  }
}

const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))

export async function apiRequest(url, init = {}, options = {}) {
  const method = String(init.method || 'GET').toUpperCase()
  const canRetry = method === 'GET'
  const maxAttempts = canRetry ? 2 : 1
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS
  const operation = options.operation || 'request'
  const mutation = options.mutating ?? !['GET', 'HEAD', 'OPTIONS'].includes(method)
  const detail = options.loadingMessage || (operation !== 'request'
    ? `${operation[0].toUpperCase()}${operation.slice(1)}…`
    : mutation ? 'Saving your changes…' : method === 'GET' ? 'Loading your information…' : 'Working on your request…')
  const requestId = ++requestSequence
  activeRequests.set(requestId, detail)
  publishRequestState()

  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const controller = new AbortController()
      let timedOut = false
      const timeout = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
      try {
        const response = await fetch(url, { ...init, signal: controller.signal })
        clearTimeout(timeout)
        if (canRetry && attempt + 1 < maxAttempts && [502, 503, 504].includes(response.status)) {
          await pause(500 * (attempt + 1))
          continue
        }
        return response
      } catch (error) {
        clearTimeout(timeout)
        if (attempt + 1 < maxAttempts) {
          await pause(500 * (attempt + 1))
          continue
        }
        const outcomeUnknown = mutation
        if (timedOut) {
          throw new ApiRequestError(
            outcomeUnknown
              ? `We couldn't confirm whether ${operation} completed. Check its status before trying again.`
              : 'Sprout is taking longer than expected. The service may be waking up. Please try again.',
            { code: 'API_TIMEOUT', outcomeUnknown, operation }
          )
        }
        throw new ApiRequestError(
          outcomeUnknown
            ? `We couldn't confirm whether ${operation} completed because the connection was interrupted. Check its status before trying again.`
            : 'We couldn’t connect to Sprout. Check your connection and try again.',
          { code: 'API_NETWORK_ERROR', outcomeUnknown, operation }
        )
      }
    }
  } finally {
    activeRequests.delete(requestId)
    publishRequestState()
  }
}

export const authApi = {
  me: (token) => apiRequest(`${API_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  login: (payload) => apiRequest(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload)
  }, { loadingMessage: 'Signing you in…' }),
  register: (payload) => apiRequest(`${API_URL}/api/auth/register`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload)
  }, { loadingMessage: 'Creating your account…' }),
  googleUrl: () => `${API_URL}/api/auth/google`,
  logout: (token) => apiRequest(`${API_URL}/api/auth/logout`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  }, { loadingMessage: 'Signing you out…' })
}

export const profileApi = {
  get: (token) => apiRequest(`${API_URL}/api/profile`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  save: (token, profile) => apiRequest(`${API_URL}/api/profile`, {
    method: 'POST',
    headers: {
      ...JSON_HEADERS,
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(profile)
  })
}
export const profileBudgetApi = {
  get: token => apiRequest(`${API_URL}/api/profile/budgets`, { headers: { Authorization: `Bearer ${token}` } }),
  save: (token, categoryBudgets, alertThresholds) => apiRequest(`${API_URL}/api/profile/budgets`, {
    method: 'PUT', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ categoryBudgets, alertThresholds })
  })
}

export const transactionApi = {
  list: (token, query = {}) => apiRequest(`${API_URL}/api/transactions?${new URLSearchParams(query)}`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  create: (token, transaction) => apiRequest(`${API_URL}/api/transactions`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` },
    body: JSON.stringify(transaction)
  }),
  update: (token, id, transaction) => apiRequest(`${API_URL}/api/transactions/${id}`, {
    method: 'PATCH', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(transaction)
  }),
  remove: (token, id) => apiRequest(`${API_URL}/api/transactions/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }, { operation: 'deleting this transaction' }),
  extract: (token, file) => { const body = new FormData(); body.append('file', file); return apiRequest(`${API_URL}/api/transactions/extract`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body }, { timeoutMs: UPLOAD_TIMEOUT_MS, operation: 'reading this document', mutating: false }) },
  previewCsv: (token, file) => { const body = new FormData(); body.append('file', file); return apiRequest(`${API_URL}/api/transactions/csv/preview`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body }, { timeoutMs: UPLOAD_TIMEOUT_MS, operation: 'processing this statement', mutating: false }) },
  csvDuplicates: (token, transactions) => apiRequest(`${API_URL}/api/transactions/csv/duplicates`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ transactions }) }, { operation: 'checking statement rows for duplicates', mutating: false }),
  csvImport: (token, transactions) => apiRequest(`${API_URL}/api/transactions/csv/import`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ transactions }) }, { operation: 'importing transactions' })
}

export const microSavingsApi = {
  getRules: token => apiRequest(`${API_URL}/api/micro-savings/rules`, { headers: { Authorization: `Bearer ${token}` } }),
  updateRules: (token, rules) => apiRequest(`${API_URL}/api/micro-savings/rules`, {
    method: 'PUT', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(rules)
  }),
  saveChallenge: (token, challenge) => apiRequest(`${API_URL}/api/micro-savings/challenge`, {
    method: 'PUT', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(challenge)
  }),
  challengeStatus: (token, status) => apiRequest(`${API_URL}/api/micro-savings/challenge/status`, {
    method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ status })
  }),
  finalizeDay: (token, localDate = '') => apiRequest(`${API_URL}/api/micro-savings/finalize-day`, {
    method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ localDate })
  })
}

export const dashboardApi = { summary: token => apiRequest(`${API_URL}/api/dashboard/summary`, { headers: { Authorization: `Bearer ${token}` } }) }
export const cashFlowApi = { get: token => apiRequest(`${API_URL}/api/finance/cash-flow`, { headers: { Authorization: `Bearer ${token}` } }) }
export const investmentApi = {
  overview: token => apiRequest(`${API_URL}/api/investment/overview`, { headers: { Authorization: `Bearer ${token}` } }, { timeoutMs: readTimeout(import.meta.env.VITE_ML_TIMEOUT_MS, 150000), operation: 'loading the savings estimate' }),
  scenarios: token => apiRequest(`${API_URL}/api/investment/scenarios`, { headers: { Authorization: `Bearer ${token}` } }),
  recommend: (token, options) => apiRequest(`${API_URL}/api/investment/recommend`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(options) }, { operation: 'checking the investment options', mutating: false }),
  simulate: (token, inputs) => apiRequest(`${API_URL}/api/investment/simulate`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(inputs) }, { operation: 'calculating investment scenarios', mutating: false })
}

export const guardrailsApi = {
  overview: token => apiRequest(`${API_URL}/api/guardrails/overview`, { headers: { Authorization: `Bearer ${token}` } }),
  simulate: (token, inputs) => apiRequest(`${API_URL}/api/guardrails/simulate`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(inputs) }, { operation: 'calculating this what-if scenario', mutating: false })
}

export const savingsApi = {
  list: token => apiRequest(`${API_URL}/api/savings`, { headers: { Authorization: `Bearer ${token}` } }),
  create: (token, entry) => apiRequest(`${API_URL}/api/savings`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(entry) }, { operation: 'adding a savings contribution' }),
  liquidity: token => apiRequest(`${API_URL}/api/savings/liquidity`, { headers: { Authorization: `Bearer ${token}` } }),
  confirmWithdrawal: (token, confirmation) => apiRequest(`${API_URL}/api/savings/liquidity/confirm`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(confirmation) }, { operation: 'confirming this savings withdrawal' }),
  declineWithdrawal: (token, response) => apiRequest(`${API_URL}/api/savings/liquidity/decline`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(response) }, { operation: 'recording your savings choice' })
}
