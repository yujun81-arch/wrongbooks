import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { apiRequest } from '../lib/api'
import { useAuth } from '../state/auth'

type SessionItem = {
  idx: number
  problemId: string
  questionText: string | null
  ocrText: string | null
  sourceQuestionText?: string | null
  expectedAnswer?: string | null
  generationMode?: string | null
  variantMetaJson?: string | null
}
type SessionResponse = {
  session: {
    id: string
    mode: string
    startedAt: string
    endedAt: string | null
    items: SessionItem[]
    reviews?: ReviewItem[]
  }
}
type ReviewItem = {
  problemId: string
  answerInput: string
  expectedAnswer: string
  isCorrect: boolean
  matchType?: string
  aiReason?: string
  pointsAwarded?: number
}

function matchTypeLabel(value: string) {
  if (value === 'multi_part_equivalent') return '多空答案已逐项匹配，结果一致'
  if (value === 'multi_part_mismatch') return '多空答案数量或顺序不一致'
  if (value === 'normalized_text') return '已忽略空格/大小写/常见标点后判对'
  if (value === 'numeric_equivalent') return '数值等价，已按模糊匹配判对'
  if (value === 'numeric_optional_unit') return '数值一致，已智能忽略单位差异'
  if (value === 'numeric_unit_equivalent') return '数值和单位等价，已按智能单位换算判对'
  if (value === 'compound_unit_equivalent') return '复合单位等价，已按智能换算判对'
  if (value === 'ai_fill_blank') return '填空题经智能复判后判对'
  if (value === 'ai_variant_judged') return '变形题已由大模型综合判定'
  if (value === 'ai_variant_failed') return '变形题暂时未完成智能判题'
  if (value === 'exact') return '与标准答案一致'
  if (value === 'missing_standard_answer') return '题目缺少标准答案，无法准确自动判题'
  if (value === 'history_review') return '历史练习记录'
  return '与标准答案不一致'
}

function generationModeLabel(value?: string | null) {
  if (value === 'variant_ai') return '智能变形题'
  if (value === 'variant_rule') return '规则变形题'
  if (value === 'variant_generated') return '已变形题'
  return '原题'
}

function hasVariantView(item?: SessionItem | null) {
  return Boolean(item?.generationMode && item.generationMode !== 'original' && item.sourceQuestionText)
}

function QuestionComparison({ item, indexLabel, showSource = true }: { item: SessionItem; indexLabel?: string; showSource?: boolean }) {
  const currentText = item.questionText || item.ocrText || '未填写题干'
  const showCompare = showSource && hasVariantView(item)
  return (
    <div className="practiceQuestionCompare">
      {showCompare ? (
        <>
          <div className="practiceQuestionBlock original">
            <div className="practiceQuestionBlockLabel">{indexLabel ? `${indexLabel} 原题` : '原题'}</div>
            <div className="practiceReviewText">{item.sourceQuestionText}</div>
          </div>
          <div className="practiceQuestionBlock current">
            <div className="practiceQuestionBlockLabel">{indexLabel ? `${indexLabel} 当前练习题` : '当前练习题'}</div>
            <div className="practiceReviewQuestion">{currentText}</div>
          </div>
        </>
      ) : (
        <div className="practiceQuestionBlock current">
          <div className="practiceQuestionBlockLabel">{indexLabel ? `${indexLabel} 题目` : '题目'}</div>
          <div className="practiceReviewQuestion">{currentText}</div>
        </div>
      )}
    </div>
  )
}

function isVariantItem(item?: SessionItem | null) {
  return Boolean(item?.generationMode && item.generationMode !== 'original')
}

function reviewAnswerLabel(item?: SessionItem | null, expectedAnswer?: string | null) {
  if (isVariantItem(item)) return '本题按大模型综合判定，不显示预测答案'
  return `标准答案：${expectedAnswer || '未填写'}`
}

