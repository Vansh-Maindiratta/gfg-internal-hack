const categories = ['Food', 'Transport', 'Housing', 'Education', 'Shopping', 'Health', 'Entertainment', 'Savings', 'Salary', 'Allowance', 'Other']

export function parseCsvAmount(value) {
  const raw = String(value || '').trim()
  if (!raw) return 0
  const negative = /^\(.*\)$/.test(raw) || /^-/.test(raw)
  const amount = Number(raw.replace(/[₹,$\s()]/g, '').replace(/^(?:INR|Rs\.?)\s*/i, ''))
  return Number.isFinite(amount) ? Math.abs(amount) * (negative ? -1 : 1) : 0
}

export function parseCsvDate(value) {
  const text = String(value || '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10)
  const dayFirstNamed = text.match(/^(\d{1,2})[- /]([A-Za-z]{3,9})[- /,]?(\d{2,4})$/)
  const monthFirstNamed = text.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})$/)
  if (dayFirstNamed || monthFirstNamed) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    const match = dayFirstNamed || monthFirstNamed
    const month = months.indexOf((dayFirstNamed ? match[2] : match[1]).slice(0, 3).toLowerCase())
    const day = Number(dayFirstNamed ? match[1] : match[2])
    const rawYear = Number(match[3])
    const year = rawYear < 100 ? 2000 + rawYear : rawYear
    const date = new Date(Date.UTC(year, month, day))
    return month >= 0 && date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : ''
  }
  const parts = text.split(/[/-]/).map(Number)
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return ''
  let [day, month, year] = parts
  if (day > 999) [year, month, day] = parts
  if (year < 100) year += 2000
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : ''
}

export function mapCsvRow(row, headers, mapping) {
  const value = key => { const header = mapping[key]; const index = headers.indexOf(header); return index < 0 ? '' : row.cells[index] || '' }
  const debit = parseCsvAmount(value('debit'))
  const credit = parseCsvAmount(value('credit'))
  const signed = parseCsvAmount(value('amount'))
  const rawType = value('type').toLowerCase()
  let type = /credit|deposit|received|income|\bcr\b/.test(rawType) ? 'income' : /debit|withdraw|paid|expense|\bdr\b/.test(rawType) ? 'expense' : ''
  if (debit !== 0 && credit === 0) type = 'expense'
  if (credit !== 0 && debit === 0) type = 'income'
  if (!type && signed < 0) type = 'expense'
  const amount = Math.abs(credit || debit || signed)
  const statusText = value('paymentStatus').toLowerCase()
  const paymentStatus = /unpaid|pending|due/.test(statusText) ? 'unpaid' : /failed|declined|reversed|cancelled|unknown/.test(statusText) ? 'unknown' : /paid|success|complete|posted|settled/.test(statusText) || !statusText ? 'paid' : 'unknown'
  return {
    amount, type, category: categories.includes(value('category')) ? value('category') : 'Other', transactionDate: parseCsvDate(value('date')),
    description: value('description') || value('merchant'), merchant: value('merchant') || value('description'),
    transactionReference: value('reference'), paymentStatus, source: 'import'
  }
}
