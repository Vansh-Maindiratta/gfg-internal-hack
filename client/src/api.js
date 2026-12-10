const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'
const JSON_HEADERS = { 'Content-Type': 'application/json' }

export const authApi = {
  me: (token) => fetch(`${API_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  login: (payload) => fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload)
  }),
  register: (payload) => fetch(`${API_URL}/api/auth/register`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload)
  }),
  googleUrl: () => `${API_URL}/api/auth/google`,
  logout: (token) => fetch(`${API_URL}/api/auth/logout`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  })
}

export const profileApi = {
  get: (token) => fetch(`${API_URL}/api/profile`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  save: (token, profile) => fetch(`${API_URL}/api/profile`, {
    method: 'POST',
    headers: {
      ...JSON_HEADERS,
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(profile)
  })
}

export const transactionApi = {
  list: (token, query = {}) => fetch(`${API_URL}/api/transactions?${new URLSearchParams(query)}`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  create: (token, transaction) => fetch(`${API_URL}/api/transactions`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` },
    body: JSON.stringify(transaction)
  }),
  update: (token, id, transaction) => fetch(`${API_URL}/api/transactions/${id}`, {
    method: 'PATCH', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(transaction)
  }),
  remove: (token, id) => fetch(`${API_URL}/api/transactions/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }),
  extract: (token, file) => { const body = new FormData(); body.append('file', file); return fetch(`${API_URL}/api/transactions/extract`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body }) },
  previewCsv: (token, file) => { const body = new FormData(); body.append('file', file); return fetch(`${API_URL}/api/transactions/csv/preview`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body }) },
  csvDuplicates: (token, transactions) => fetch(`${API_URL}/api/transactions/csv/duplicates`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ transactions }) }),
  csvImport: (token, transactions) => fetch(`${API_URL}/api/transactions/csv/import`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ transactions }) })
}

export const microSavingsApi = {
  getRules: token => fetch(`${API_URL}/api/micro-savings/rules`, { headers: { Authorization: `Bearer ${token}` } }),
  updateRules: (token, rules) => fetch(`${API_URL}/api/micro-savings/rules`, {
    method: 'PUT', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(rules)
  }),
  finalizeDay: (token, localDate = '') => fetch(`${API_URL}/api/micro-savings/finalize-day`, {
    method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify({ localDate })
  })
}

export const dashboardApi = { summary: token => fetch(`${API_URL}/api/dashboard/summary`, { headers: { Authorization: `Bearer ${token}` } }) }
export const cashFlowApi = { get: token => fetch(`${API_URL}/api/finance/cash-flow`, { headers: { Authorization: `Bearer ${token}` } }) }
export const investmentApi = {
  overview: token => fetch(`${API_URL}/api/investment/overview`, { headers: { Authorization: `Bearer ${token}` } }),
  recommend: (token, options) => fetch(`${API_URL}/api/investment/recommend`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(options) }),
  simulate: (token, inputs) => fetch(`${API_URL}/api/investment/simulate`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(inputs) })
}

export const guardrailsApi = {
  overview: token => fetch(`${API_URL}/api/guardrails/overview`, { headers: { Authorization: `Bearer ${token}` } }),
  simulate: (token, inputs) => fetch(`${API_URL}/api/guardrails/simulate`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(inputs) })
}

export const savingsApi = {
  list: token => fetch(`${API_URL}/api/savings`, { headers: { Authorization: `Bearer ${token}` } }),
  create: (token, entry) => fetch(`${API_URL}/api/savings`, { method: 'POST', headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` }, body: JSON.stringify(entry) })
}
