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
  list: (token) => fetch(`${API_URL}/api/transactions`, {
    headers: { Authorization: `Bearer ${token}` }
  }),
  create: (token, transaction) => fetch(`${API_URL}/api/transactions`, {
    method: 'POST',
    headers: { ...JSON_HEADERS, Authorization: `Bearer ${token}` },
    body: JSON.stringify(transaction)
  })
}
