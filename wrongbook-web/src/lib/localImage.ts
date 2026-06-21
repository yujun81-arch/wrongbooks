const PREFIX = 'wb_img_'

export function getProblemImage(problemId: string) {
  return localStorage.getItem(`${PREFIX}${problemId}`)
}

export function setProblemImage(problemId: string, dataUrl: string) {
  localStorage.setItem(`${PREFIX}${problemId}`, dataUrl)
}

export function removeProblemImage(problemId: string) {
  localStorage.removeItem(`${PREFIX}${problemId}`)
}

export async function compressImageToDataUrl(file: File, maxSize = 1800, quality = 0.9) {
  const img = await loadImage(file)
  return drawImageToDataUrl(img, maxSize, quality)
}

export async function recompressDataUrl(dataUrl: string, maxSize = 1600, quality = 0.86) {
  const img = await loadImageSource(dataUrl)
  return drawImageToDataUrl(img, maxSize, quality)
}

function drawImageToDataUrl(img: HTMLImageElement, maxSize: number, quality: number) {
  const { width, height } = img
  const scale = Math.min(1, maxSize / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas 不可用')
  ctx.drawImage(img, 0, 0, w, h)
  return canvas.toDataURL('image/jpeg', quality)
}

function loadImage(file: File) {
  const url = URL.createObjectURL(file)
  return loadImageSource(url, true)
}

function loadImageSource(src: string, revoke = false) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      if (revoke) URL.revokeObjectURL(src)
      resolve(img)
    }
    img.onerror = () => {
      if (revoke) URL.revokeObjectURL(src)
      reject(new Error('图片读取失败'))
    }
    img.src = src
  })
}
