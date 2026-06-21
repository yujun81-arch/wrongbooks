export type ProblemStatus = 'draft' | 'ready' | 'archived'

export type Problem = {
  id: string
  subject: 'math'
  status: ProblemStatus
  imageUrl?: string | null
  ocrText?: string | null
  questionText?: string | null
  answerText?: string | null
  metaJson?: string | null
  createdAt: string
  updatedAt: string
}
