const amountPattern = /(?:₹|Rs\.?\s*|INR\s*)?\(?\s*(-?\d[\d,]*(?:\.\d{1,2})?)\s*\)?/i
const excludedAmountLine = /sub\s*total|tax|\bGST\b|discount|previous balance|opening balance|available balance|cashback|change due|savings/i
const finalTotalLabels = [
  /amount\s*paid|paid\s*amount/i,
  /grand\s*total|invoice\s*total|bill\s*total/i,
  /total\s*(?:payable|due)|amount\s*(?:payable|due)|balance\s*due/i,
  /final\s*amount|net\s*amount|total\s*amount/i,
  /\btotal\b/i
]

function parseAmount(line) {
  const match = line.match(amountPattern)
  if (!match) return null
  const amount = Number(match[1].replace(/,/g, '').replace(/[()]/g, ''))
  return Number.isFinite(amount) && amount > 0 && amount <= 1000000000 ? amount : null
}

function parseDate(text, includeDue = false) {
  const lines = text.split('\n').filter(line => includeDue || !/due\s*date|pay\s*by/i.test(line))
  const dateLine = lines.find(line => /invoice\s*date|bill\s*date|transaction\s*date|date\s*[:\-]/i.test(line)) || lines.find(line => /\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b|\b\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}\b|\b[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}\b/.test(line))
  if (!dateLine) return ''
  const match = dateLine.match(/\b(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})\b/)
  if (!match) return ''
  let date
  const value = match[1]
  if (/^\d{4}-/.test(value)) date = new Date(`${value}T00:00:00Z`)
  else if (/\s/.test(value)) {
    const dayFirst = value.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/)
    const monthFirst = value.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/)
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    const parts = dayFirst ? [Number(dayFirst[3]), months.indexOf(dayFirst[2].slice(0, 3).toLowerCase()), Number(dayFirst[1])] : monthFirst ? [Number(monthFirst[3]), months.indexOf(monthFirst[1].slice(0, 3).toLowerCase()), Number(monthFirst[2])] : []
    if (parts.length === 3 && parts[1] >= 0) date = new Date(Date.UTC(parts[0], parts[1], parts[2]))
    else date = new Date(value)
  }
  else {
    const parts = value.split(/[/-]/).map(Number)
    let year, month, day
    if (parts[0] > 999) [year, month, day] = parts
    else { [day, month, year] = parts; if (year < 100) year += 2000 }
    date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''
  }
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ''
}

function extractMerchant(lines) {
  const labelled = lines.find(line => /^(?:(?:money\s+)?received from|paid to|sent to|merchant|store|billed to|payee|from|to)\s*[:\-]?\s*\S+/i.test(line))
  if (labelled) return labelled.replace(/^(?:(?:money\s+)?received from|paid to|sent to|merchant|store|billed to|payee|from|to)\s*[:\-]?\s*/i, '').slice(0, 120)
  return (lines.find(line => line.length >= 3 && line.length <= 80 && !/\d{4,}|invoice|receipt|tax invoice|gstin|date\s*[:\-]|bill no|invoice no/i.test(line) && !excludedAmountLine.test(line)) || '').slice(0, 120)
}

function extractItems(lines) {
  const items = []
  for (const line of lines) {
    if (excludedAmountLine.test(line) || /grand\s*total|amount\s*(?:due|paid|payable)|invoice\s*total|bill\s*total/i.test(line)) continue
    const match = line.match(/^(.{2,60}?)\s+(?:₹|Rs\.?\s*)?([\d,]+\.\d{1,2})\s*$/i)
    if (!match) continue
    const amount = Number(match[2].replace(/,/g, ''))
    if (Number.isFinite(amount) && amount > 0) items.push({ name: match[1].trim(), amount })
    if (items.length >= 30) break
  }
  return items
}

