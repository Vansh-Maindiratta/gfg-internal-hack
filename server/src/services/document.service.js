import { ocrService } from './ocr.service.js'
import { extractPdfText } from './pdf.service.js'
import { parseFinancialDocument } from './document-parser.js'

export const documentService = {
  async extract({ buffer, kind }) {
    if (kind === 'pdf') return parseFinancialDocument(await extractPdfText(buffer))
    return ocrService.extract(buffer)
  }
}
