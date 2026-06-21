import { useEffect, useRef, useState } from 'react'
import { apiRequest } from '../lib/api'
import { compressImageToDataUrl, recompressDataUrl, setProblemImage } from '../lib/localImage'
import { ensureJpegDataUrl } from '../lib/imageDataUrl'
import { DEFAULT_GRADE_TERM, DEFAULT_SUBJECT_LABEL, todayEntryDate } from '../lib/problemMeta'
import type { Problem } from '../types'
import { ImageCropper } from '../components/ImageCropper'

type CreateProblemResponse = { problem: Problem }

export function CapturePage() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [llmTip, setLlmTip] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [savedDraftId, setSavedDraftId] = useState<string | null>(null)
  const captureInputRef = useRef<HTMLInputElement | null>(null)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [cameraOpen, setCameraOpen] = useState(false)

  const preferNativeCapture = () => {
    const ua = window.navigator.userAgent || ''
    const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches || (window.navigator as any).standalone === true
    return /android/i.test(ua) || standalone
  }

  const guessQuestionType = (t: string) => {
    if (/(周长|面积|体积|角|长方形|正方形|平行四边形|三角形|梯形|圆|直径|半径)/.test(t)) return 'geometry'
    if (/(统计|平均|条形图|折线图|扇形图|表格)/.test(t)) return 'stat'
    if (/(小明|小红|爸爸|妈妈|老师|同学|买|卖|还剩|一共|每|分给|共有|需要)/.test(t)) return 'word'
    return 'calc'
  }

  const stopCamera = () => {
    const s = streamRef.current
    streamRef.current = null
    if (s) {
      for (const t of s.getTracks()) t.stop()
    }
  }

  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [])

  const onPickUpload = () => {
    uploadInputRef.current?.click()
  }

  const onPickCaptureFallback = () => {
    captureInputRef.current?.click()
  }

  const onOpenCamera = async () => {
    setErr(null)
    if (preferNativeCapture()) {
      onPickCaptureFallback()
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onPickCaptureFallback()
      return
    }
    try {
      stopCamera()
      const s = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      streamRef.current = s
      setCameraOpen(true)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      if (videoRef.current) {
        videoRef.current.srcObject = s
        await videoRef.current.play().catch(() => {})
      }
    } catch (e: any) {
      setErr(e?.message ?? '摄像头不可用')
      onPickCaptureFallback()
    }
  }

  const onCloseCamera = () => {
    setCameraOpen(false)
    stopCamera()
  }

  const onTakePhoto = async () => {
    const v = videoRef.current
    if (!v) return
    const vw = v.videoWidth || 0
    const vh = v.videoHeight || 0
    if (!vw || !vh) {
      setErr('摄像头尚未就绪')
      return
    }
    const maxSide = 1600
    const scale = Math.min(1, maxSide / Math.max(vw, vh))
    const w = Math.max(1, Math.round(vw * scale))
    const h = Math.max(1, Math.round(vh * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      setErr('拍照失败')
      return
    }
    ctx.drawImage(v, 0, 0, w, h)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92)
    onCloseCamera()
    setPending(dataUrl)
  }

  const onFile = async (file: File) => {
    setErr(null)
    try {
      const dataUrl = await compressImageToDataUrl(file)
      setPending(dataUrl)
    } catch (e: any) {
      setErr(e?.message ?? '图片处理失败')
    }
  }

  const onConfirmCrop = async (cropped: string) => {
    setPending(null)
    setBusy(true)
    setErr(null)
    setLlmTip(null)
    setSavedDraftId(null)
    try {
      let jpegDataUrl = cropped
      try {
        jpegDataUrl = await ensureJpegDataUrl(cropped)
      } catch {
        jpegDataUrl = cropped
      }
      try {
        jpegDataUrl = await recompressDataUrl(jpegDataUrl, 1400, 0.82)
      } catch {}

      const res = await apiRequest<CreateProblemResponse>('/api/problems', {
        method: 'POST',
        json: { subject: 'math' },
      })
      setProblem(res.problem)
      setSavedDraftId(res.problem.id)
      setProblemImage(res.problem.id, jpegDataUrl)
      try {
        await apiRequest<CreateProblemResponse>(`/api/problems/${encodeURIComponent(res.problem.id)}`, {
          method: 'PATCH',
          json: {
            imageUrl: jpegDataUrl,
          },
        })
      } catch {}

      setLlmTip('智能识别中…')
      try {
        const llm = await apiRequest<any>('/api/vision/analyze', {
          method: 'POST',
          json: { imageDataUrl: jpegDataUrl },
        })
        const questionText = llm?.question_text ?? ''
        const answerText = llm?.answer_text ?? ''
        const questionType =
          typeof llm?.question_type === 'string'
            ? llm.question_type
            : questionText
              ? guessQuestionType(questionText)
              : null
        const mistakeReason =
          typeof llm?.mistake_reason === 'string'
            ? llm.mistake_reason
            : Array.isArray(llm?.mistake_reasons) && llm.mistake_reasons.length > 0
              ? String(llm.mistake_reasons[0])
              : null
        const metaJson = JSON.stringify({
          questionType,
          mistakeReason,
          difficulty: 3,
          gradeTerm: DEFAULT_GRADE_TERM,
          subjectLabel: DEFAULT_SUBJECT_LABEL,
          entryDate: todayEntryDate(),
          llmProvider: llm?.provider ?? null,
          knowledgeTags: Array.isArray(llm?.knowledge_tags) ? llm.knowledge_tags : [],
          mistakeReasons: Array.isArray(llm?.mistake_reasons) ? llm.mistake_reasons : [],
          solutionSteps: Array.isArray(llm?.solution_steps) ? llm.solution_steps : [],
        })
        const patched = await apiRequest<CreateProblemResponse>(`/api/problems/${encodeURIComponent(res.problem.id)}`, {
          method: 'PATCH',
          json: {
            imageUrl: jpegDataUrl,
            ocrText: questionText,
            questionText,
            answerText,
            metaJson,
          },
        })
        setLlmTip(`智能识别成功（${llm?.provider ?? 'unknown'}），已自动回填题干/答案/题型/错因`)
        setProblem(patched.problem)
      } catch (e: any) {
        setLlmTip(null)
        setErr((e?.message ?? '智能识别失败') + '，但图片和草稿已保存，可进入卡片页稍后重试智能识别。')
      }
    } catch (e: any) {
      setErr(e?.message ?? '智能识别失败，请重试或换一张更清晰的图片')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page">
      <h1>录入错题</h1>
      <p className="muted">先框选题目区域，再由智能识别自动提取题干、答案、题型和知识点。</p>
      <div className="card">
        <input
          ref={captureInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void onFile(f)
          }}
        />
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void onFile(f)
          }}
        />
        <div className="row">
          <button className="btn" type="button" disabled={busy} onClick={onOpenCamera}>
            {busy ? '识别中…' : '拍照录入'}
          </button>
          <button className="btnSecondary" type="button" disabled={busy} onClick={onPickUpload}>
            选择图片上传
          </button>
        </div>
        {llmTip ? <div className="muted">{llmTip}</div> : null}
        {err ? <div className="error">{err}</div> : null}
        {problem ? (
          <div className="muted">
            已创建：<a href={`/problems/${problem.id}`}>打开错题卡片</a>
          </div>
        ) : null}
        {!problem && savedDraftId ? (
          <div className="muted">
            草稿已保存：<a href={`/problems/${savedDraftId}`}>打开错题卡片</a>
          </div>
        ) : null}
      </div>
      {cameraOpen ? (
        <div className="card">
          <div className="muted">对准题目后拍照，拍完会进入裁剪。</div>
          <video ref={videoRef} playsInline muted autoPlay style={{ width: '100%', borderRadius: 12, background: '#000' }} />
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" type="button" onClick={onTakePhoto}>
              拍照
            </button>
            <button className="btnSecondary" type="button" onClick={onCloseCamera}>
              取消
            </button>
          </div>
        </div>
      ) : null}
      {pending ? (
        <ImageCropper src={pending} onCancel={() => setPending(null)} onConfirm={onConfirmCrop} />
      ) : null}
    </div>
  )
}
