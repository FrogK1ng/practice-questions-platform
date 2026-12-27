import {
  isSelfAssessedQuestion,
  type Bank,
  type Question,
  type QuestionType,
} from './bank'
import {
  validatePaperBlueprint,
  validatePaperBlueprintReferences,
  type PaperBlueprint,
  type PaperSectionOrder,
} from './blueprint'
import {
  arrangePracticeQuestionIds,
  getOrderedQuestions,
  gradeObjective,
  isObjectiveQuestion,
  type LearningOutcome,
  type SelfAssessment,
  type UserResponse,
} from './practice'
import { buildChoiceOptionOrders } from './optionOrder'
import type { ValidationIssue } from './validateBank'

export const PAPER_EXAM_SCHEMA_VERSION = 1 as const

export interface PaperExamSection {
  id: string
  name: string
  type: QuestionType
  questionIds: string[]
  pointsPerQuestion: number
  order: PaperSectionOrder
}

export interface PaperAnswerRecord {
  response: UserResponse
  savedAt: string
  selfAssessment?: SelfAssessment
  assessedAt?: string
}

/**
 * A generated paper instance and its exam state. Only one current exam is kept
 * per subject in local storage (like the single current practice session).
 */
export interface PaperExam {
  storageVersion: typeof PAPER_EXAM_SCHEMA_VERSION
  examId: string
  subjectId: string
  bankId: string
  title: string
  /** Snapshot of the validated blueprint used to generate this paper. */
  blueprint: PaperBlueprint
  seed: number
  sections: PaperExamSection[]
  totalPoints: number
  timeLimitMinutes?: number
  createdAt: string
  startedAt: string
  updatedAt: string
  submittedAt?: string
  currentIndex: number
  answers: Record<string, PaperAnswerRecord>
  /** Persisted display order of choice options for this exam instance. */
  optionOrders?: Record<string, string[]>
}

export interface PaperGenerationIssue extends ValidationIssue {
  requiredCount?: number
  availableCount?: number
  shortage?: number
}

export type PaperGenerationResult =
  | { ok: true; value: PaperExam }
  | { ok: false; errors: PaperGenerationIssue[] }

export interface PaperOutcomeInput {
  questionId: string
  outcome: LearningOutcome
  answeredAt: string
}

export interface PaperExamSummary {
  totalQuestions: number
  answered: number
  unanswered: number
  objectiveCorrect: number
  objectiveIncorrect: number
  selfKnown: number
  selfFuzzy: number
  selfUnknown: number
  pendingSelfAssessment: number
  needsReview: number
  score: number
  totalPoints: number
  final: boolean
}

function pointsToCents(points: number): number {
  return Math.round(points * 100)
}

function centsToPoints(cents: number): number {
  return cents / 100
}

export function blueprintQuestionCount(blueprint: PaperBlueprint): number {
  return blueprint.sections.reduce((total, section) => total + section.count, 0)
}

export function blueprintTotalPoints(blueprint: PaperBlueprint): number {
  return centsToPoints(
    blueprint.sections.reduce(
      (total, section) =>
        total + section.count * pointsToCents(section.pointsPerQuestion),
      0,
    ),
  )
}

export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function newRandomSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buffer = new Uint32Array(1)
    crypto.getRandomValues(buffer)
    return buffer[0] ?? 0
  }
  return Math.floor(Math.random() * 0xffffffff)
}

function chooseRandom<T>(items: readonly T[], count: number, random: () => number): T[] {
  const pool = [...items]
  for (let index = 0; index < count; index += 1) {
    const swapIndex = index + Math.floor(random() * (pool.length - index))
    const current = pool[index]
    const target = pool[swapIndex]
    pool[index] = target
    pool[swapIndex] = current
  }
  return pool.slice(0, count)
}

/**
 * Validate references and draw a complete exam atomically in memory. Each
 * section draws randomly without replacement from its eligible candidates;
 * `order` then arranges the drawn set. No partial exam is returned when any
 * section is short.
 */
