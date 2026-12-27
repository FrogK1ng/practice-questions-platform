import {
  QUESTION_TYPES,
  isSelfAssessedQuestion,
  type Bank,
  type Chapter,
  type FillBlankQuestion,
  type Question,
  type QuestionType,
  type ShortAnswerQuestion,
} from './bank'

export interface PracticeFilters {
  types: QuestionType[]
  chapterIds: string[]
  knowledgePointIds: string[]
}

export interface KnowledgePointGroup {
  chapterId: string
  chapterName: string
  knowledgePoints: Bank['knowledgePoints']
}

export interface FilterCounts {
  total: number
  byType: Record<QuestionType, number>
  byChapter: Record<string, number>
  byKnowledgePoint: Record<string, number>
}

export const PRACTICE_SCHEMA_VERSION = 2 as const

export type PracticeMode = 'sequential' | 'reverse' | 'random' | 'custom'

export const PRACTICE_MODE_LABELS: Record<PracticeMode, string> = {
  sequential: '顺序',
  reverse: '倒序',
  random: '乱序',
  custom: '自定义',
}

export function isPracticeMode(value: unknown): value is PracticeMode {
  return (
    value === 'sequential' ||
    value === 'reverse' ||
    value === 'random' ||
    value === 'custom'
  )
}

export function practiceModeLabel(mode: PracticeMode): string {
  return PRACTICE_MODE_LABELS[mode]
}

export const SELF_ASSESSMENTS = [
  { value: 'known', label: '会' },
  { value: 'fuzzy', label: '模糊' },
  { value: 'unknown', label: '不会' },
] as const

export type SelfAssessment = (typeof SELF_ASSESSMENTS)[number]['value']
export type LearningOutcome = 'correct' | 'incorrect' | SelfAssessment
export type UserResponse = string | string[] | boolean

export interface ObjectiveAnswerRecord {
  kind: 'objective'
  response: UserResponse
  outcome: 'correct' | 'incorrect'
  submittedAt: string
}

export interface ShortAnswerRecord {
  kind: 'short_answer'
  response: string
  selfAssessment: SelfAssessment | null
  submittedAt: string
  assessedAt?: string
}

export type StoredAnswer = ObjectiveAnswerRecord | ShortAnswerRecord

