type EnsureJpegOptions = {
  maxSize?: number
  quality?: number
}

export async function ensureJpegDataUrl(dataUrl: string, opts: EnsureJpegOptions = {}) {
  const maxSize = typeof opts.maxSize === 'number' ? opts.maxSize : 1800
  const quality = typeof opts.quality === 'number' ? opts.quality : 0.9

  if (!dataUrl.startsWith('data:image/')) throw new Error('缺少或非法图片')

  const img = await loadDataUrlImage(dataUrl)
  const width = img.naturalWidth || 0
  const height = img.naturalHeight || 0
  if (!width || !height) throw new Error('图片读取失败')

  const scale = Math.min(1, maxSize / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 不可用')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  return canvas.toDataURL('image/jpeg', quality)
}

function loadDataUrlImage(dataUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片读取失败'))
    img.src = dataUrl
  })
}