export function generatePaperExam(
  blueprint: PaperBlueprint,
  bank: Bank,
  options: {
    examId: string
    now?: string
    newSeed?: () => number
    /** Question ids temporarily unavailable to the draw (e.g. already done). */
    excludedQuestionIds?: Iterable<string>
  },
): PaperGenerationResult {
  const validated = validatePaperBlueprint(blueprint)
  if (!validated.ok) return { ok: false, errors: validated.errors }
  const normalized = validated.value

  const referenceErrors = validatePaperBlueprintReferences(normalized, bank)
  if (referenceErrors.length > 0) {
    return { ok: false, errors: referenceErrors }
  }

  const seed = normalized.seed ?? options.newSeed?.() ?? newRandomSeed()
  if (!Number.isSafeInteger(seed)) {
    throw new Error('Paper blueprint seed must be a safe integer.')
  }
  const random = createSeededRandom(seed)
  const excluded = new Set(options.excludedQuestionIds ?? [])
  const used = new Set<string>()
  const generatedSections: PaperExamSection[] = []
  const optionOrders: Record<string, string[]> = {}
  let totalCents = 0

  for (const [sectionIndex, section] of normalized.sections.entries()) {
    const candidates = getOrderedQuestions(bank, {
      types: [section.type],
      chapterIds: section.filters.chapterIds ?? [],
      knowledgePointIds: section.filters.knowledgePointIds ?? [],
    }).filter((question) => {
      if (excluded.has(question.id)) return false
      if (used.has(question.id)) return false
      const difficulty = section.filters.difficulty
      if (difficulty === undefined) return true
      return (
        question.difficulty !== undefined &&
        question.difficulty >= difficulty.min &&
        question.difficulty <= difficulty.max
      )
    })

    if (candidates.length < section.count) {
      const shortage = section.count - candidates.length
      const issue: PaperGenerationIssue = {
        code: 'SECTION_SHORTAGE',
        path: `$.sections[${sectionIndex}]`,
        message: `大题「${section.name}」（${section.id}）需要 ${section.count} 道，当前可用 ${candidates.length} 道，还缺 ${shortage} 道。整份试卷未生成。`,
        sectionId: section.id,
        requiredCount: section.count,
        availableCount: candidates.length,
        shortage,
      }
      return { ok: false, errors: [issue] }
    }

    const selected = chooseRandom(candidates, section.count, random)
    const canonicalIndex = new Map(
      candidates.map((question, index) => [question.id, index]),
    )
    let ordered: Question[]
    if (section.order === 'sequential') {
      ordered = [...selected].sort(
        (left, right) =>
          (canonicalIndex.get(left.id) ?? 0) - (canonicalIndex.get(right.id) ?? 0),
      )
    } else if (section.order === 'reverse') {
      ordered = [...selected].sort(
        (left, right) =>
          (canonicalIndex.get(right.id) ?? 0) - (canonicalIndex.get(left.id) ?? 0),
      )
    } else {
      const byId = new Map(selected.map((question) => [question.id, question]))
      ordered = arrangePracticeQuestionIds(
        selected.map((question) => question.id),
        'random',
        random,
      ).map((id) => byId.get(id)!)
    }

    for (const question of ordered) used.add(question.id)
    if (normalized.shuffleOptions === true) {
      Object.assign(optionOrders, buildChoiceOptionOrders(ordered, random))
    }
    generatedSections.push({
      id: section.id,
      name: section.name,
      type: section.type,
      questionIds: ordered.map((question) => question.id),
      pointsPerQuestion: section.pointsPerQuestion,
      order: section.order,
    })
    totalCents += section.count * pointsToCents(section.pointsPerQuestion)
  }

  const now = options.now ?? new Date().toISOString()
  const exam: PaperExam = {
    storageVersion: PAPER_EXAM_SCHEMA_VERSION,
    examId: options.examId,
    subjectId: bank.subject.id,
    bankId: bank.subject.id,
    title: normalized.title,
    blueprint: normalized,
    seed,
    sections: generatedSections,
    totalPoints: centsToPoints(totalCents),
    createdAt: now,
    startedAt: now,
    updatedAt: now,
    currentIndex: 0,
    answers: {},
    ...(Object.keys(optionOrders).length === 0 ? {} : { optionOrders }),
  }
  if (normalized.timeLimitMinutes !== undefined) {
    exam.timeLimitMinutes = normalized.timeLimitMinutes
  }
  return { ok: true, value: exam }
}

export function getExamQuestionIds(exam: PaperExam): string[] {
  return exam.sections.flatMap((section) => section.questionIds)
}

export function getMissingExamQuestionIds(exam: PaperExam, bank: Bank): string[] {
  const known = new Set(bank.questions.map((question) => question.id))
  return getExamQuestionIds(exam).filter((id) => !known.has(id))
}

export function isExamResponseComplete(
  question: Question,
  response: UserResponse,
): boolean {
  if (isSelfAssessedQuestion(question)) {
    return typeof response === 'string' && response.trim() !== ''
  }
  if (question.type === 'multiple_choice') {
    return Array.isArray(response) && response.length > 0
  }
  if (question.type === 'true_false') return typeof response === 'boolean'
  return (
    typeof response === 'string' &&
    question.options.some((option) => option.id === response)
  )
}

function examQuestionPoints(exam: PaperExam): Map<string, number> {
  const points = new Map<string, number>()
  for (const section of exam.sections) {
    for (const questionId of section.questionIds) {
      points.set(questionId, section.pointsPerQuestion)
    }
  }
  return points
}

/**
 * Compute score and counts from stored exam answers. Only the current
 * self-assessment is used for reference-answer questions (fill-in-the-blank
 * and short-answer): 会 earns full points, 模糊/不会 earn zero. Pending
 * self-assessments are reported so the UI never presents a partial score as
 * final.
 */
