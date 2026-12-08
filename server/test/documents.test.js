import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { parseFinancialDocument } from '../src/services/document-parser.js'
import { normalizeCsvDate, parseCsvStatement } from '../src/services/csv.service.js'
import { ocrService } from '../src/services/ocr.service.js'
import { extractPdfText } from '../src/services/pdf.service.js'
import { mapCsvRow } from '../../client/src/csvMapping.js'

after(async () => { await ocrService.shutdown() })

function makePdf(objects) {
  const chunks = [Buffer.from('%PDF-1.4\n')]
  const offsets = [0]
  let length = chunks[0].length
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(length)
    const object = Buffer.isBuffer(objects[index]) ? objects[index] : Buffer.from(`${index + 1} 0 obj\n${objects[index]}\nendobj\n`)
    chunks.push(object); length += object.length
  }
  const xrefOffset = length
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  xref += offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  chunks.push(Buffer.from(xref))
  return Buffer.concat(chunks)
}

function textPdf(lines) {
  const commands = lines.map((line, index) => `(${line}) Tj 0 -30 Td`).join('\n')
  const stream = `BT /F1 18 Tf 50 750 Td ${commands} ET`
  return makePdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ])
}

function scannedPdf(jpeg, width, height) {
  const stream = 'q 500 0 0 300 50 400 cm /Im0 Do Q'
  const image = Buffer.concat([Buffer.from(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from('\nendstream\nendobj\n')])
  return makePdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    image
  ])
}

test('extracts a grocery bill without payment-success wording and prioritizes its grand total', () => {
  const result = parseFinancialDocument(`ABC Supermarket\nDate: 08/12/2026\nMilk 60.00\nBread 40.00\nEggs 80.00\nSubtotal 180.00\nGST 9.00\nGrand Total 189.00`)
  assert.equal(result.documentType, 'bill')
  assert.equal(result.extractedData.amount, 189)
  assert.equal(result.extractedData.subtotal, 180)
  assert.equal(result.extractedData.tax, 9)
  assert.equal(result.extractedData.merchant, 'ABC Supermarket')
  assert.equal(result.extractedData.date, '2026-12-08')
  assert.equal(result.extractedData.paymentStatus, 'unknown')
  assert.deepEqual(result.extractedData.items, [{ name: 'Milk', amount: 60 }, { name: 'Bread', amount: 40 }, { name: 'Eggs', amount: 80 }])
})

test('marks due invoices unpaid and avoids treating subtotal, GST or prior balance as total', () => {
  const result = parseFinancialDocument('City Power Bill\nInvoice No: INV-2026-8821\nInvoice Date: 2026-12-01\nDue Date: 2026-12-21\nSubtotal ₹900.00\nGST ₹162.00\nAmount Due ₹1,062.00\nPrevious Balance ₹2,000.00')
  assert.equal(result.extractedData.amount, 1062)
  assert.equal(result.extractedData.paymentStatus, 'unpaid')
  assert.equal(result.extractedData.date, '2026-12-01')
  assert.equal(result.extractedData.dueDate, '2026-12-21')
  assert.equal(result.extractedData.invoiceNumber, 'INV-2026-8821')
})

test('uses an explicitly paid amount ahead of invoice total and keeps a payment date separate from its due date', () => {
  const result = parseFinancialDocument('Market Receipt\nInvoice Date: 2026-12-01\nDue Date: 2026-12-20\nGrand Total ₹220.00\nAmount Paid ₹200.00\nDiscount ₹20.00')
  assert.equal(result.extractedData.amount, 200)
  assert.equal(result.extractedData.date, '2026-12-01')
  assert.equal(result.extractedData.dueDate, '2026-12-20')
  assert.equal(result.extractedData.paymentStatus, 'paid')
})

test('returns partial fields for a UPI receipt and does not require every label', () => {
  const result = parseFinancialDocument('PhonePe\nPaid to ABC Store\n₹250.00\nUPI Ref No: UPI12345678\n08 Dec 2026 14:30\nPayment Successful')
  assert.equal(result.documentType, 'upi_receipt')
  assert.equal(result.extractedData.amount, 250)
  assert.equal(result.extractedData.transactionReference, 'UPI12345678')
  assert.equal(result.extractedData.paymentStatus, 'paid')
  assert.equal(result.extractedData.date, '2026-12-08')
})

test('returns partial extracted data for readable documents missing core fields', () => {
  const result = parseFinancialDocument('Hostel office\nPlease keep this invoice for your records')
  assert.equal(result.extractedData.amount, null)
  assert.deepEqual(result.missingFields, ['amount', 'date'])
})