export interface PracticeSession {
  storageVersion: typeof PRACTICE_SCHEMA_VERSION
  subjectId: string
  sessionId: string
  mode: PracticeMode
  questionIds: string[]
  /** Display order of choice options when option shuffle was enabled. */
  optionOrders?: Record<string, string[]>
  currentIndex: number
  answers: Record<string, StoredAnswer>
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export interface PracticeSummary {
  total: number
  submitted: number
  finalized: number
  unanswered: number
  pendingSelfAssessment: number
  objectiveCorrect: number
  objectiveIncorrect: number
  selfKnown: number
  selfFuzzy: number
  selfUnknown: number
  needsReview: number
}

export type ObjectiveQuestion = Exclude<
  Question,
  ShortAnswerQuestion | FillBlankQuestion
>

function compareText(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function compareChapter(left: Chapter, right: Chapter): number {
  return left.order - right.order || compareText(left.id, right.id)
}

export function isObjectiveQuestion(question: Question): question is ObjectiveQuestion {
  return !isSelfAssessedQuestion(question)
}

function matches(
  question: Question,
  types: Set<QuestionType>,
  chapterIds: Set<string>,
  knowledgePointIds: Set<string>,
): boolean {
  if (types.size > 0 && !types.has(question.type)) return false
  if (chapterIds.size > 0 && !chapterIds.has(question.chapterId)) return false
  if (
    knowledgePointIds.size > 0 &&
    !question.knowledgePointIds.some((id) => knowledgePointIds.has(id))
  ) {
    return false
  }
  return true
}

function setsFor(filters: PracticeFilters): {
  types: Set<QuestionType>
  chapterIds: Set<string>
  knowledgePointIds: Set<string>
} {
  return {
    types: new Set(filters.types),
    chapterIds: new Set(filters.chapterIds),
    knowledgePointIds: new Set(filters.knowledgePointIds),
  }
}

/**
 * All values inside one dimension are OR; different dimensions are AND.
 * An empty selection in a dimension means that dimension is unrestricted.
 */
export function getMatchingQuestions(
  bank: Bank,
  filters: PracticeFilters,
): Question[] {
  const { types, chapterIds, knowledgePointIds } = setsFor(filters)
  return bank.questions.filter((question) =>
    matches(question, types, chapterIds, knowledgePointIds),
  )
}

/**
 * Filtered questions in canonical order:
 * chapter (order, id), then question (order, id).
 */
export function getOrderedQuestions(
  bank: Bank,
  filters: PracticeFilters,
): Question[] {
  const chapterById = new Map(bank.chapters.map((chapter) => [chapter.id, chapter]))
  return getMatchingQuestions(bank, filters).sort((left, right) => {
    const leftChapter = chapterById.get(left.chapterId)!
    const rightChapter = chapterById.get(right.chapterId)!
    return (
      compareChapter(leftChapter, rightChapter) ||
      left.order - right.order ||
      compareText(left.id, right.id)
    )
  })
}

export function getOrderedQuestionIds(
  bank: Bank,
  filters: PracticeFilters,
): string[] {
  return getOrderedQuestions(bank, filters).map((question) => question.id)
}

/**
 * Arrange the selected question set for a new round. Sequential, reverse and
 * random modes always start from the canonical set above; custom mode keeps
 * the caller's explicit order. The input array is never mutated.
 */
export function arrangePracticeQuestionIds(
  questionIds: readonly string[],
  mode: PracticeMode,
  random: () => number = Math.random,
): string[] {
  const arranged = [...questionIds]
  if (mode === 'reverse') return arranged.reverse()
  if (mode !== 'random') return arranged

  for (let index = arranged.length - 1; index > 0; index -= 1) {
    const raw = random()
    const bounded = Number.isFinite(raw)
      ? Math.min(Math.max(raw, 0), 0.9999999999999999)
      : 0
    const swapIndex = Math.floor(bounded * (index + 1))
    const current = arranged[index]
    const target = arranged[swapIndex]
    arranged[index] = target
    arranged[swapIndex] = current
  }
  return arranged
}

/**
 * Facet counts show how many questions an option would contribute while the
 * other dimensions stay as currently selected. The candidate dimension itself
 * is replaced by that one option, which keeps counts independent of existing
 * selections inside the same dimension.
 */
export function getFilterCounts(bank: Bank, filters: PracticeFilters): FilterCounts {
  const count = (nextFilters: PracticeFilters): number =>
    getMatchingQuestions(bank, nextFilters).length

  return {
    total: count(filters),
    byType: Object.fromEntries(
      QUESTION_TYPES.map((type) => [
        type,
        count({ ...filters, types: [type] }),
      ]),
    ) as Record<QuestionType, number>,
    byChapter: Object.fromEntries(
      bank.chapters.map((chapter) => [
        chapter.id,
        count({ ...filters, chapterIds: [chapter.id] }),
      ]),
    ) as Record<string, number>,
    byKnowledgePoint: Object.fromEntries(
      bank.knowledgePoints.map((knowledgePoint) => [
        knowledgePoint.id,
        count({ ...filters, knowledgePointIds: [knowledgePoint.id] }),
      ]),
    ) as Record<string, number>,
  }
}

export function getKnowledgePointGroups(
  bank: Bank,
  selectedChapterIds: readonly string[],
): KnowledgePointGroup[] {
  const selected = new Set(selectedChapterIds)
  return [...bank.chapters]
    .filter((chapter) => selected.size === 0 || selected.has(chapter.id))
    .sort(compareChapter)
    .map((chapter) => ({
      chapterId: chapter.id,
      chapterName: chapter.name,
      knowledgePoints: bank.knowledgePoints
        .filter((knowledgePoint) => knowledgePoint.chapterId === chapter.id)
        .sort(
          (left, right) =>
            left.order - right.order || compareText(left.id, right.id),
        ),
    }))
    .filter((group) => group.knowledgePoints.length > 0)
}

/**
 * First version objective grading:
 * - single choice/true-false: exactly equal;
 * - multiple choice: sets must be exactly equal (no partial credit, no order
 *   effect).
 */
export function gradeObjective(
  question: ObjectiveQuestion,
  response: UserResponse,
): boolean {
  if (question.type === 'single_choice') {
    return response === question.answer
  }
  if (question.type === 'true_false') {
    return response === question.answer
  }
  if (!Array.isArray(response)) return false
  const selected = new Set(response)
  const correct = new Set(question.answer)
  return (
    selected.size === correct.size &&
    [...selected].every((answer) => correct.has(answer))
  )
}

export function createPracticeSession(input: {
  subjectId: string
  questionIds: string[]
  sessionId: string
  mode?: PracticeMode
  optionOrders?: Record<string, string[]>
  now?: string
}): PracticeSession {
  if (input.questionIds.length === 0) {
    throw new Error('Cannot start a practice session without questions.')
  }
  if (new Set(input.questionIds).size !== input.questionIds.length) {
    throw new Error('A practice session cannot contain duplicate questions.')
  }
  const mode = input.mode ?? 'sequential'
  if (!isPracticeMode(mode)) {
    throw new Error(`Unknown practice mode: ${String(mode)}`)
  }
  const now = input.now ?? new Date().toISOString()

  return {
    storageVersion: PRACTICE_SCHEMA_VERSION,
    subjectId: input.subjectId,
    sessionId: input.sessionId,
    mode,
    questionIds: [...input.questionIds],
    ...(input.optionOrders === undefined
      ? {}
      : {
          optionOrders: Object.fromEntries(
            Object.entries(input.optionOrders).map(([id, order]) => [id, [...order]]),
          ),
        }),
    currentIndex: 0,
    answers: {},
    createdAt: now,
    updatedAt: now,
  }
}

export function makeObjectiveAnswer(
  question: ObjectiveQuestion,
  response: UserResponse,
  submittedAt: string,
): ObjectiveAnswerRecord {
  return {
    kind: 'objective',
    response,
    outcome: gradeObjective(question, response) ? 'correct' : 'incorrect',
    submittedAt,
  }
}

export function makeShortAnswerSubmission(
  response: string,
  submittedAt: string,
): ShortAnswerRecord {
  const trimmed = response.trim()
  if (trimmed === '') {
    throw new Error('A short-answer submission cannot be empty.')
  }
  return {
    kind: 'short_answer',
    response: trimmed,
    selfAssessment: null,
    submittedAt,
  }
}

export function assessShortAnswer(
  record: ShortAnswerRecord,
  assessment: SelfAssessment,
  assessedAt: string,
): ShortAnswerRecord {
  return {
    ...record,
    selfAssessment: assessment,
    assessedAt,
  }
}

export function isAnswerComplete(answer: StoredAnswer | undefined): boolean {
  if (answer === undefined) return false
  return answer.kind === 'objective' || answer.selfAssessment !== null
}

export function isSessionComplete(session: PracticeSession): boolean {
  return (
    session.questionIds.length > 0 &&
    session.questionIds.every((id) => isAnswerComplete(session.answers[id]))
  )
}

export function learningOutcomeFromAnswer(
  answer: StoredAnswer,
): LearningOutcome | null {
  if (answer.kind === 'objective') return answer.outcome
  return answer.selfAssessment
}

export function summarizeSession(session: PracticeSession): PracticeSummary {
  let objectiveCorrect = 0
  let objectiveIncorrect = 0
  let selfKnown = 0
  let selfFuzzy = 0
  let selfUnknown = 0
  let pendingSelfAssessment = 0
  let unanswered = 0

  for (const questionId of session.questionIds) {
    const answer = session.answers[questionId]
    if (answer === undefined) {
      unanswered += 1
    } else if (answer.kind === 'objective') {
      if (answer.outcome === 'correct') objectiveCorrect += 1
      else objectiveIncorrect += 1
    } else if (answer.selfAssessment === 'known') {
      selfKnown += 1
    } else if (answer.selfAssessment === 'fuzzy') {
      selfFuzzy += 1
    } else if (answer.selfAssessment === 'unknown') {
      selfUnknown += 1
    } else {
      pendingSelfAssessment += 1
    }
  }

  const total = session.questionIds.length
  const submitted = total - unanswered
  const finalized =
    objectiveCorrect +
    objectiveIncorrect +
    selfKnown +
    selfFuzzy +
    selfUnknown

  return {
    total,
    submitted,
    finalized,
    unanswered,
    pendingSelfAssessment,
    objectiveCorrect,
    objectiveIncorrect,
    selfKnown,
    selfFuzzy,
    selfUnknown,
    needsReview: objectiveIncorrect + selfFuzzy + selfUnknown,
  }
}

export function wrongQuestionIds(session: PracticeSession): string[] {
  return session.questionIds.filter((questionId) => {
    const answer = session.answers[questionId]
    if (answer === undefined) return false
    if (answer.kind === 'objective') return answer.outcome === 'incorrect'
    return answer.selfAssessment === 'fuzzy' || answer.selfAssessment === 'unknown'
  })
}

/**
 * Produce a safe session for an updated bank. Removed question ids (and their
 * session answers) are dropped; answers for still-existing ids stay. A session
 * with no remaining questions returns null. Learning records are stored
 * separately by subject + question id and are never cleared here.
 */
export function reconcileSessionWithBank(
  session: PracticeSession,
  bank: Bank,
  now: string = new Date().toISOString(),
): PracticeSession | null {
  const existingQuestionIds = new Set(bank.questions.map((question) => question.id))
  const validIds = session.questionIds.filter((id) => existingQuestionIds.has(id))
  if (validIds.length === 0) return null

  const validIdSet = new Set(validIds)
  const answers = Object.fromEntries(
    Object.entries(session.answers).filter(([questionId]) => validIdSet.has(questionId)),
  ) as Record<string, StoredAnswer>

  const previousCurrentId = session.questionIds[session.currentIndex]
  let currentIndex = validIds.indexOf(previousCurrentId)
  if (currentIndex === -1) {
    const validBeforeOrAt = session.questionIds
      .slice(0, session.currentIndex + 1)
      .filter((id) => validIdSet.has(id)).length
    currentIndex = Math.min(validBeforeOrAt, validIds.length - 1)
  }

  const candidate: PracticeSession = {
    ...session,
    questionIds: validIds,
    currentIndex,
    answers,
    updatedAt: session.updatedAt,
  }
  const complete = isSessionComplete(candidate)
  if (!complete) {
    delete candidate.completedAt
  }

  const changed =
    validIds.length !== session.questionIds.length ||
    Object.keys(answers).length !== Object.keys(session.answers).length ||
    currentIndex !== session.currentIndex ||
    complete !== (session.completedAt !== undefined)

  if (!changed) return session
  candidate.updatedAt = now
  return candidate
}