export function parseFinancialDocument(rawText) {
  const text = String(rawText || '').replace(/\r/g, '\n').replace(/\u00a0/g, ' ')
  const lines = text.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (!lines.length) throw Object.assign(new Error('The document contains no readable text. Try a clearer file or enter the details manually.'), { status: 422 })
  const isUpi = /\bUPI\b|\bVPA\b|Google Pay|PhonePe|Paytm|BHIM/i.test(text)
  const isBill = /invoice|tax invoice|bill\b|receipt|subtotal|grand total|GSTIN|amount payable/i.test(text)
  const documentType = isUpi ? 'upi_receipt' : isBill ? 'bill' : 'financial_document'

  const candidates = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (excludedAmountLine.test(line)) continue
    const amount = parseAmount(line)
    if (amount == null) continue
    const labelIndex = finalTotalLabels.findIndex(label => label.test(line))
    if (labelIndex !== -1) candidates.push({ amount, labelIndex, line })
    else if (isUpi && /^(?:₹|Rs\.?\s*|INR\s*)\s*\d/i.test(line) && (index > 0 && /paid|sent|received|to\b/i.test(lines[index - 1]) || /successful|completed/i.test(text))) candidates.push({ amount, labelIndex: -1, line })
  }
  candidates.sort((a, b) => a.labelIndex - b.labelIndex)
  const totalCandidate = candidates[0]
  const explicitPaid = /payment\s+(?:successful|complete|completed|received)|transaction\s+(?:successful|complete|completed)|paid\s+successfully|amount\s+paid|total\s+paid|paid\s+to\b|\bpaid\s+on\b|received\s+from|\bcredited\b/i.test(text)
  const explicitUnpaid = /unpaid|overdue|payment\s+pending|amount\s+due|balance\s+due|pay\s+by|due\s+date/i.test(text)
  const paymentStatus = explicitUnpaid && !explicitPaid ? 'unpaid' : explicitPaid ? 'paid' : 'unknown'
  const statusMatch = text.match(/\b(success|successful|completed|pending|failed|unpaid|paid)\b/i)
  const referenceLine = lines.find(line => /upi ref|utr|transaction\s*(?:id|ref)|reference\s*(?:no|number)/i.test(line)) || ''
  const transactionReference = referenceLine.match(/[A-Z0-9]{8,}/i)?.[0] || ''
  const invoiceLine = lines.find(line => /invoice\s*(?:no|number|#)|bill\s*(?:no|number|#)/i.test(line)) || ''
  const invoiceNumber = invoiceLine.match(/(?:no\.?|number|#|:)?\s*([A-Z0-9][A-Z0-9/-]{3,})\s*$/i)?.[1] || ''
  const time = text.match(/\b(\d{1,2}:\d{2}[ \t]?(?:am|pm)?)\b/i)?.[1] || ''
  const upiId = text.match(/[\w.-]+@[\w.-]+/)?.[0] || ''
  const subtotalLine = lines.find(line => /sub\s*total/i.test(line)) || ''
  const taxLine = lines.find(line => /\b(?:tax|GST|CGST|SGST|IGST)\b/i.test(line) && !/GSTIN/i.test(line)) || ''
  const dueLine = lines.find(line => /due\s*date|pay\s*by/i.test(line)) || ''
  const dueDate = dueLine ? parseDate(dueLine, true) : ''
  const paidLine = lines.find(line => /amount\s*paid|paid\s*amount/i.test(line)) || ''
  const amountPaid = parseAmount(paidLine)
  const merchant = extractMerchant(lines)

  return {
    documentType,
    extractedData: {
      amount: amountPaid ?? totalCandidate?.amount ?? null,
      subtotal: parseAmount(subtotalLine),
      tax: parseAmount(taxLine),
      discount: parseAmount(lines.find(line => /discount/i.test(line)) || ''),
      merchant,
      date: parseDate(text),
      dueDate,
      time,
      transactionReference: isUpi ? transactionReference : '',
      invoiceNumber,
      upiId,
      paymentMethod: /upi/i.test(text) ? 'UPI' : /credit card/i.test(text) ? 'Credit card' : /debit card/i.test(text) ? 'Debit card' : /cash/i.test(text) ? 'Cash' : '',
      paymentStatus,
      status: statusMatch?.[1]?.toLowerCase() || paymentStatus,
      type: /received from|credited|money received/i.test(text) ? 'income' : 'expense',
      items: extractItems(lines)
    },
    missingFields: ['amount', 'merchant', 'date'].filter(field => field === 'amount' ? (amountPaid ?? totalCandidate?.amount) == null : !({ merchant, date: parseDate(text) })[field]),
    rawText: text
  }
}
