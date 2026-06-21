import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { compressImageToDataUrl, getProblemImage, recompressDataUrl, setProblemImage } from '../lib/localImage'
import { ensureJpegDataUrl } from '../lib/imageDataUrl'
import {
  DEFAULT_SUBJECT_LABEL,
  GRADE_TERM_OPTIONS,
  mergeProblemMeta,
  normalizeEntryDate,
  parseProblemMeta,
  safeJson,
} from '../lib/problemMeta'
import type { Problem } from '../types'
import { ImageCropper } from '../components/ImageCropper'
import { useAuth } from '../state/auth'

type GetProblemResponse = { problem: Problem }
type UpdateProblemRequest = Partial<Pick<Problem, 'questionText' | 'answerText' | 'ocrText' | 'status' | 'metaJson'>>
type SolveQuestionResponse = {
  provider: string
  answer_text: string
  solution_steps: string[]
  knowledge_tags: string[]
  question_type: string
}

type AnalyzeQuestionResponse = {
  provider?: string
  question_text?: string
  answer_text?: string
  solution_steps?: string[]
  knowledge_tags?: string[]
  question_type?: string
  mistake_reason?: string
  mistake_reasons?: string[]
  rawText?: string
}

export function ProblemDetailPage() {
  const { id } = useParams()
  const location = useLocation()
  const nav = useNavigate()
  const auth = useAuth()
  const [problem, setProblem] = useState<Problem | null>(null)
  const [draft, setDraft] = useState<UpdateProblemRequest>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [llmTip, setLlmTip] = useState<string | null>(null)
  const [saveTip, setSaveTip] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false)
  const [analyzeResult, setAnalyzeResult] = useState<AnalyzeQuestionResponse | null>(null)

  const dirty = useMemo(() => Object.keys(draft).length > 0, [draft])
  const img = id ? getProblemImage(id) : null
  const displayImg = img || problem?.imageUrl || null

  const guessQuestionType = (t: string) => {
    if (/(周长|面积|体积|角|长方形|正方形|平行四边形|三角形|梯形|圆|直径|半径)/.test(t)) return 'geometry'
    if (/(统计|平均|条形图|折线图|扇形图|表格)/.test(t)) return 'stat'
    if (/(小明|小红|爸爸|妈妈|老师|同学|买|卖|还剩|一共|每|分给|共有|需要)/.test(t)) return 'word'
    return 'calc'
  }

  const load = async () => {
    if (!id) return
    setErr(null)
    const res = await apiRequest<GetProblemResponse>(`/api/problems/${encodeURIComponent(id)}`)
    setProblem(res.problem)
    setDraft({})
    setAnalyzeResult(null)
  }

  useEffect(() => {
    void load()
  }, [id])

  const patchDraft = (p: Partial<UpdateProblemRequest>) => {
    setDraft((prev) => ({ ...prev, ...p }))
  }

  const meta = useMemo(() => {
    const raw = (draft.metaJson ?? problem?.metaJson ?? null) || null
    return parseProblemMeta(raw)
  }, [draft.metaJson, problem?.metaJson])

  const setMeta = (next: Partial<typeof meta>) => {
    patchDraft({
      metaJson: mergeProblemMeta(draft.metaJson ?? problem?.metaJson, next),
    })
  }

  const onPickPhoto = () => fileRef.current?.click()

  const onFile = async (file: File) => {
    if (!id) return
    setErr(null)
    try {
      const dataUrl = await compressImageToDataUrl(file)
      setPending(dataUrl)
    } catch (e: any) {
      setErr(e?.message ?? '图片处理失败')
    }
  }

  const onConfirmCrop = async (cropped: string) => {
    if (!id) return
    setPending(null)
    setBusy(true)
    setErr(null)
    setLlmTip(null)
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
      setProblemImage(id, jpegDataUrl)
      try {
        await apiRequest(`/api/problems/${encodeURIComponent(id)}`, { method: 'PATCH', json: { imageUrl: jpegDataUrl } })
      } catch {}
      setLlmTip('智能识别中…')
      const llm = await apiRequest<AnalyzeQuestionResponse>('/api/vision/analyze', {
        method: 'POST',
        json: { imageDataUrl: jpegDataUrl },
      })
      setAnalyzeResult(llm)
      const questionText = String(llm.question_text ?? llm.rawText ?? '')
      const questionType =
        typeof llm.question_type === 'string' ? llm.question_type : questionText ? guessQuestionType(questionText) : null
      const mistakeReason =
        typeof llm.mistake_reason === 'string'
          ? llm.mistake_reason
          : Array.isArray(llm?.mistake_reasons) && llm.mistake_reasons.length > 0
            ? String(llm.mistake_reasons[0])
            : null
      patchDraft({
        ocrText: questionText,
        questionText,
        answerText: llm.answer_text ?? '',
        metaJson: JSON.stringify({
          ...(problem?.metaJson ? safeJson(problem.metaJson) : {}),
          llmProvider: llm.provider ?? null,
          questionType,
          mistakeReason,
          knowledgeTags: Array.isArray(llm.knowledge_tags) ? llm.knowledge_tags : [],
          mistakeReasons: Array.isArray(llm.mistake_reasons) ? llm.mistake_reasons : [],
          solutionSteps: Array.isArray(llm.solution_steps) ? llm.solution_steps : [],
        }),
      })
      setLlmTip(`智能识别成功（${llm?.provider ?? 'unknown'}），已自动回填题干/答案/题型/错因`)
    } catch (e: any) {
      setErr(e?.message ?? '智能识别失败')
    } finally {
      setBusy(false)
    }
  }

  const onLlmAnalyze = async () => {
    if (!id) return
    const dataUrl = getProblemImage(id) || problem?.imageUrl || null
    if (!dataUrl) {
      setErr('请先拍照或上传图片')
      return
    }
    setBusy(true)
    setErr(null)
    setLlmTip('智能识别中…')
      setAnalyzeResult(null)
    try {
      let jpegDataUrl = dataUrl
      try {
        jpegDataUrl = await ensureJpegDataUrl(dataUrl)
      } catch {
        jpegDataUrl = dataUrl
      }
      try {
        jpegDataUrl = await recompressDataUrl(jpegDataUrl, 1400, 0.82)
      } catch {}
      if (jpegDataUrl !== dataUrl) setProblemImage(id, jpegDataUrl)
      const llm = await apiRequest<AnalyzeQuestionResponse>('/api/vision/analyze', {
        method: 'POST',
        json: { imageDataUrl: jpegDataUrl },
      })
      setAnalyzeResult(llm)
      const questionText = String(llm.question_text ?? llm.rawText ?? '')
      const questionType =
        typeof llm.question_type === 'string' ? llm.question_type : questionText ? guessQuestionType(questionText) : null
      const mistakeReason =
        typeof llm.mistake_reason === 'string'
          ? llm.mistake_reason
          : Array.isArray(llm?.mistake_reasons) && llm.mistake_reasons.length > 0
            ? String(llm.mistake_reasons[0])
            : null
      patchDraft({
        ocrText: questionText,
        questionText,
        answerText: llm.answer_text ?? '',
        metaJson: JSON.stringify({
          ...(problem?.metaJson ? safeJson(problem.metaJson) : {}),
          llmProvider: llm.provider ?? null,
          questionType,
          mistakeReason,
          knowledgeTags: Array.isArray(llm.knowledge_tags) ? llm.knowledge_tags : [],
          mistakeReasons: Array.isArray(llm.mistake_reasons) ? llm.mistake_reasons : [],
          solutionSteps: Array.isArray(llm.solution_steps) ? llm.solution_steps : [],
        }),
      })
      setLlmTip(`智能识别成功（${llm?.provider ?? 'unknown'}），已自动回填题干/答案/题型/错因`)
    } catch (e: any) {
      setErr(e?.message ?? '智能识别失败')
      setLlmTip(null)
    } finally {
      setBusy(false)
    }
  }

  const onResolveAnswer = async () => {
    if (!id) return
    const questionText = String(draft.questionText ?? problem?.questionText ?? '').trim()
    if (!questionText) {
      setErr('请先手工校正题干后再重新解题')
      return
    }
    setBusy(true)
    setErr(null)
    setLlmTip('正在重新解题并生成正确答案…')
    try {
      const solved = await apiRequest<SolveQuestionResponse>('/api/vision/solve', {
        method: 'POST',
        json: { questionText },
      })
      patchDraft({
        answerText: solved.answer_text ?? '',
        metaJson: JSON.stringify({
          ...safeJson(draft.metaJson ?? problem?.metaJson),
          llmProvider: solved.provider ?? null,
          questionType: solved.question_type || meta.questionType,
          knowledgeTags: Array.isArray(solved.knowledge_tags) ? solved.knowledge_tags : [],
          solutionSteps: Array.isArray(solved.solution_steps) ? solved.solution_steps : [],
        }),
      })
      setLlmTip('已根据当前题干重新解题并生成正确答案，记得点击保存')
    } catch (e: any) {
      setErr(e?.message ?? '重新解题失败')
      setLlmTip(null)
    } finally {
      setBusy(false)
    }
  }

  const onSave = async (e: FormEvent) => {
    e.preventDefault()
    if (!id || !dirty) return
    setBusy(true)
    setErr(null)
    setSaveTip(null)
    try {
      const res = await apiRequest<GetProblemResponse>(`/api/problems/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        json: draft,
      })
      setProblem(res.problem)
      setDraft({})
      setSaveTip('保存成功')
      window.setTimeout(() => setSaveTip(null), 2000)
    } catch (e: any) {
      setErr(e?.message ?? '保存失败')
    } finally {
      setBusy(false)
    }
  }

  const onDelete = async () => {
    if (!id) return
    if (!confirm('确认删除这道错题吗？删除后不可恢复。')) return
    setBusy(true)
    setErr(null)
    try {
      await apiRequest(`/api/problems/${encodeURIComponent(id)}`, { method: 'DELETE' })
      nav(backTo, { replace: true })
    } catch (e: any) {
      setErr(e?.message ?? '删除失败')
    } finally {
      setBusy(false)
    }
  }

  if (!id) return null
  const backTo = (location.state as any)?.from ?? '/problems'
  const canApprove = auth.status === 'authed' && auth.user.role === 'guardian'

  return (
    <div className="page">
      <div className="rowBetween problemDetailHeader">
        <h1>错题卡片</h1>
        <Link className="btnSecondary" to={backTo}>
          返回列表
        </Link>
      </div>
      {err ? <div className="error">{err}</div> : null}
      {saveTip ? <div className="successBanner">保存成功，审核修改已生效</div> : null}
      {!problem ? (
        <div className="muted">加载中…</div>
      ) : (
        <form className="card form problemWorkbench" onSubmit={onSave}>
          <div className="muted">ID: {problem.id}</div>
          <input
            ref={fileRef}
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
          <div className="workbenchGrid">
            <div className="workbenchSide form">
              <div className="card problemPreviewCard">
                {displayImg ? (
                  <button
                    type="button"
                    className="problemPreviewTrigger"
                    onClick={() => setImagePreviewOpen(true)}
                    aria-label="放大查看题图"
                  >
                    <img className="problemPreview" src={displayImg} alt="错题图片" />
                  </button>
                ) : (
                  <div className="thumbPlaceholder problemPreviewEmpty">暂无题图</div>
                )}
              </div>
              <div className="card problemQuickMetaCard">
                <div className="metaLine">
                  <span className="pill">当前状态 {draft.status ?? problem.status}</span>
                  <span className="pill">掌握 {meta.masteryStatus || '未标注'}</span>
                </div>
                {displayImg ? <div className="muted">点击题图可放大查看</div> : null}
                {llmTip ? <div className="muted">{llmTip}</div> : null}
              </div>
              <div className="problemActionGrid">
                <button className="btnSecondary" type="button" disabled={busy} onClick={onPickPhoto}>
                  {busy ? '处理中…' : '重新拍照'}
                </button>
                <button className="btnSecondary" type="button" disabled={busy || !displayImg} onClick={onLlmAnalyze}>
                  {busy ? '处理中…' : '按图片智能识别'}
                </button>
                {canApprove ? (
                  <button className="btnSecondary" type="button" disabled={busy} onClick={onResolveAnswer}>
                    {busy ? '处理中…' : '重新解题生成正确答案'}
                  </button>
                ) : null}
                <button className="btnSecondary problemDangerBtn" type="button" disabled={busy} onClick={onDelete}>
                  {busy ? '处理中…' : '删除错题'}
                </button>
              </div>
            </div>
            <div className="workbenchMain form">
              <label className="field problemLongField">
                <span>题干</span>
                <textarea
                  value={draft.questionText ?? problem.questionText ?? ''}
                  onChange={(e) => patchDraft({ questionText: e.target.value })}
                  rows={5}
                />
              </label>

              <label className="field problemLongField">
                <span>识别文本</span>
                <textarea
                  value={draft.ocrText ?? problem.ocrText ?? ''}
                  onChange={(e) => patchDraft({ ocrText: e.target.value })}
                  rows={5}
                  placeholder="图片智能识别出的文本会显示在这里，可手工修正。"
                />
              </label>

              <label className="field problemLongField">
                <span>答案（用于自动判对错）</span>
                <textarea
                  value={draft.answerText ?? problem.answerText ?? ''}
                  onChange={(e) => patchDraft({ answerText: e.target.value })}
                  rows={3}
                />
              </label>
              {analyzeResult ? (
                <div className="card problemAiResultCard">
                  <div className="rowBetween problemAiResultHead">
                    <div className="guardianSectionTitle">AI 识别结果</div>
                    <span className="pill">{analyzeResult.provider || '未知模型'}</span>
                  </div>
                  <div className="muted">下面展示模型本次识别返回的结果，便于判断是模型识别偏差还是程序处理问题。</div>
                  <div className="field">
                    <span>AI 识别题干</span>
                    <div className="problemAiTextBlock">{analyzeResult.question_text?.trim() || '未返回'}</div>
                  </div>
                  <div className="field">
                    <span>AI 识别答案</span>
                    <div className="problemAiTextBlock">{analyzeResult.answer_text?.trim() || '未返回'}</div>
                  </div>
                  <div className="grid problemAiMetaGrid">
                    <div className="field">
                      <span>题型判断</span>
                      <div className="problemAiTextBlock">{analyzeResult.question_type?.trim() || '未返回'}</div>
                    </div>
                    <div className="field">
                      <span>错因判断</span>
                      <div className="problemAiTextBlock">{analyzeResult.mistake_reason?.trim() || '未返回'}</div>
                    </div>
                  </div>
                  {Array.isArray(analyzeResult.knowledge_tags) && analyzeResult.knowledge_tags.length > 0 ? (
                    <div className="field">
                      <span>知识点</span>
                      <div className="metaLine">
                        {analyzeResult.knowledge_tags.map((tag) => (
                          <span key={tag} className="pill">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {Array.isArray(analyzeResult.solution_steps) && analyzeResult.solution_steps.length > 0 ? (
                    <div className="field">
                      <span>AI 解题步骤</span>
                      <div className="problemAiSteps">
                        {analyzeResult.solution_steps.map((step, index) => (
                          <div key={`${index}-${step}`} className="problemAiStepItem">
                            {index + 1}. {step}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  {Array.isArray(analyzeResult.mistake_reasons) && analyzeResult.mistake_reasons.length > 0 ? (
                    <div className="field">
                      <span>错因候选</span>
                      <div className="metaLine">
                        {analyzeResult.mistake_reasons.map((reason) => (
                          <span key={reason} className="pill">
                            {reason}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div className="field">
                    <span>模型原始返回</span>
                    <div className="problemAiTextBlock problemAiRawBlock">{analyzeResult.rawText?.trim() || '未返回原始文本'}</div>
                  </div>
                </div>
              ) : null}
              <div className="grid workbenchMetaGrid">
                <label className="field">
                  <span>学科</span>
                  <select value={meta.subjectLabel} onChange={(e) => setMeta({ subjectLabel: e.target.value })}>
                    <option value={DEFAULT_SUBJECT_LABEL}>{DEFAULT_SUBJECT_LABEL}</option>
                  </select>
                </label>
                <label className="field">
                  <span>录入日期</span>
                  <input
                    value={meta.entryDate}
                    onChange={(e) => setMeta({ entryDate: normalizeEntryDate(e.target.value) })}
                    placeholder="YYYYMMDD"
                  />
                </label>
                <label className="field">
                  <span>年级学期</span>
                  <select value={meta.gradeTerm} onChange={(e) => setMeta({ gradeTerm: e.target.value })}>
                    {GRADE_TERM_OPTIONS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>题型</span>
                  <select value={meta.questionType} onChange={(e) => setMeta({ questionType: e.target.value })}>
                    <option value="">未选择</option>
                    <option value="calc">计算题</option>
                    <option value="word">应用题</option>
                    <option value="geometry">几何</option>
                    <option value="stat">统计</option>
                  </select>
                </label>
                <label className="field">
                  <span>难度（1-5）</span>
                  <select
                    value={String(meta.difficulty)}
                    onChange={(e) => setMeta({ difficulty: Number(e.target.value) })}
                  >
                    <option value="1">1</option>
                    <option value="2">2</option>
                    <option value="3">3</option>
                    <option value="4">4</option>
                    <option value="5">5</option>
                  </select>
                </label>
                <label className="field">
                  <span>错因</span>
                  <select value={meta.mistakeReason} onChange={(e) => setMeta({ mistakeReason: e.target.value })}>
                    <option value="">未选择</option>
                    <option value="careless">粗心</option>
                    <option value="concept">概念不清</option>
                    <option value="reading">审题</option>
                    <option value="calc">计算</option>
                    <option value="method">方法不当</option>
                  </select>
                </label>
                <label className="field">
                  <span>掌握状态</span>
                  <select value={meta.masteryStatus} onChange={(e) => setMeta({ masteryStatus: e.target.value })}>
                    <option value="">未标注</option>
                    <option value="unmastered">未掌握</option>
                    <option value="practicing">练习中</option>
                    <option value="mastered">已掌握</option>
                  </select>
                </label>
              </div>
              <label className="field">
                <span>知识点（逗号分隔）</span>
                <input value={meta.knowledgeTags} onChange={(e) => setMeta({ knowledgeTags: e.target.value })} />
              </label>
              {canApprove ? (
                <label className="field">
                  <span>状态（家长审核）</span>
                  <select
                    value={draft.status ?? problem.status}
                    onChange={(e) => patchDraft({ status: e.target.value as any })}
                  >
                    <option value="draft">draft（待审核）</option>
                    <option value="ready">ready（可练习）</option>
                    <option value="archived">archived（归档）</option>
                  </select>
                </label>
              ) : (
                <div className="muted">状态：{problem.status}（需要家长审核后才能变为 ready 并进入练习）</div>
              )}
            </div>
          </div>
          <button className="btn" type="submit" disabled={busy || !dirty}>
            {busy ? '保存中…' : '保存'}
          </button>
        </form>
      )}
      {pending ? <ImageCropper src={pending} onCancel={() => setPending(null)} onConfirm={onConfirmCrop} /> : null}
      {imagePreviewOpen && displayImg ? (
        <div className="growthCelebrateMask" role="dialog" aria-modal="true" onClick={() => setImagePreviewOpen(false)}>
          <div className="problemImageLightbox" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="btnSecondary problemImageLightboxClose" onClick={() => setImagePreviewOpen(false)}>
              关闭
            </button>
            <img className="problemImageLightboxImg" src={displayImg} alt="放大后的错题图片" />
          </div>
        </div>
      ) : null}
    </div>
  )
}
