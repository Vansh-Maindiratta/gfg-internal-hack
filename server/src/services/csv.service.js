import { parse } from 'csv-parse/sync'

const aliases = {
  date: [/^date$/, /transaction.*date/, /value.*date/, /posting.*date/],
  description: [/^description$/, /narration/, /particulars?/, /remarks?/, /details?/],
  debit: [/^debit$/, /withdrawal/, /money.*out/, /paid.*out/],
  credit: [/^credit$/, /deposit/, /money.*in/, /paid.*in/],
  amount: [/^amount$/, /transaction.*amount/, /^value$/, /^sum$/],
  type: [/^type$/, /transaction.*type/, /dr.?cr/, /credit.?debit/],
  balance: [/balance/, /available.*funds/],
  reference: [/reference/, /utr/, /transaction.*id/, /txn.*id/],
  merchant: [/merchant/, /payee/, /payer/, /counterparty/, /beneficiary/],
  paymentStatus: [/status/, /payment.*state/]
}

const normalizeHeader = value => String(value || '').trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim()

function suggestMapping(headers) {
  const normalized = headers.map(normalizeHeader)
  const mapping = {}
  const ambiguous = []
  for (const [field, patterns] of Object.entries(aliases)) {
    if (field === 'balance') continue
    const matches = normalized.map((header, index) => ({ header, index, rank: patterns.findIndex(pattern => pattern.test(header)) })).filter(match => match.rank >= 0).sort((a, b) => a.rank - b.rank)
    if (matches.length === 1) mapping[field] = headers[matches[0].index]
    else if (matches.length > 1) ambiguous.push(field)
  }
  if (!mapping.merchant && mapping.description) mapping.merchant = mapping.description
  return { mapping, ambiguous }
}

function decode(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString('utf16le')
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer)
  if ((utf8.match(/\uFFFD/g) || []).length > 2) return new TextDecoder('windows-1252').decode(buffer)
  return utf8
}

export function parseCsvStatement(buffer) {
  const text = decode(buffer).replace(/^\uFEFF/, '')
  if (!text.trim() || text.includes('\0')) throw Object.assign(new Error('The CSV is empty or is not a readable text file.'), { status: 422 })
  let records
  try { records = parse(text, { bom: true, skip_empty_lines: true, relax_column_count: true, delimiter: [',', ';', '\t', '|'], trim: true, max_record_size: 20000 }) }
  catch (error) { throw Object.assign(new Error(`Could not parse CSV: ${error.message}`), { status: 400 }) }
  if (records.length < 2) throw Object.assign(new Error('The CSV needs a header row and at least one transaction row.'), { status: 422 })
  const headers = records[0].map((header, index) => String(header || '').trim() || `Column ${index + 1}`)
  if (headers.length > 60 || records.length > 501) throw Object.assign(new Error('CSV is limited to 60 columns and 500 transaction rows.'), { status: 413 })
  const rows = records.slice(1).map((record, index) => ({ rowNumber: index + 2, cells: headers.map((_, cellIndex) => String(record[cellIndex] ?? '').trim()) }))
    .filter(row => row.cells.some(Boolean))
  const { mapping, ambiguous } = suggestMapping(headers)
  return { documentType: 'bank_statement', headers, rows, mapping, ambiguous, totalRows: rows.length, warnings: (!mapping.amount && !(mapping.debit || mapping.credit)) ? ['Amount or debit/credit columns were not identified; choose mappings before import.'] : [] }
}

export function normalizeCsvDate(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(text)) {
    const date = new Date(`${text.slice(0, 10)}T00:00:00Z`)
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ''
  }
  const dayFirstNamed = text.match(/^(\d{1,2})[- /]([A-Za-z]{3,9})[- /,]?(\d{2,4})$/)
  const monthFirstNamed = text.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})$/)
  const named = dayFirstNamed || monthFirstNamed
  if (named) {
    const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
    const yearRaw = dayFirstNamed ? dayFirstNamed[3] : monthFirstNamed[3]
    const year = Number(yearRaw) < 100 ? 2000 + Number(yearRaw) : Number(yearRaw)
    const month = months.indexOf((dayFirstNamed ? dayFirstNamed[2] : monthFirstNamed[1]).slice(0, 3).toLowerCase())
    const day = Number(dayFirstNamed ? dayFirstNamed[1] : monthFirstNamed[2])
    if (month < 0) return ''
    const date = new Date(Date.UTC(year, month, day))
    return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : ''
  }
  const parts = text.split(/[/-]/).map(Number)
  if (parts.length !== 3 || parts.some(part => !Number.isFinite(part))) return ''
  let year, month, day
  if (parts[0] > 999) [year, month, day] = parts
  else { [day, month, year] = parts; if (year < 100) year += 2000 }
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return ''
  return date.toISOString().slice(0, 10)
}
