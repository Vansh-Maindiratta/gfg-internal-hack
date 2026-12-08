import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'
import { recognizeImage } from './ocr.service.js'

globalThis.DOMMatrix ||= DOMMatrix
globalThis.ImageData ||= ImageData
globalThis.Path2D ||= Path2D

export async function extractPdfText(buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  let document
  let loadingTask
  try { loadingTask = getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }); document = await loadingTask.promise }
  catch { throw Object.assign(new Error('This PDF is invalid, encrypted, or could not be opened.'), { status: 422 }) }
  try {
    if (document.numPages > 12) throw Object.assign(new Error('PDFs are limited to 12 pages.'), { status: 413 })
    const pages = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber)
      const textContent = await page.getTextContent()
      const textItems = textContent.items.filter(item => typeof item.str === 'string' && item.str.trim())
      const lines = []
      let currentY = null
      for (const item of textItems) {
        const y = item.transform?.[5]
        if (currentY !== null && Number.isFinite(y) && Math.abs(y - currentY) > 2) lines.push('\n')
        lines.push(item.str)
        if (Number.isFinite(y)) currentY = y
      }
      let text = lines.join(' ')
      if (text.replace(/\s/g, '').length < 20) {
        const originalWidth = Math.abs(page.view[2] - page.view[0])
        const originalHeight = Math.abs(page.view[3] - page.view[1])
        const scale = Math.min(2, 3000 / Math.max(originalWidth, originalHeight))
        const viewport = page.getViewport({ scale })
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
        const context = canvas.getContext('2d')
        await page.render({ canvasContext: context, viewport, canvas }).promise
        text = await recognizeImage(canvas.toBuffer('image/png'))
      }
      pages.push(text)
      page.cleanup()
    }
    const combined = pages.join('\n')
    if (combined.replace(/\s/g, '').length < 5) throw Object.assign(new Error('No readable text was found in the PDF.'), { status: 422 })
    return combined
  } finally {
    await loadingTask.destroy()
  }
}
