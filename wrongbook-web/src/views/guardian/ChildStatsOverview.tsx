import { masteryLabel, mistakeReasonLabel } from '../../lib/problemMeta'

export type Overview = {
  totalSessions: number
  totalAttempts: number
  correctRate: number
  streakDays: number
  points: number
  totalProblems: number
  readyProblems: number
  draftProblems: number
  mastery: { unmastered: number; practicing: number; mastered: number; untagged: number }
  topKnowledgeTags: { label: string; count: number }[]
  topMistakeReasons: { label: string; count: number }[]
  recentPracticeDays: { date: string; count: number }[]
  topGradeTerms: { label: string; count: number }[]
  topSubjects: { label: string; count: number }[]
}

export const EMPTY_OVERVIEW: Overview = {
  totalSessions: 0,
  totalAttempts: 0,
  correctRate: 0,
  streakDays: 0,
  points: 0,
  totalProblems: 0,
  readyProblems: 0,
  draftProblems: 0,
  mastery: { unmastered: 0, practicing: 0, mastered: 0, untagged: 0 },
  topKnowledgeTags: [],
  topMistakeReasons: [],
  recentPracticeDays: [],
  topGradeTerms: [],
  topSubjects: [],
}

export function normalizeOverview(overview: Partial<Overview> | null | undefined): Overview {
  return {
    ...EMPTY_OVERVIEW,
    ...overview,
    mastery: { ...EMPTY_OVERVIEW.mastery, ...(overview?.mastery ?? {}) },
    topKnowledgeTags: Array.isArray(overview?.topKnowledgeTags) ? overview.topKnowledgeTags : [],
    topMistakeReasons: Array.isArray(overview?.topMistakeReasons) ? overview.topMistakeReasons : [],
    recentPracticeDays: Array.isArray(overview?.recentPracticeDays) ? overview.recentPracticeDays : [],
    topGradeTerms: Array.isArray(overview?.topGradeTerms) ? overview.topGradeTerms : [],
    topSubjects: Array.isArray(overview?.topSubjects) ? overview.topSubjects : [],
  }
}

type Props = {
  overview: Overview
  onGradeTermSelect?: (label: string) => void
  onSubjectSelect?: (label: string) => void
  mode?: 'full' | 'summary'
}

export function ChildStatsOverview({ overview, onGradeTermSelect, onSubjectSelect, mode = 'full' }: Props) {
  const isSummary = mode === 'summary'
  return (
    <>
      <div className="grid">
        <div className="stat">
          <div className="statLabel">练习次数</div>
          <div className="statValue">{overview.totalSessions}</div>
        </div>
        <div className="stat">
          <div className="statLabel">作答题数</div>
          <div className="statValue">{overview.totalAttempts}</div>
        </div>
        <div className="stat">
          <div className="statLabel">正确率</div>
          <div className="statValue">{Math.round(overview.correctRate * 100)}%</div>
        </div>
        <div className="stat">
          <div className="statLabel">连续天数</div>
          <div className="statValue">{overview.streakDays}</div>
        </div>
        <div className="stat">
          <div className="statLabel">可练习</div>
          <div className="statValue">{overview.readyProblems}</div>
        </div>
        <div className="stat">
          <div className="statLabel">待审核</div>
          <div className="statValue">{overview.draftProblems}</div>
        </div>
        {isSummary ? null : (
          <>
            <div className="stat">
              <div className="statLabel">积分</div>
              <div className="statValue">{overview.points}</div>
            </div>
            <div className="stat">
              <div className="statLabel">错题总数</div>
              <div className="statValue">{overview.totalProblems}</div>
            </div>
          </>
        )}
      </div>

      {isSummary ? (
        <div className="card guardianSummaryNote">
          <div className="muted">详细趋势、知识点、学科和筛选统计请进入“完整统计”查看。</div>
        </div>
      ) : (
        <div className="grid">
        <div className="stat">
          <div className="statLabel">掌握状态分布</div>
          <div className="metaLine">
            <span className="pill">
              {masteryLabel('unmastered')} {overview.mastery.unmastered}
            </span>
            <span className="pill">
              {masteryLabel('practicing')} {overview.mastery.practicing}
            </span>
            <span className="pill">
              {masteryLabel('mastered')} {overview.mastery.mastered}
            </span>
            <span className="pill">未标注 {overview.mastery.untagged}</span>
          </div>
        </div>

        <div className="stat">
          <div className="statLabel">高频知识点</div>
          <div className="metaLine">
            {overview.topKnowledgeTags.length === 0 ? (
              <span className="muted">暂无</span>
            ) : (
              overview.topKnowledgeTags.map((item) => (
                <span key={item.label} className="pill">
                  {item.label} {item.count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="stat">
          <div className="statLabel">高频错因</div>
          <div className="metaLine">
            {overview.topMistakeReasons.length === 0 ? (
              <span className="muted">暂无</span>
            ) : (
              overview.topMistakeReasons.map((item) => (
                <span key={item.label} className="pill">
                  {mistakeReasonLabel(item.label)} {item.count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="stat">
          <div className="statLabel">年级学期分布</div>
          <div className="metaLine">
            {overview.topGradeTerms.length === 0 ? (
              <span className="muted">暂无</span>
            ) : onGradeTermSelect ? (
              overview.topGradeTerms.map((item) => (
                <button key={item.label} type="button" className="pill pillButton" onClick={() => onGradeTermSelect(item.label)}>
                  {item.label} {item.count}
                </button>
              ))
            ) : (
              overview.topGradeTerms.map((item) => (
                <span key={item.label} className="pill">
                  {item.label} {item.count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="stat">
          <div className="statLabel">学科分布</div>
          <div className="metaLine">
            {overview.topSubjects.length === 0 ? (
              <span className="muted">暂无</span>
            ) : onSubjectSelect ? (
              overview.topSubjects.map((item) => (
                <button key={item.label} type="button" className="pill pillButton" onClick={() => onSubjectSelect(item.label)}>
                  {item.label} {item.count}
                </button>
              ))
            ) : (
              overview.topSubjects.map((item) => (
                <span key={item.label} className="pill">
                  {item.label} {item.count}
                </span>
              ))
            )}
          </div>
        </div>

        <div className="stat">
          <div className="statLabel">最近 7 天练习趋势</div>
          <div className="trendChart">
            {overview.recentPracticeDays.length === 0 ? (
              <span className="muted">暂无</span>
            ) : (
              overview.recentPracticeDays.map((item) => {
                const max = Math.max(1, ...overview.recentPracticeDays.map((it) => it.count))
                const height = item.count === 0 ? 8 : Math.max(16, Math.round((item.count / max) * 72))
                return (
                  <div key={item.date} className="trendBarWrap">
                    <div className="trendBar" style={{ height }} title={`${item.date}：${item.count} 次`} />
                    <div className="trendLabel">{item.date.slice(5)}</div>
                  </div>
                )
              })
            )}
          </div>
        </div>
        </div>
      )}
    </>
  )
}
