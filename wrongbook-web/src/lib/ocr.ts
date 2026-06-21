import { createWorker } from 'tesseract.js'
import { apiRequest } from './api'

async function loadImageFromDataUrl(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = dataUrl
  })
}

async function preprocessBinary(dataUrl: string, opts: { invert: boolean; thresholdFactor: number }) {
  const img = await loadImageFromDataUrl(dataUrl)
  const scale = 2
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 不可用')
  ctx.drawImage(img, 0, 0, w, h)
  const imgData = ctx.getImageData(0, 0, w, h)
  const d = imgData.data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    sum += g
  }
  const avg = sum / (d.length / 4)
  const threshold = Math.max(70, Math.min(220, avg * opts.thresholdFactor))
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const v0 = g > threshold ? 255 : 0
    const v = opts.invert ? 255 - v0 : v0
    d[i] = v
    d[i + 1] = v
    d[i + 2] = v
  }
  ctx.putImageData(imgData, 0, 0)
  return canvas.toDataURL('image/png')
}

export async function preprocessForOcr(dataUrl: string) {
  return preprocessBinary(dataUrl, { invert: false, thresholdFactor: 0.92 })
}

async function preprocessForOcrAlt(dataUrl: string) {
  return preprocessBinary(dataUrl, { invert: false, thresholdFactor: 0.82 })
}

async function preprocessForOcrInvert(dataUrl: string) {
  return preprocessBinary(dataUrl, { invert: true, thresholdFactor: 0.92 })
}

export async function recognizeMathZhBest(dataUrl: string) {
  const worker = await createWorker('chi_sim+eng')
  try {
    await worker.setParameters({
      tessedit_char_whitelist: '0123456789+-*/=().,:%[]{}<>×÷，。()（）',
      tessedit_pageseg_mode: 6 as any,
      user_defined_dpi: '300',
      preserve_interword_spaces: '1',
    })

    const candidates = [
      { name: 'orig', img: dataUrl },
      { name: 'bin', img: await preprocessForOcr(dataUrl) },
      { name: 'bin2', img: await preprocessForOcrAlt(dataUrl) },
      { name: 'inv', img: await preprocessForOcrInvert(dataUrl) },
    ]

    let best: { text: string; confidence: number; variant: string } | null = null
    for (const c of candidates) {
      const res = await worker.recognize(c.img)
      const text = String(res.data?.text ?? '').trim()
      const confidence = Number(res.data?.confidence ?? 0)
      const score = confidence + Math.min(30, text.length / 3)
      const bestScore = best ? best.confidence + Math.min(30, best.text.length / 3) : -Infinity
      if (!best || score > bestScore) {
        best = { text, confidence, variant: c.name }
      }
    }

    const local = best ?? { text: '', confidence: 0, variant: 'none' }
    if (local.confidence >= 45) return local

    try {
      const cloud = await apiRequest<{ text: string; provider: string }>('/api/ocr/cloud', {
        method: 'POST',
        json: { imageDataUrl: dataUrl },
      })
      return { text: cloud.text, confidence: Math.max(local.confidence, 60), variant: `cloud:${cloud.provider}` }
    } catch {
      return local
    }
  } finally {
    await worker.terminate()
  }
}