export function PracticeSessionPage() {
  const { id, childId } = useParams()
  const location = useLocation()
  const auth = useAuth()
  const [session, setSession] = useState<SessionResponse['session'] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState(0)
  const [answer, setAnswer] = useState('')
  const [thinking, setThinking] = useState('')
  const [last, setLast] = useState<(ReviewItem & { ok: boolean }) | null>(null)
  const [done, setDone] = useState<{ points: number; streakDays: number; masteryUpdated?: number; correctCount?: number; totalCount?: number } | null>(null)
  const [reviews, setReviews] = useState<Record<string, ReviewItem>>({})
  const guardianView = auth.status === 'authed' && auth.user.role === 'guardian' && Boolean(childId)
  const backPath = guardianView ? `/guardian/children/${childId}/practice` : '/practice'

  const item = useMemo(() => session?.items?.[pos] ?? null, [session, pos])

  useEffect(() => {
    if (!id) return
    let active = true
    void (async () => {
      setErr(null)
      try {
        const query = guardianView && childId ? `?childId=${encodeURIComponent(childId)}` : ''
        const res = await apiRequest<SessionResponse>(`/api/practice-sessions/${encodeURIComponent(id)}${query}`)
        if (!active) return
        setSession(res.session)
        setPos(0)
        if (Array.isArray(res.session.reviews) && res.session.reviews.length > 0) {
          setReviews(
            Object.fromEntries(
              res.session.reviews.map((review) => [
                review.problemId,
                {
                  ...review,
                  matchType: review.matchType || 'history_review',
                },
              ]),
            ),
          )
        } else {
          setReviews({})
        }
      } catch (e: any) {
        if (!active) return
        setErr(e?.message ?? '加载失败')
      }
    })()
    return () => {
      active = false
    }
  }, [id])

  const submit = async () => {
    if (!id || !item) return
    setBusy(true)
    setErr(null)
    try {
      const res = await apiRequest<{
        attemptId: string
        isCorrect: boolean
        expectedAnswer: string
        normalizedInput: string
        normalizedExpected: string
        matchType: string
        aiReason?: string
        pointsAwarded?: number
      }>(
        `/api/practice-sessions/${encodeURIComponent(id)}/attempts`,
        { method: 'POST', json: { problemId: item.problemId, answerInput: answer } },
      )
      const review = {
        problemId: item.problemId,
        answerInput: answer,
        expectedAnswer: res.expectedAnswer,
        isCorrect: res.isCorrect,
        matchType: res.matchType,
        aiReason: res.aiReason,
        pointsAwarded: res.pointsAwarded,
      }
      setLast({ ok: true, ...review })
      setReviews((prev) => ({ ...prev, [item.problemId]: review }))
    } catch (e: any) {
      setErr(e?.message ?? '提交失败')
    } finally {
      setBusy(false)
    }
  }

  const next = async () => {
    setAnswer('')
    setThinking('')
    setLast(null)
    if (!session) return
    if (pos + 1 < session.items.length) {
      setPos(pos + 1)
      return
    }
    if (!id) return
    setBusy(true)
    setErr(null)
    try {
      const res = await apiRequest<{ points: number; streakDays: number; masteryUpdated?: number; correctCount?: number; totalCount?: number }>(
        `/api/practice-sessions/${encodeURIComponent(id)}/complete`,
        { method: 'POST' },
      )
      setDone(res)
    } catch (e: any) {
      setErr(e?.message ?? '结算失败')
    } finally {
      setBusy(false)
    }
  }

  if (!id) return null
  const sessionEntries = session?.items?.map((it) => ({ item: it, review: reviews[it.problemId] ?? null })) ?? []
  const historicalReviews = session?.items?.map((it) => ({ item: it, review: reviews[it.problemId] })).filter((it) => it.review) as {
    item: SessionItem
    review: ReviewItem
  }[]
  const wrongReviews = session?.items
    ?.map((it) => ({ item: it, review: reviews[it.problemId] }))
    .filter((it) => it.review && !it.review.isCorrect) as { item: SessionItem; review: ReviewItem }[]

  return (
    <div className="page">
      <div className="rowBetween">
        <h1>{guardianView ? '练习详情' : '练习中'}</h1>
        <Link className="btnSecondary" to={backPath}>
          返回
        </Link>
      </div>
      {err ? <div className="error">{err}</div> : null}
      {!session ? (
        <div className="muted">加载中…</div>
      ) : guardianView ? (
        <div className="card form">
          <div className="rowBetween">
            <h2>练习记录</h2>
            <div className="muted">{new Date(session.startedAt).toLocaleString()}</div>
          </div>
          <div className="metaLine">
            <span className="pill">{session.mode === 'knowledge' ? '按知识点' : session.mode === 'unmastered' ? '未掌握' : '随机'}</span>
            <span className="pill">{session.endedAt ? '已完成' : '进行中'}</span>
            <span className="pill">题数 {session.items.length}</span>
          </div>
          {session.endedAt ? <div className="muted">完成时间：{new Date(session.endedAt).toLocaleString()}</div> : null}
          {sessionEntries.length === 0 ? (
            <div className="muted">这次练习还没有题目记录。</div>
          ) : (
            sessionEntries.map(({ item: entryItem, review }, idx) => (
              <div key={entryItem.problemId} className={review && !review.isCorrect ? 'stat practiceReviewCard wrong' : 'stat practiceReviewCard'}>
                <QuestionComparison item={entryItem} indexLabel={`${idx + 1}.`} showSource />
                <div className="metaLine">
                  <span className="pill">{generationModeLabel(entryItem.generationMode)}</span>
                  <span className="pill">
                    {review ? (review.isCorrect ? '答对' : '答错') : '未作答'}
                  </span>
                </div>
                <div className="practiceReviewText">孩子答案：{review?.answerInput || '未填写'}</div>
                <div className="practiceReviewText">{reviewAnswerLabel(entryItem, review?.expectedAnswer || entryItem.expectedAnswer || '')}</div>
                <div className="practiceReviewText">{matchTypeLabel(review?.matchType || 'history_review')}</div>
                {review?.aiReason ? <div className="muted">智能复判说明：{review.aiReason}</div> : null}
                {guardianView ? (
                  <Link className="btnSecondary btnSmall" to={`/problems/${entryItem.problemId}`} state={{ from: location.pathname }}>
                    查看原题并修改
                  </Link>
                ) : null}
              </div>
            ))
          )}
          <Link className="btn" to={backPath}>
            返回练习记录
          </Link>
        </div>
      ) : done ? (
        <div className="card">
          <h2>完成</h2>
          <div className="muted">本次获得积分：{done.points}</div>
          <div className="muted">连续天数：{done.streakDays}</div>
          <div className="muted">
            本次答对：{done.correctCount ?? 0} / {done.totalCount ?? 0}
          </div>
          <div className="muted">已同步更新掌握状态：{done.masteryUpdated ?? 0} 题</div>
          {wrongReviews.length > 0 ? (
            <div className="form" style={{ marginTop: 12 }}>
              <h2>错题回看</h2>
              {wrongReviews.map(({ item, review }, idx) => (
                <div key={item.problemId} className="stat practiceReviewCard wrong">
                  <QuestionComparison item={item} indexLabel={`${idx + 1}.`} showSource={false} />
                  <div className="metaLine">
                    <span className="pill">{generationModeLabel(item.generationMode)}</span>
                  </div>
                  <div className="practiceReviewText">你的答案：{review.answerInput || '未填写'}</div>
                  <div className="practiceReviewText">{reviewAnswerLabel(item, review.expectedAnswer || '')}</div>
                  <div className="error">{matchTypeLabel(review.matchType || 'history_review')}</div>
                  {review.aiReason ? <div className="muted">智能复判说明：{review.aiReason}</div> : null}
                {guardianView ? (
                  <Link className="btnSecondary btnSmall" to={`/problems/${item.problemId}`} state={{ from: location.pathname }}>
                    查看原题并修改
                  </Link>
                ) : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="muted">本次没有错题，继续保持。</div>
          )}
          <Link className="btn" to="/">
            回到首页
          </Link>
        </div>
      ) : session.endedAt ? (
        <div className="card form">
          <div className="rowBetween">
            <h2>练习详情</h2>
            <div className="muted">{new Date(session.endedAt).toLocaleString()}</div>
          </div>
          {historicalReviews.length === 0 ? (
            <div className="muted">这次练习还没有记录到答题详情。</div>
          ) : (
            historicalReviews.map(({ item, review }, idx) => (
              <div key={item.problemId} className={review.isCorrect ? 'stat practiceReviewCard' : 'stat practiceReviewCard wrong'}>
                <QuestionComparison item={item} indexLabel={`${idx + 1}.`} showSource={false} />
                <div className="metaLine">
                  <span className="pill">{generationModeLabel(item.generationMode)}</span>
                  <span className="pill">{review.isCorrect ? '答对' : '答错'}</span>
                </div>
                <div className="practiceReviewText">你的答案：{review.answerInput || '未填写'}</div>
                <div className="practiceReviewText">{reviewAnswerLabel(item, review.expectedAnswer || item.expectedAnswer || '')}</div>
                <div className="practiceReviewText">{matchTypeLabel(review.matchType || 'history_review')}</div>
                {review.aiReason ? <div className="muted">智能复判说明：{review.aiReason}</div> : null}
                {guardianView ? (
                  <Link className="btnSecondary btnSmall" to={`/problems/${item.problemId}`} state={{ from: location.pathname }}>
                    查看原题并修改
                  </Link>
                ) : null}
              </div>
            ))
          )}
          <Link className="btn" to={backPath}>
            返回练习页
          </Link>
        </div>
      ) : session.items.length === 0 ? (
        <div className="card">
          <div className="muted">还没有 ready 状态的错题。先去把错题状态改成 ready。</div>
          <Link className="btn" to="/problems">
            去错题列表
          </Link>
        </div>
      ) : (
        <div className="practiceStage">
          <div className="practiceHero">
            <h1>错题练习</h1>
            <p className="muted">按原题练习，检测掌握情况。</p>
          </div>
          <div className="card practiceQuestionCard">
            <div className="practiceCardHead">
              <div className="practiceCardTitle">练习题</div>
              <div className="metaLine">
                <span className="pill">{session.mode === 'knowledge' ? '按知识点' : session.mode === 'unmastered' ? '未掌握' : '随机'}</span>
                <span className="pill">{generationModeLabel(item?.generationMode)}</span>
                <span className="pill">
                  {pos + 1} / {session.items.length}
                </span>
              </div>
            </div>
            {item ? (
              <QuestionComparison item={item} showSource={false} />
            ) : (
              <div className="practiceQuestionText">未填写题干</div>
            )}
          </div>
          <div className="card practiceAnswerCard">
            <div className="practiceAnswerTitle">你的答案</div>
            <label className="field">
              <textarea
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="输入你的答案..."
                rows={2}
                autoFocus
              />
            </label>
            <label className="field">
              <textarea
                value={thinking}
                onChange={(e) => setThinking(e.target.value)}
                placeholder="记录解题思路（可选）..."
                rows={4}
              />
            </label>
            {last ? (
              <div className={last.isCorrect ? 'muted practiceResultOk' : 'error'}>
                {last.isCorrect
                  ? `答对了：${matchTypeLabel(last.matchType || 'exact')}`
                  : isVariantItem(item)
                    ? '答错了：这道变形题已由大模型综合判定'
                    : `答错了：标准答案是 ${last.expectedAnswer || '未填写'}`}
              </div>
            ) : null}
            {last?.aiReason ? <div className="muted">智能复判说明：{last.aiReason}</div> : null}
            {last?.pointsAwarded ? <div className="muted">本题获得积分：+{last.pointsAwarded}</div> : null}
          </div>
          <div className="practiceSubmitBar">
            {!last ? (
              <button className="btn practiceSubmitBtn" type="button" disabled={busy || !answer.trim()} onClick={submit}>
                {busy ? '提交中…' : '提交答案'}
              </button>
            ) : (
              <button className="btn practiceSubmitBtn" type="button" disabled={busy} onClick={next}>
                {busy ? '结算中…' : pos + 1 < session.items.length ? '下一题' : '完成并结算'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