export function summarizePaperExam(exam: PaperExam, bank: Bank): PaperExamSummary {
  const questionById = new Map(bank.questions.map((question) => [question.id, question]))
  const pointsByQuestion = examQuestionPoints(exam)
  let totalCents = 0
  let earnedCents = 0
  let unanswered = 0
  let objectiveCorrect = 0
  let objectiveIncorrect = 0
  let selfKnown = 0
  let selfFuzzy = 0
  let selfUnknown = 0
  let pendingSelfAssessment = 0

  for (const [questionId, points] of pointsByQuestion) {
    const question = questionById.get(questionId)
    if (question === undefined) {
      throw new Error(`试卷引用了不存在的题目：${questionId}`)
    }
    const pointsCents = pointsToCents(points)
    totalCents += pointsCents
    const answer = exam.answers[questionId]
    if (answer === undefined || !isExamResponseComplete(question, answer.response)) {
      unanswered += 1
      continue
    }
    if (isObjectiveQuestion(question)) {
      if (gradeObjective(question, answer.response)) {
        objectiveCorrect += 1
        earnedCents += pointsCents
      } else {
        objectiveIncorrect += 1
      }
      continue
    }
    if (answer.selfAssessment === 'known') {
      selfKnown += 1
      earnedCents += pointsCents
    } else if (answer.selfAssessment === 'fuzzy') {
      selfFuzzy += 1
    } else if (answer.selfAssessment === 'unknown') {
      selfUnknown += 1
    } else if (answer.selfAssessment === undefined) {
      pendingSelfAssessment += 1
    }
  }

  return {
    totalQuestions: pointsByQuestion.size,
    answered: pointsByQuestion.size - unanswered,
    unanswered,
    objectiveCorrect,
    objectiveIncorrect,
    selfKnown,
    selfFuzzy,
    selfUnknown,
    pendingSelfAssessment,
    needsReview: objectiveIncorrect + selfFuzzy + selfUnknown,
    score: centsToPoints(earnedCents),
    totalPoints: centsToPoints(totalCents),
    final: pendingSelfAssessment === 0,
  }
}

/**
 * Lock answers and record objective outcomes. Reference-answer questions are
 * deliberately left unassessed for the post-submit reference/self-assessment
 * flow. The repository commits the exam update and these learning outcomes
 * atomically.
 */
export function submitPaperExam(
  exam: PaperExam,
  bank: Bank,
  submittedAt: string,
): { exam: PaperExam; outcomes: PaperOutcomeInput[] } {
  if (exam.submittedAt !== undefined) {
    throw new Error('这份试卷已经交卷。')
  }
  const missing = getMissingExamQuestionIds(exam, bank)
  if (missing.length > 0) {
    throw new Error('试卷包含当前题库不存在的题目，请返回组卷中心重新生成。')
  }
  const questionById = new Map(bank.questions.map((question) => [question.id, question]))
  const outcomes: PaperOutcomeInput[] = []

  for (const section of exam.sections) {
    for (const questionId of section.questionIds) {
      const question = questionById.get(questionId)
      if (question === undefined || !isObjectiveQuestion(question)) continue
      const answer = exam.answers[questionId]
      if (answer === undefined || !isExamResponseComplete(question, answer.response)) {
        continue
      }
      outcomes.push({
        questionId,
        outcome: gradeObjective(question, answer.response) ? 'correct' : 'incorrect',
        answeredAt: answer.savedAt,
      })
    }
  }

  return {
    exam: { ...exam, submittedAt, updatedAt: submittedAt },
    outcomes,
  }
}

/**
 * Apply a post-submit reference-answer self-assessment. The reference/review
 * UI calls this only after submission and only while the answer has a
 * response. Calling it again replaces the previous assessment so a misclick
 * can be corrected. The exported name is kept for existing callers and data.
 */
export function assessPaperShortAnswer(
  exam: PaperExam,
  bank: Bank,
  questionId: string,
  assessment: SelfAssessment,
  assessedAt: string,
): { exam: PaperExam; outcome: PaperOutcomeInput } {
  if (exam.submittedAt === undefined) {
    throw new Error('交卷后才能完成参考答案自评。')
  }
  const question = bank.questions.find((item) => item.id === questionId)
  if (question === undefined || !isSelfAssessedQuestion(question)) {
    throw new Error('这不是当前试卷中可自评的题目。')
  }
  const answer = exam.answers[questionId]
  if (answer === undefined || !isExamResponseComplete(question, answer.response)) {
    throw new Error('未作答的题目不能自评。')
  }
  const updatedExam: PaperExam = {
    ...exam,
    updatedAt: assessedAt,
    answers: {
      ...exam.answers,
      [questionId]: { ...answer, selfAssessment: assessment, assessedAt },
    },
  }
  return {
    exam: updatedExam,
    outcome: { questionId, outcome: assessment, answeredAt: answer.savedAt },
  }
}
