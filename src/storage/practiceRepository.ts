import {
  PRACTICE_SCHEMA_VERSION,
  isAnswerComplete,
  isPracticeMode,
  learningOutcomeFromAnswer,
  type LearningOutcome,
  type PracticeSession,
  type SelfAssessment,
} from '../domain/practice'
import {
  LEARNING_RECORD_STORE_NAME,
  PRACTICE_SESSION_STORE_NAME,
  QUESTION_MARK_STORE_NAME,
  openAppDatabase,
  requestToPromise,
  transactionDone,
} from './database'
import { markQuestionDoneInTransaction } from './questionMarkRepository'

export const LEARNING_RECORD_SCHEMA_VERSION = 2 as const

export type WrongBookResolution = 'mastered' | 'removed'

export interface LearningRecord {
  storageVersion: typeof LEARNING_RECORD_SCHEMA_VERSION
  subjectId: string
  questionId: string
  inWrongBook: boolean
  wrongCount: number
  lastOutcome: LearningOutcome
  lastAnsweredAt: string
  /** Set only after an explicit “已掌握” or “移出错题本” action. */
  resolution?: WrongBookResolution
  resolvedAt?: string
}

type LegacyPracticeSession = Omit<PracticeSession, 'storageVersion' | 'mode'> & {
  storageVersion: 1
}

interface LegacyLearningRecord {
  storageVersion: 1
  subjectId: string
  questionId: string
  inWrongBook: boolean
  wrongCount: number
  lastOutcome: LearningOutcome
  lastAnsweredAt: string
}

function upgradePracticeSession(raw: unknown): PracticeSession {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('练习记录格式无效，无法读取。')
  }
  const version = (raw as { storageVersion?: unknown }).storageVersion
  if (version === PRACTICE_SCHEMA_VERSION) {
    const session = raw as PracticeSession
    if (!isPracticeMode(session.mode)) {
      throw new Error(`练习记录包含未知模式：${String(session.mode)}`)
    }
    return session
  }
  if (version === 1) {
    const legacy = raw as LegacyPracticeSession
    return {
      ...legacy,
      storageVersion: PRACTICE_SCHEMA_VERSION,
      mode: 'sequential',
    }
  }
  throw new Error(
    `练习记录版本为 ${String(version)}，当前应用只支持版本 1 或 ${PRACTICE_SCHEMA_VERSION}。`,
  )
}

function upgradeLearningRecord(raw: unknown): LearningRecord {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('学习记录格式无效，无法读取。')
  }
  const version = (raw as { storageVersion?: unknown }).storageVersion
  if (version === LEARNING_RECORD_SCHEMA_VERSION) {
    const record = raw as LearningRecord
    if (
      record.resolution !== undefined &&
      record.resolution !== 'mastered' &&
      record.resolution !== 'removed'
    ) {
      throw new Error(`学习记录包含未知处理结果：${String(record.resolution)}`)
    }
    return record
  }
  if (version === 1) {
    const legacy = raw as LegacyLearningRecord
    return {
      ...legacy,
      storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
    }
  }
  throw new Error(
    `学习记录版本为 ${String(version)}，当前应用只支持版本 1 或 ${LEARNING_RECORD_SCHEMA_VERSION}。`,
  )
}

function assertCurrentPracticeSession(session: PracticeSession): void {
  if (session.storageVersion !== PRACTICE_SCHEMA_VERSION) {
    throw new Error(
      `练习记录版本为 ${String(session.storageVersion)}，当前应用只支持版本 ${PRACTICE_SCHEMA_VERSION}。`,
    )
  }
  if (!isPracticeMode(session.mode)) {
    throw new Error(`练习记录包含未知模式：${String(session.mode)}`)
  }
}

function needsReview(outcome: LearningOutcome): boolean {
  return outcome === 'incorrect' || outcome === 'fuzzy' || outcome === 'unknown'
}

function buildNextLearningRecord(
  previous: LearningRecord | undefined,
  input: {
    subjectId: string
    questionId: string
    outcome: LearningOutcome
    answeredAt: string
  },
): LearningRecord {
  const review = needsReview(input.outcome)
  const record: LearningRecord = {
    storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
    subjectId: input.subjectId,
    questionId: input.questionId,
    // A later correct answer never silently removes a wrong-book entry; only
    // an explicit “已掌握” / “移出” action changes that state.
    inWrongBook: previous?.inWrongBook === true || review,
    wrongCount: (previous?.wrongCount ?? 0) + (review ? 1 : 0),
    lastOutcome: input.outcome,
    lastAnsweredAt: input.answeredAt,
  }

  if (review) {
    // A question that is wrong again becomes active again, regardless of an
    // earlier explicit resolution.
    return record
  }
  if (previous?.resolution !== undefined) {
    record.resolution = previous.resolution
    if (previous.resolvedAt !== undefined) {
      record.resolvedAt = previous.resolvedAt
    }
  }
  return record
}