test('parses quoted CSV rows with debit, credit, balance, references and alternate delimiters', () => {
  const csv = Buffer.from('Transaction Date,Description,Debit,Credit,Balance,UTR\n08/12/2026,"Cafe, lunch",250.00,,1750.00,UTR12345678\n09/12/2026,Scholarship,,5000.00,6750.00,UTR22345678')
  const result = parseCsvStatement(csv)
  assert.equal(result.documentType, 'bank_statement')
  assert.equal(result.totalRows, 2)
  assert.equal(result.mapping.date, 'Transaction Date')
  assert.equal(result.mapping.debit, 'Debit')
  assert.equal(result.mapping.credit, 'Credit')
  assert.equal(result.mapping.balance, undefined)
  assert.equal(result.rows[0].cells[1], 'Cafe, lunch')
  assert.deepEqual(parseCsvStatement(Buffer.from('Date;Narration;Amount\n08-12-2026;Bus;45.00')).headers, ['Date', 'Narration', 'Amount'])
  assert.equal(normalizeCsvDate('08/12/2026'), '2026-12-08')
  assert.equal(normalizeCsvDate('08-Dec-2026'), '2026-12-08')
  const ambiguous = parseCsvStatement(Buffer.from('Date,Transaction Date,Amount\n08/12/2026,2026-12-08,250'))
  assert.equal(ambiguous.mapping.date, undefined)
  assert.ok(ambiguous.ambiguous.includes('date'))
  assert.throws(() => parseCsvStatement(Buffer.from('Date,Description\n"unfinished quote')))
})

test('maps signed amounts and separate debit/credit columns without using the running balance', () => {
  const signed = mapCsvRow({ cells: ['08/12/2026', 'Cafe lunch', '-250.00', '9000.00'] }, ['Date', 'Narration', 'Amount', 'Balance'], { date: 'Date', description: 'Narration', amount: 'Amount', balance: 'Balance' })
  assert.equal(signed.amount, 250)
  assert.equal(signed.type, 'expense')
  assert.equal(signed.transactionDate, '2026-12-08')
  const credit = mapCsvRow({ cells: ['08/12/2026', '', '-500.00', '', '500.00'] }, ['Date', 'Description', 'Debit', 'Credit', 'Balance'], { date: 'Date', description: 'Description', debit: 'Debit', credit: 'Credit', balance: 'Balance' })
  assert.equal(credit.amount, 500)
  assert.equal(credit.type, 'expense')
  const income = mapCsvRow({ cells: ['08/12/2026', 'Scholarship', '', '5000.00', '14000'] }, ['Date', 'Description', 'Debit', 'Credit', 'Balance'], { date: 'Date', description: 'Description', debit: 'Debit', credit: 'Credit', balance: 'Balance' })
  assert.equal(income.amount, 5000)
  assert.equal(income.type, 'income')
})

test('extracts text from a real PDF page before falling back to scanned-page OCR', async () => {
  const text = await extractPdfText(textPdf(['Electricity Invoice', 'Invoice Date: 2026-12-01', 'Amount Due 450.00']))
  assert.match(text, /Electricity Invoice/)
  assert.match(text, /Amount Due 450\.00/)
  assert.equal(parseFinancialDocument(text).extractedData.paymentStatus, 'unpaid')
})

test('runs OCR on a scanned PDF page', async () => {
  const canvas = createCanvas(1200, 640)
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'; context.fillRect(0, 0, 1200, 640)
  context.fillStyle = 'black'; context.font = '36px Arial'
  context.fillText('Hostel Fee Receipt', 80, 120)
  context.fillText('Amount Due 1500.00', 80, 250)
  const pdf = scannedPdf(canvas.toBuffer('image/jpeg'), 1200, 640)
  const text = await extractPdfText(pdf)
  assert.match(text.toLowerCase(), /hostel fee receipt/)
  assert.equal(parseFinancialDocument(text).extractedData.amount, 1500)
})

test('runs real OCR against a generated bill image fixture', async () => {
  const canvas = createCanvas(1200, 640)
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'; context.fillRect(0, 0, 1200, 640)
  context.fillStyle = 'black'; context.font = '36px Arial'
  context.fillText('Corner Grocery', 80, 100)
  context.fillText('Date: 08/12/2026', 80, 180)
  context.fillText('Milk 60.00', 80, 260)
  context.fillText('Bread 40.00', 80, 330)
  context.fillText('Grand Total 100.00', 80, 430)
  const result = await ocrService.extract(canvas.toBuffer('image/png'))
  assert.equal(result.documentType, 'bill')
  assert.equal(result.extractedData.amount, 100)
})
