import { createWorker } from 'tesseract.js'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseFinancialDocument } from './document-parser.js'

let workerPromise
async function getWorker() {
  if (!workerPromise) {
    const serverDirectory = join(dirname(fileURLToPath(import.meta.url)), '../..')
    const localLanguageModel = join(serverDirectory, 'eng.traineddata')
    workerPromise = existsSync(localLanguageModel)
      ? createWorker('eng', 1, { langPath: serverDirectory, gzip: false })
      : createWorker('eng')
  }
  try { return await workerPromise }
  catch (error) { workerPromise = undefined; throw error }
}

export async function recognizeImage(buffer) {
  let source
  try { source = await loadImage(buffer) }
  catch { throw Object.assign(new Error('This image is corrupted or could not be decoded.'), { status: 422 }) }
  const scale = Math.min(2, 3200 / Math.max(source.width, source.height), Math.sqrt(16000000 / (source.width * source.height)))
  const canvas = createCanvas(Math.max(1, Math.round(source.width * scale)), Math.max(1, Math.round(source.height * scale)))
  const context = canvas.getContext('2d')
  context.filter = 'grayscale(1) contrast(1.15)'
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const worker = await getWorker()
  let timer
  const recognition = worker.recognize(canvas.toBuffer('image/png'))
  const { data } = await Promise.race([
    recognition,
    new Promise((_, reject) => {
      timer = setTimeout(async () => {
        try { await worker.terminate() } finally { workerPromise = undefined }
        reject(Object.assign(new Error('Document processing took too long. Try a smaller or clearer file.'), { status: 503 }))
      }, 30000)
    })
  ]).finally(() => clearTimeout(timer))
  return data.text
}

export const ocrService = {
  async extract(buffer) {
    return parseFinancialDocument(await recognizeImage(buffer))
  },
  async shutdown() {
    const worker = await workerPromise?.catch(() => undefined)
    if (worker) await worker.terminate()
    workerPromise = undefined
  }
}