/**
 * Pure, migration-aware learning-record update used by transaction helpers in
 * this module and by paper exam submission. `previous` is the raw IndexedDB
 * value (possibly a legacy version-1 record) or undefined.
 */
export function applyLearningOutcome(
  previous: unknown,
  input: {
    subjectId: string
    questionId: string
    outcome: LearningOutcome
    answeredAt: string
  },
): LearningRecord {
  const normalized =
    previous === undefined ? undefined : upgradeLearningRecord(previous)
  return buildNextLearningRecord(normalized, input)
}

/**
 * Apply a changed self-assessment for an already-assessed answer. This is a
 * correction of the same attempt, not a new attempt:
 * - review → known reverses the one wrong-book increment caused by this
 *   attempt (an older wrong-book entry stays active);
 * - known → review adds one wrong-book increment and reactivates the entry;
 * - fuzzy ↔ unknown stays a review outcome without counting the attempt twice.
 * If the stored record no longer reflects the prior assessment (for example a
 * newer attempt has since overwritten it), fall back to a normal outcome.
 */
export function applySelfAssessmentChange(
  previous: unknown,
  input: {
    subjectId: string
    questionId: string
    outcome: SelfAssessment
    answeredAt: string
  },
  previousAssessment: SelfAssessment,
): LearningRecord {
  const normalized =
    previous === undefined ? undefined : upgradeLearningRecord(previous)
  if (normalized === undefined || normalized.lastOutcome !== previousAssessment) {
    return buildNextLearningRecord(normalized, input)
  }
  if (previousAssessment === input.outcome) return normalized

  const wasReview = needsReview(previousAssessment)
  const isReview = needsReview(input.outcome)
  if (wasReview && !isReview) {
    const wrongCount = Math.max(normalized.wrongCount - 1, 0)
    const record: LearningRecord = {
      ...normalized,
      wrongCount,
      inWrongBook: normalized.inWrongBook && wrongCount > 0,
      lastOutcome: input.outcome,
    }
    if (!record.inWrongBook) {
      delete record.resolution
      delete record.resolvedAt
    }
    return record
  }
  if (!wasReview && isReview) {
    const record: LearningRecord = {
      ...normalized,
      wrongCount: normalized.wrongCount + 1,
      inWrongBook: true,
      lastOutcome: input.outcome,
      lastAnsweredAt: input.answeredAt,
    }
    delete record.resolution
    delete record.resolvedAt
    return record
  }
  // fuzzy ↔ unknown: still the same wrong-book attempt.
  return { ...normalized, lastOutcome: input.outcome }
}

export async function listPracticeSessions(): Promise<PracticeSession[]> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      PRACTICE_SESSION_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    void done.catch(() => undefined)
    const store = transaction.objectStore(PRACTICE_SESSION_STORE_NAME)
    const request = store.getAll() as IDBRequest<unknown[]>
    const rawSessions = await requestToPromise(request)
    const sessions = rawSessions.map(upgradePracticeSession)

    for (const [index, raw] of rawSessions.entries()) {
      if (sessions[index] !== raw) {
        store.put(sessions[index])
      }
    }
    await done
    return sessions
  } finally {
    database.close()
  }
}

/**
 * Save navigation/position changes. Answer submissions should use
 * savePracticeAnswer so the session and learning record commit atomically.
 */
export async function savePracticeSession(
  session: PracticeSession,
): Promise<void> {
  assertCurrentPracticeSession(session)
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      PRACTICE_SESSION_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    transaction.objectStore(PRACTICE_SESSION_STORE_NAME).put(session)
    await done
  } finally {
    database.close()
  }
}

/**
 * Persist a changed session and its learning record in one IndexedDB
 * transaction. Either both are written or neither is.
 */
