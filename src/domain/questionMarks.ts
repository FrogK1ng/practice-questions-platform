export const QUESTION_MARK_SCHEMA_VERSION = 1 as const

export type QuestionMarkSource = 'auto' | 'manual'

/**
 * Per-question "already done" state. This is deliberately separate from
 * wrong-book records: a manual mark / unmark must not rewrite answer history.
 */
export interface QuestionMarkRecord {
  storageVersion: typeof QUESTION_MARK_SCHEMA_VERSION
  subjectId: string
  questionId: string
  done: boolean
  source: QuestionMarkSource
  updatedAt: string
}

export function isQuestionMarkRecord(value: unknown): value is QuestionMarkRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    candidate.storageVersion === QUESTION_MARK_SCHEMA_VERSION &&
    typeof candidate.subjectId === 'string' &&
    candidate.subjectId.length > 0 &&
    typeof candidate.questionId === 'string' &&
    candidate.questionId.length > 0 &&
    typeof candidate.done === 'boolean' &&
    (candidate.source === 'auto' || candidate.source === 'manual') &&
    typeof candidate.updatedAt === 'string' &&
    candidate.updatedAt.length > 0
  )
}

export function createQuestionMarkRecord(
  subjectId: string,
  questionId: string,
  done: boolean,
  source: QuestionMarkSource,
  updatedAt: string,
): QuestionMarkRecord {
  if (subjectId.trim() === '' || questionId.trim() === '') {
    throw new Error('已做标记必须包含题库与题目 id。')
  }
  return {
    storageVersion: QUESTION_MARK_SCHEMA_VERSION,
    subjectId,
    questionId,
    done,
    source,
    updatedAt,
  }
}

export function doneQuestionIds(
  marks: readonly QuestionMarkRecord[],
  subjectId: string,
): Set<string> {
  const result = new Set<string>()
  for (const mark of marks) {
    if (mark.subjectId === subjectId && mark.done) result.add(mark.questionId)
  }
  return result
}
