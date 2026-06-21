export type WorksheetExercise = {
  question: string
  answer: string
  knowledgeTag: string
  mistakeFocus: string
  difficulty: number
}

export type Worksheet = {
  title: string
  summary?: string
  exercises: WorksheetExercise[]
  sourceCount?: number
  subjectLabel?: string
  gradeTerm?: string
  entryDate?: string
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function downloadWorksheetAsWord(worksheet: Worksheet) {
  const createdAt = new Date().toLocaleString('zh-CN')
  const html = `<!DOCTYPE html>
  <html lang="zh-CN">
    <head>
      <meta charset="UTF-8" />
      <title>${escapeHtml(worksheet.title)}</title>
      <style>
        body { font-family: "Microsoft YaHei", sans-serif; color: #222; line-height: 1.7; padding: 28px; }
        h1 { font-size: 24px; margin: 0 0 10px; }
        h2 { font-size: 18px; margin: 0 0 12px; }
        .muted { color: #666; font-size: 12px; margin-bottom: 14px; }
        .summary { margin: 12px 0 18px; padding: 12px; border: 1px solid #ddd; border-radius: 8px; background: #fafafa; }
        .item { margin: 0 0 24px; page-break-inside: avoid; }
        .q { font-weight: 700; margin-bottom: 8px; }
        .answer-box { border: 1px solid #cfcfcf; border-radius: 8px; padding: 10px 12px 6px; margin-top: 10px; min-height: 132px; }
        .answer-title { color: #666; font-size: 12px; margin-bottom: 4px; }
        .line { border-bottom: 1px solid #999; height: 28px; margin-top: 10px; }
      </style>
    </head>
    <body>
      <h1>${escapeHtml(worksheet.title)}</h1>
      <div class="muted">生成时间：${escapeHtml(createdAt)}${worksheet.sourceCount ? ` · 参考错题：${worksheet.sourceCount} 道` : ''}</div>
      <div class="muted">学科：${escapeHtml(worksheet.subjectLabel || '数学')} · 年级学期：${escapeHtml(worksheet.gradeTerm || '四年级第二学期')} · 参考录入日期：${escapeHtml(worksheet.entryDate || '未指定')}</div>
      ${worksheet.summary ? `<div class="summary">${escapeHtml(worksheet.summary)}</div>` : ''}
      <h2>练习题</h2>
      ${worksheet.exercises
        .map(
          (it, idx) => `<div class="item">
            <div class="q">${idx + 1}. ${escapeHtml(it.question)}</div>
            <div class="answer-box">
              <div class="answer-title">作答区</div>
              <div class="line"></div>
              <div class="line"></div>
              <div class="line"></div>
              <div class="line"></div>
            </div>
          </div>`,
        )
        .join('')}
    </body>
  </html>`

  const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${worksheet.title || '错题巩固练习'}.doc`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