export async function savePracticeAnswer(
  session: PracticeSession,
  questionId: string,
  outcome: LearningOutcome,
): Promise<LearningRecord> {
  assertCurrentPracticeSession(session)
  const answer = session.answers[questionId]
  if (answer === undefined || !isAnswerComplete(answer)) {
    throw new Error('Only completed answers can update a learning record.')
  }
  if (learningOutcomeFromAnswer(answer) !== outcome) {
    throw new Error('The learning outcome does not match the session answer.')
  }

  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      [
        PRACTICE_SESSION_STORE_NAME,
        LEARNING_RECORD_STORE_NAME,
        QUESTION_MARK_STORE_NAME,
      ],
      'readwrite',
    )
    const done = transactionDone(transaction)
    const sessionStore = transaction.objectStore(PRACTICE_SESSION_STORE_NAME)
    const learningStore = transaction.objectStore(LEARNING_RECORD_STORE_NAME)
    const markStore = transaction.objectStore(QUESTION_MARK_STORE_NAME)

    const existingRequest = learningStore.get([
      session.subjectId,
      questionId,
    ]) as IDBRequest<unknown>
    const storedSessionRequest = sessionStore.get(session.subjectId) as IDBRequest<unknown>
    // The transaction cannot complete before the put calls below. Mark any
    // early rejection as handled, then await the same promise after writing.
    void done.catch(() => undefined)
    const rawPrevious = await requestToPromise(existingRequest)
    const rawStoredSession = await requestToPromise(storedSessionRequest)
    const previous =
      rawPrevious === undefined ? undefined : upgradeLearningRecord(rawPrevious)
    const storedSession =
      typeof rawStoredSession === 'object' && rawStoredSession !== null
        ? (rawStoredSession as PracticeSession)
        : undefined
    const storedAnswer =
      storedSession?.sessionId === session.sessionId
        ? storedSession.answers[questionId]
        : undefined
    const previousAssessment =
      storedAnswer?.kind === 'short_answer'
        ? storedAnswer.selfAssessment
        : undefined
    const input = {
      subjectId: session.subjectId,
      questionId,
      outcome,
      answeredAt: answer.submittedAt,
    }
    const record =
      answer.kind === 'short_answer' &&
      previousAssessment !== undefined &&
      previousAssessment !== null &&
      outcome !== 'correct' &&
      outcome !== 'incorrect'
        ? applySelfAssessmentChange(previous, { ...input, outcome }, previousAssessment)
        : buildNextLearningRecord(previous, input)

    sessionStore.put(session)
    learningStore.put(record)
    await markQuestionDoneInTransaction(
      markStore,
      session.subjectId,
      questionId,
      new Date().toISOString(),
    )
    await done
    return record
  } finally {
    database.close()
  }
}

/**
 * Explicitly mark an active wrong-book entry as mastered or remove it. The
 * underlying session answers and wrongCount history are kept.
 */
export async function resolveWrongBookEntry(
  subjectId: string,
  questionId: string,
  resolution: WrongBookResolution,
  resolvedAt: string = new Date().toISOString(),
): Promise<LearningRecord> {
  if (resolution !== 'mastered' && resolution !== 'removed') {
    throw new Error(`未知的错题处理方式：${String(resolution)}`)
  }
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      LEARNING_RECORD_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    void done.catch(() => undefined)
    const store = transaction.objectStore(LEARNING_RECORD_STORE_NAME)
    const request = store.get([subjectId, questionId]) as IDBRequest<unknown>
    const raw = await requestToPromise(request)
    if (raw === undefined) {
      throw new Error('未找到这道题的错题记录，请刷新错题本后重试。')
    }
    const previous = upgradeLearningRecord(raw)
    if (!previous.inWrongBook) {
      throw new Error('这道题已经不在错题本中，请刷新列表。')
    }

    const record: LearningRecord = {
      ...previous,
      inWrongBook: false,
      resolution,
      resolvedAt,
    }
    store.put(record)
    await done
    return record
  } finally {
    database.close()
  }
}

export async function deletePracticeSession(subjectId: string): Promise<void> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      PRACTICE_SESSION_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    transaction.objectStore(PRACTICE_SESSION_STORE_NAME).delete(subjectId)
    await done
  } finally {
    database.close()
  }
}

export async function listLearningRecords(
  subjectId?: string,
): Promise<LearningRecord[]> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      LEARNING_RECORD_STORE_NAME,
      'readwrite',
    )
    const done = transactionDone(transaction)
    void done.catch(() => undefined)
    const store = transaction.objectStore(LEARNING_RECORD_STORE_NAME)
    const request =
      subjectId === undefined
        ? store.getAll()
        : store.index('subjectId').getAll(subjectId)
    const rawRecords = await requestToPromise(request as IDBRequest<unknown[]>)
    const records = rawRecords.map(upgradeLearningRecord)

    for (const [index, raw] of rawRecords.entries()) {
      if (records[index] !== raw) {
        store.put(records[index])
      }
    }
    await done
    return records
  } finally {
    database.close()
  }
}
