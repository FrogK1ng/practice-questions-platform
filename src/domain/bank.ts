export const BANK_FORMAT = 'practice-questions-bank' as const
export const SUPPORTED_SCHEMA_VERSION = 2 as const
export const SUPPORTED_SCHEMA_VERSIONS = [1, SUPPORTED_SCHEMA_VERSION] as const
export type BankSchemaVersion = (typeof SUPPORTED_SCHEMA_VERSIONS)[number]

export const QUESTION_TYPES = [
  'single_choice',
  'multiple_choice',
  'true_false',
  'fill_blank',
  'short_answer',
] as const

export type QuestionType = (typeof QUESTION_TYPES)[number]

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single_choice: '单选题',
  multiple_choice: '多选题',
  true_false: '判断题',
  fill_blank: '填空题',
  short_answer: '简答题',
}

export interface SubjectMeta {
  id: string
  name: string
  description?: string
}

export interface Chapter {
  id: string
  name: string
  order: number
}

export interface KnowledgePoint {
  id: string
  name: string
  chapterId: string
  order: number
}

export interface ChoiceOption {
  id: string
  text: string
}

interface QuestionBase {
  id: string
  chapterId: string
  knowledgePointIds: string[]
  order: number
  stem: string
  explanation?: string
  difficulty?: number
  tags?: string[]
  source?: string
}

export interface SingleChoiceQuestion extends QuestionBase {
  type: 'single_choice'
  options: ChoiceOption[]
  answer: string
}

export interface MultipleChoiceQuestion extends QuestionBase {
  type: 'multiple_choice'
  options: ChoiceOption[]
  answer: string[]
}

export interface TrueFalseQuestion extends QuestionBase {
  type: 'true_false'
  answer: boolean
}

export interface ShortAnswerQuestion extends QuestionBase {
  type: 'short_answer'
  answer: string
}

export interface FillBlankQuestion extends QuestionBase {
  type: 'fill_blank'
  answer: string
}

export type Question =
  | SingleChoiceQuestion
  | MultipleChoiceQuestion
  | TrueFalseQuestion
  | FillBlankQuestion
  | ShortAnswerQuestion

/** A validated v1 or v2 bank after optional arrays have been defaulted. */
export interface Bank {
  format: typeof BANK_FORMAT
  schemaVersion: BankSchemaVersion
  subject: SubjectMeta
  chapters: Chapter[]
  knowledgePoints: KnowledgePoint[]
  questions: Question[]
  updatedAt?: string
}

export interface BankSummary {
  subjectId: string
  subjectName: string
  chapterCount: number
  knowledgePointCount: number
  questionCount: number
  byType: Record<QuestionType, number>
}

export function isQuestionType(value: unknown): value is QuestionType {
  return (
    typeof value === 'string' &&
    (QUESTION_TYPES as readonly string[]).includes(value)
  )
}

/**
 * Both fill-in-the-blank and short-answer questions use a free-text response
 * followed by reference-answer comparison and self-assessment. They are still
 * distinct question types for filtering, grouping and reporting.
 */
export function isSelfAssessedQuestion(
  question: Question,
): question is FillBlankQuestion | ShortAnswerQuestion {
  return question.type === 'fill_blank' || question.type === 'short_answer'
}

export function summarizeBank(bank: Bank): BankSummary {
  const byType = Object.fromEntries(
    QUESTION_TYPES.map((type) => [type, 0]),
  ) as Record<QuestionType, number>

  for (const question of bank.questions) {
    byType[question.type] += 1
  }

  return {
    subjectId: bank.subject.id,
    subjectName: bank.subject.name,
    chapterCount: bank.chapters.length,
    knowledgePointCount: bank.knowledgePoints.length,
    questionCount: bank.questions.length,
    byType,
  }
}
