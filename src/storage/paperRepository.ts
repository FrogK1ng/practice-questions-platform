import type { PaperBlueprint } from '../domain/blueprint'
import {
  PAPER_EXAM_SCHEMA_VERSION,
  type PaperExam,
  type PaperOutcomeInput,
} from '../domain/paper'
import {
  LEARNING_RECORD_STORE_NAME,
  PAPER_BLUEPRINT_STORE_NAME,
  PAPER_EXAM_STORE_NAME,
  QUESTION_MARK_STORE_NAME,
  openAppDatabase,
  requestToPromise,
  transactionDone,
} from './database'
import {
  applyLearningOutcome,
  applySelfAssessmentChange,
} from './practiceRepository'
import { markQuestionDoneInTransaction } from './questionMarkRepository'

export const PAPER_RECORD_SCHEMA_VERSION = 1 as const

export type PaperBlueprintOrigin = 'quick' | 'import'

export interface StoredPaperBlueprint {
  storageVersion: typeof PAPER_RECORD_SCHEMA_VERSION
  localId: string
  blueprint: PaperBlueprint
  origin: PaperBlueprintOrigin
  savedAt: string
}

function newLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `blueprint-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function assertPaperExam(exam: PaperExam): void {
  if (exam.storageVersion !== PAPER_EXAM_SCHEMA_VERSION) {
    throw new Error(
      `试卷记录版本为 ${String(exam.storageVersion)}，当前应用只支持版本 ${PAPER_EXAM_SCHEMA_VERSION}。`,
    )
  }
}

function assertStoredBlueprint(record: StoredPaperBlueprint): void {
  if (record.storageVersion !== PAPER_RECORD_SCHEMA_VERSION) {
    throw new Error(
      `蓝图记录版本为 ${String(record.storageVersion)}，当前应用只支持版本 ${PAPER_RECORD_SCHEMA_VERSION}。`,
    )
  }
}

export async function listPaperBlueprints(): Promise<StoredPaperBlueprint[]> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      PAPER_BLUEPRINT_STORE_NAME,
      'readonly',
    )
    const done = transactionDone(transaction)
    const request = transaction
      .objectStore(PAPER_BLUEPRINT_STORE_NAME)
      .getAll() as IDBRequest<StoredPaperBlueprint[]>
    const [records] = await Promise.all([requestToPromise(request), done])
    for (const record of records) assertStoredBlueprint(record)
    return records.sort(
      (left, right) =>
        right.savedAt.localeCompare(left.savedAt) ||
        left.localId.localeCompare(right.localId),
    )
  } finally {
    database.close()
  }
}

export async function savePaperBlueprint(
  blueprint: PaperBlueprint,
  origin: PaperBlueprintOrigin,
  options: { localId?: string; savedAt?: string } = {},
): Promise<StoredPaperBlueprint> {
  const record: StoredPaperBlueprint = {
    storageVersion: PAPER_RECORD_SCHEMA_VERSION,
    localId: options.localId ?? newLocalId(),
    blueprint,
    origin,
    savedAt: options.savedAt ?? new Date().toISOString(),
  }
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      PAPER_BLUEPRINT_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    transaction.objectStore(PAPER_BLUEPRINT_STORE_NAME).put(record)
    await done
    return record
  } finally {
    database.close()
  }
}

export async function deletePaperBlueprint(localId: string): Promise<void> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      PAPER_BLUEPRINT_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    transaction.objectStore(PAPER_BLUEPRINT_STORE_NAME).delete(localId)
    await done
  } finally {
    database.close()
  }
}

export async function listPaperExams(): Promise<PaperExam[]> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(PAPER_EXAM_STORE_NAME, 'readonly')
    const done = transactionDone(transaction)
    const request = transaction
      .objectStore(PAPER_EXAM_STORE_NAME)
      .getAll() as IDBRequest<PaperExam[]>
    const [records] = await Promise.all([requestToPromise(request), done])
    for (const record of records) assertPaperExam(record)
    return records.sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt),
    )
  } finally {
    database.close()
  }
}

/**
 * Save an active exam's position and draft answers. Submission and
 * self-assessment have their own atomic helpers below.
 */
export async function savePaperExam(exam: PaperExam): Promise<void> {
  assertPaperExam(exam)
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(PAPER_EXAM_STORE_NAME, 'readwrite')
    const done = transactionDone(transaction)
    transaction.objectStore(PAPER_EXAM_STORE_NAME).put(exam)
    await done
  } finally {
    database.close()
  }
}

export async function deletePaperExam(subjectId: string): Promise<void> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(PAPER_EXAM_STORE_NAME, 'readwrite')
    const done = transactionDone(transaction)
    transaction.objectStore(PAPER_EXAM_STORE_NAME).delete(subjectId)
    await done
  } finally {
    database.close()
  }
}

async function readExactStoredExam(
  store: IDBObjectStore,
  exam: PaperExam,
): Promise<PaperExam> {
  const raw = await requestToPromise(
    store.get(exam.subjectId) as IDBRequest<unknown>,
  )
  if (raw === undefined) {
    throw new Error('当前试卷不存在或已被替换，请返回组卷中心。')
  }
  const stored = raw as PaperExam
  assertPaperExam(stored)
  if (stored.examId !== exam.examId) {
    throw new Error('当前试卷已变化，请返回组卷中心重新载入。')
  }
  return stored
}

/**
 * Atomically lock the paper and apply all objective outcomes to the learning
 * records. Only a still-active matching exam can be submitted.
 */
export async function saveSubmittedPaperExam(
  exam: PaperExam,
  outcomes: PaperOutcomeInput[],
): Promise<void> {
  assertPaperExam(exam)
  if (exam.submittedAt === undefined) {
    throw new Error('Only a submitted exam can be finalized.')
  }
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      [
        PAPER_EXAM_STORE_NAME,
        LEARNING_RECORD_STORE_NAME,
        QUESTION_MARK_STORE_NAME,
      ],
      'readwrite',
    )
    const done = transactionDone(transaction)
    void done.catch(() => undefined)
    const examStore = transaction.objectStore(PAPER_EXAM_STORE_NAME)
    const learningStore = transaction.objectStore(LEARNING_RECORD_STORE_NAME)
    const markStore = transaction.objectStore(QUESTION_MARK_STORE_NAME)
    const stored = await readExactStoredExam(examStore, exam)
    if (stored.submittedAt !== undefined) {
      throw new Error('这份试卷已经交卷。')
    }
    const questionIds = new Set(
      stored.sections.flatMap((section) => section.questionIds),
    )
    for (const outcome of outcomes) {
      if (!questionIds.has(outcome.questionId)) {
        throw new Error('学习结果引用了不属于这份试卷的题目。')
      }
      const previous = await requestToPromise(
        learningStore.get([exam.subjectId, outcome.questionId]) as IDBRequest<unknown>,
      )
      const record = applyLearningOutcome(previous, {
        subjectId: exam.subjectId,
        questionId: outcome.questionId,
        outcome: outcome.outcome,
        answeredAt: outcome.answeredAt,
      })
      learningStore.put(record)
      await markQuestionDoneInTransaction(
        markStore,
        exam.subjectId,
        outcome.questionId,
        new Date().toISOString(),
      )
    }
    examStore.put(exam)
    await done
  } finally {
    database.close()
  }
}

/**
 * Atomically save one post-submit reference-answer self-assessment together
 * with its learning record. The stored exam must already be submitted. A
 * subsequent call replaces the prior assessment as a correction of the same
 * attempt (see applySelfAssessmentChange).
 */
export async function savePaperExamSelfAssessment(
  exam: PaperExam,
  outcome: PaperOutcomeInput,
): Promise<void> {
  assertPaperExam(exam)
  if (exam.submittedAt === undefined) {
    throw new Error('交卷后才能保存参考答案自评。')
  }
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      [
        PAPER_EXAM_STORE_NAME,
        LEARNING_RECORD_STORE_NAME,
        QUESTION_MARK_STORE_NAME,
      ],
      'readwrite',
    )
    const done = transactionDone(transaction)
    void done.catch(() => undefined)
    const examStore = transaction.objectStore(PAPER_EXAM_STORE_NAME)
    const learningStore = transaction.objectStore(LEARNING_RECORD_STORE_NAME)
    const markStore = transaction.objectStore(QUESTION_MARK_STORE_NAME)
    const stored = await readExactStoredExam(examStore, exam)
    if (stored.submittedAt === undefined) {
      throw new Error('交卷后才能保存参考答案自评。')
    }
    if (exam.answers[outcome.questionId]?.selfAssessment !== outcome.outcome) {
      throw new Error('试卷中的参考答案自评与要保存的结果不一致。')
    }
    const previousAssessment = stored.answers[outcome.questionId]?.selfAssessment
    const previous = await requestToPromise(
      learningStore.get([exam.subjectId, outcome.questionId]) as IDBRequest<unknown>,
    )
    const input = {
      subjectId: exam.subjectId,
      questionId: outcome.questionId,
      outcome: outcome.outcome,
      answeredAt: outcome.answeredAt,
    }
    const record =
      previousAssessment !== undefined
        ? applySelfAssessmentChange(
            previous,
            { ...input, outcome: outcome.outcome },
            previousAssessment,
          )
        : applyLearningOutcome(previous, input)
    learningStore.put(record)
    await markQuestionDoneInTransaction(
      markStore,
      exam.subjectId,
      outcome.questionId,
      new Date().toISOString(),
    )
    examStore.put(exam)
    await done
  } finally {
    database.close()
  }
}
