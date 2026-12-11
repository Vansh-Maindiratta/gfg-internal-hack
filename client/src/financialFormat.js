export function formatMoney(value) {
  if (value == null || value === '') return '—'
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '—'
  const formatted = Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })
  return `${amount < 0 ? '−' : ''}₹${formatted}`
}

export function formatRunway(days) {
  if (days == null || !Number.isFinite(Number(days))) return '—'
  const value = Number(days)
  if (value > 36500) return '100+ years'
  if (value >= 365) return `${Math.floor(value / 365)} years`
  return `${Math.round(value)} days`
}
