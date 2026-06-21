import { useEffect, useMemo, useRef, useState } from 'react'

type Rect = { x: number; y: number; w: number; h: number }

export function ImageCropper({
  src,
  onCancel,
  onConfirm,
}: {
  src: string
  onCancel: () => void
  onConfirm: (croppedDataUrl: string) => void
}) {
  const imgRef = useRef<HTMLImageElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [drag, setDrag] = useState<{ startX: number; startY: number } | null>(null)
  const [rect, setRect] = useState<Rect | null>(null)
  const [preview, setPreview] = useState<string | null>(null)

  useEffect(() => {
    setRect(null)
    setDrag(null)
    setPreview(null)
  }, [src])

  const overlayStyle = useMemo(() => {
    if (!rect) return null
    return {
      left: rect.x,
      top: rect.y,
      width: rect.w,
      height: rect.h,
    } as const
  }, [rect])

  const getContentBounds = () => {
    const img = imgRef.current
    const box = boxRef.current
    if (!img || !box) return null
    const display = box.getBoundingClientRect()
    const natW = img.naturalWidth
    const natH = img.naturalHeight
    if (!natW || !natH) return null
    const scale = Math.min(display.width / natW, display.height / natH)
    const contentW = natW * scale
    const contentH = natH * scale
    const offsetX = (display.width - contentW) / 2
    const offsetY = (display.height - contentH) / 2
    return {
      left: offsetX,
      top: offsetY,
      right: offsetX + contentW,
      bottom: offsetY + contentH,
      width: contentW,
      height: contentH,
    }
  }

  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

  const clampPoint = (x: number, y: number) => {
    const bounds = getContentBounds()
    if (!bounds) return { x, y }
    return {
      x: clamp(x, bounds.left, bounds.right),
      y: clamp(y, bounds.top, bounds.bottom),
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const box = boxRef.current
    if (!box) return
    const r = box.getBoundingClientRect()
    const p = clampPoint(e.clientX - r.left, e.clientY - r.top)
    const x = p.x
    const y = p.y
    setDrag({ startX: x, startY: y })
    setRect({ x, y, w: 1, h: 1 })
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const box = boxRef.current
    if (!box || !drag) return
    const r = box.getBoundingClientRect()
    const p = clampPoint(e.clientX - r.left, e.clientY - r.top)
    const x = clamp(p.x, 0, r.width)
    const y = clamp(p.y, 0, r.height)
    const x1 = Math.min(drag.startX, x)
    const y1 = Math.min(drag.startY, y)
    const x2 = Math.max(drag.startX, x)
    const y2 = Math.max(drag.startY, y)
    setRect({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 })
  }

  const onPointerUp = () => {
    setDrag(null)
  }

  const getSel = () => {
    const box = boxRef.current
    const sel = rect
    if (!box) return null
    const display = box.getBoundingClientRect()
    if (sel && sel.w > 10 && sel.h > 10) return sel
    return { x: 0, y: 0, w: display.width, h: display.height }
  }

  const cropToDataUrl = async (quality: number) => {
    const img = imgRef.current
    const box = boxRef.current
    if (!img || !box) return null
    const display = box.getBoundingClientRect()
    const natW = img.naturalWidth
    const natH = img.naturalHeight
    const sel = getSel()
    if (!sel) return null

    const scale = Math.min(display.width / natW, display.height / natH)
    const contentW = natW * scale
    const contentH = natH * scale
    const offsetX = (display.width - contentW) / 2
    const offsetY = (display.height - contentH) / 2

    const x1 = clamp(sel.x - offsetX, 0, contentW)
    const y1 = clamp(sel.y - offsetY, 0, contentH)
    const x2 = clamp(sel.x + sel.w - offsetX, 0, contentW)
    const y2 = clamp(sel.y + sel.h - offsetY, 0, contentH)

    const sx = Math.round((x1 / contentW) * natW)
    const sy = Math.round((y1 / contentH) * natH)
    const sw = Math.max(1, Math.round(((x2 - x1) / contentW) * natW))
    const sh = Math.max(1, Math.round(((y2 - y1) / contentH) * natH))
    const canvas = document.createElement('canvas')
    canvas.width = sw
    canvas.height = sh
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh)
    return canvas.toDataURL('image/jpeg', quality)
  }

  useEffect(() => {
    let cancelled = false
    const t = window.setTimeout(() => {
      void (async () => {
        const url = await cropToDataUrl(0.85)
        if (cancelled) return
        setPreview(url)
      })()
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(t)
    }
  }, [rect, src])

  const confirm = async () => {
    const dataUrl = await cropToDataUrl(0.9)
    if (dataUrl) onConfirm(dataUrl)
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.6)',
        padding: 16,
        zIndex: 50,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ color: '#fff', fontWeight: 650 }}>框选题目区域（越干净越准）</div>
      <div
        ref={boxRef}
        style={{
          position: 'relative',
          flex: 1,
          borderRadius: 14,
          overflow: 'hidden',
          background: '#111',
          touchAction: 'none',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <img
          ref={imgRef}
          src={src}
          alt=""
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
        {overlayStyle ? (
          <div
            style={{
              position: 'absolute',
              border: '2px solid rgba(124, 58, 237, 0.95)',
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)',
              borderRadius: 10,
              ...overlayStyle,
            }}
          />
        ) : null}
      </div>
      <div style={{ color: '#fff', fontSize: 12, opacity: 0.9 }}>裁剪预览（用于确认识别区域）</div>
      <div
        style={{
          background: '#111',
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.12)',
          padding: 8,
          height: 156,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {preview ? (
          <img
            src={preview}
            alt=""
            style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 10, objectFit: 'contain' }}
          />
        ) : (
          <div style={{ color: 'rgba(255,255,255,0.6)' }}>拖动框选后这里会显示预览</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button className="btnSecondary" type="button" onClick={onCancel} style={{ flex: 1 }}>
          取消
        </button>
        <button className="btn" type="button" onClick={confirm} style={{ flex: 1 }}>
          确认裁剪
        </button>
      </div>
    </div>
  )
}
