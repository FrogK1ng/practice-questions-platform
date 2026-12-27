import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Bank } from '../domain/bank'
import {
  assessShortAnswer,
  createPracticeSession,
  isObjectiveQuestion,
  makeObjectiveAnswer,
  makeShortAnswerSubmission,
  type PracticeSession,
} from '../domain/practice'
import { validateBank } from '../domain/validateBank'
import { cloneDemoBank } from '../test/demoFixture'
import { BANK_DB_NAME } from './bankRepository'
import {
  LEARNING_RECORD_STORE_NAME,
  PRACTICE_SESSION_STORE_NAME,
  openAppDatabase,
} from './database'
import {
  LEARNING_RECORD_SCHEMA_VERSION,
  deletePracticeSession,
  listLearningRecords,
  listPracticeSessions,
  resolveWrongBookEntry,
  savePracticeAnswer,
  savePracticeSession,
} from './practiceRepository'
import { listQuestionMarks } from './questionMarkRepository'

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(BANK_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database deletion was blocked.'))
  })
}

function newSession(bank: Bank, questionIds: string[]): PracticeSession {
  return createPracticeSession({
    subjectId: bank.subject.id,
    questionIds,
    sessionId: `session-${questionIds.join('-')}`,
    now: '2026-12-25T13:00:00.000Z',
  })
}

async function putRaw(storeName: string, value: unknown): Promise<void> {
  const database = await openAppDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(storeName, 'readwrite')
      transaction.objectStore(storeName).put(value)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

async function readRawAll(storeName: string): Promise<unknown[]> {
  const database = await openAppDatabase()
  try {
    return await new Promise<unknown[]>((resolve, reject) => {
      const request = database
        .transaction(storeName, 'readonly')
        .objectStore(storeName)
        .getAll()
      request.onsuccess = () => resolve(request.result as unknown[])
      request.onerror = () => reject(request.error)
    })
  } finally {
    database.close()
  }
}

describe('practice repository', () => {
  beforeEach(async () => {
    await deleteDatabase()
  })

  afterAll(async () => {
    await deleteDatabase()
  })

  it('saves, lists, updates and deletes a practice session', async () => {
    expect(await listPracticeSessions()).toEqual([])

    const session = newSession(demoBank(), ['demo-ch01-001', 'demo-ch01-002'])
    await savePracticeSession(session)
    expect(await listPracticeSessions()).toEqual([session])

    const moved = { ...session, currentIndex: 1, updatedAt: '2026-12-25T13:01:00.000Z' }
    await savePracticeSession(moved)
    expect(await listPracticeSessions()).toEqual([moved])

    await deletePracticeSession(session.subjectId)
    expect(await listPracticeSessions()).toEqual([])
  })

  it('saves an objective answer and its learning record together', async () => {
    const bank = demoBank()
    const session = newSession(bank, ['demo-ch01-001'])
    const question = bank.questions.find((item) => item.id === 'demo-ch01-001')
    if (!question || !isObjectiveQuestion(question)) throw new Error('Missing demo question.')

    session.answers[question.id] = makeObjectiveAnswer(
      question,
      'B',
      '2026-12-25T13:02:00.000Z',
    )
    session.updatedAt = '2026-12-25T13:02:00.000Z'

    const record = await savePracticeAnswer(session, question.id, 'incorrect')
    expect(record).toEqual({
      storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
      subjectId: bank.subject.id,
      questionId: question.id,
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'incorrect',
      lastAnsweredAt: '2026-12-25T13:02:00.000Z',
    })
    expect(await listPracticeSessions()).toEqual([session])
    expect(await listLearningRecords()).toEqual([record])
    expect(await listLearningRecords(bank.subject.id)).toEqual([record])
    expect(await listLearningRecords('other-subject')).toEqual([])
    expect(await listQuestionMarks()).toEqual([
      {
        storageVersion: 1,
        subjectId: bank.subject.id,
        questionId: question.id,
        done: true,
        source: 'auto',
        updatedAt: expect.any(String),
      },
    ])
  })

  it('does not remove a wrong-book entry after a later correct answer', async () => {
    const bank = demoBank()
    const question = bank.questions.find((item) => item.id === 'demo-ch01-001')
    if (!question || !isObjectiveQuestion(question)) throw new Error('Missing demo question.')

    const first = newSession(bank, [question.id])
    first.answers[question.id] = makeObjectiveAnswer(question, 'B', '2026-12-25T13:02:00.000Z')
    await savePracticeAnswer(first, question.id, 'incorrect')

    const second = {
      ...newSession(bank, [question.id]),
      sessionId: 'session-2',
      createdAt: '2026-12-25T13:03:00.000Z',
      updatedAt: '2026-12-25T13:03:00.000Z',
    }
    second.answers[question.id] = makeObjectiveAnswer(question, 'A', '2026-12-25T13:04:00.000Z')
    const record = await savePracticeAnswer(second, question.id, 'correct')
    expect(record).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'correct',
      lastAnsweredAt: '2026-12-25T13:04:00.000Z',
    })

    const correctOnly: PracticeSession = {
      ...newSession(bank, ['demo-ch01-002']),
      sessionId: 'session-3',
      answers: {},
    }
    const tfQuestion = bank.questions.find((item) => item.id === 'demo-ch01-002')
    if (!tfQuestion || !isObjectiveQuestion(tfQuestion)) throw new Error('Missing demo question.')
    correctOnly.answers[tfQuestion.id] = makeObjectiveAnswer(
      tfQuestion,
      false,
      '2026-12-25T13:05:00.000Z',
    )
    expect(await savePracticeAnswer(correctOnly, tfQuestion.id, 'correct')).toMatchObject({
      inWrongBook: false,
      wrongCount: 0,
      lastOutcome: 'correct',
    })
  })

  it('records short-answer self-assessment and keeps learning data after session deletion', async () => {
    const bank = demoBank()
    const question = bank.questions.find((item) => item.id === 'demo-ch02-002')
    if (!question) throw new Error('Missing demo question.')
    const session = newSession(bank, [question.id])
    const submitted = makeShortAnswerSubmission(
      '等价类划分把输入域划分为有效和无效等价类。',
      '2026-12-25T13:06:00.000Z',
    )
    session.answers[question.id] = submitted
    session.updatedAt = '2026-12-25T13:06:00.000Z'
    await savePracticeSession(session)
    expect(await listLearningRecords()).toEqual([])
    expect(await listQuestionMarks()).toEqual([])

    session.answers[question.id] = assessShortAnswer(
      submitted,
      'fuzzy',
      '2026-12-25T13:07:00.000Z',
    )
    session.updatedAt = '2026-12-25T13:07:00.000Z'
    const record = await savePracticeAnswer(session, question.id, 'fuzzy')
    expect(record).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'fuzzy',
      lastAnsweredAt: '2026-12-25T13:06:00.000Z',
    })
    expect(await listQuestionMarks()).toEqual([
      {
        storageVersion: 1,
        subjectId: bank.subject.id,
        questionId: question.id,
        done: true,
        source: 'auto',
        updatedAt: expect.any(String),
      },
    ])

    await deletePracticeSession(bank.subject.id)
    expect(await listPracticeSessions()).toEqual([])
    expect(await listLearningRecords()).toEqual([record])
  })

  it('lets a learner change a reference-answer self-assessment without double-counting the attempt', async () => {
    const bank = demoBank()
    const question = bank.questions.find(
      (item) => item.id === 'demo-ch02-002',
    )
    if (question === undefined) throw new Error('Missing demo question.')
    const session = newSession(bank, [question.id])
    const submitted = makeShortAnswerSubmission(
      '等价类划分把输入域划分为有效和无效等价类。',
      '2026-12-27T01:00:00.000Z',
    )
    session.answers[question.id] = submitted
    await savePracticeSession(session)

    session.answers[question.id] = assessShortAnswer(
      submitted,
      'fuzzy',
      '2026-12-27T01:01:00.000Z',
    )
    expect(await savePracticeAnswer(session, question.id, 'fuzzy')).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'fuzzy',
    })

    session.answers[question.id] = assessShortAnswer(
      submitted,
      'known',
      '2026-12-27T01:02:00.000Z',
    )
    const corrected = await savePracticeAnswer(session, question.id, 'known')
    expect(corrected).toMatchObject({
      inWrongBook: false,
      wrongCount: 0,
      lastOutcome: 'known',
    })
    expect(corrected.resolution).toBeUndefined()
    expect(corrected.resolvedAt).toBeUndefined()
    expect((await listPracticeSessions())[0]?.answers[question.id]).toMatchObject({
      selfAssessment: 'known',
      assessedAt: '2026-12-27T01:02:00.000Z',
      submittedAt: '2026-12-27T01:00:00.000Z',
    })

    session.answers[question.id] = assessShortAnswer(
      submitted,
      'unknown',
      '2026-12-27T01:03:00.000Z',
    )
    expect(await savePracticeAnswer(session, question.id, 'unknown')).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'unknown',
    })
    session.answers[question.id] = assessShortAnswer(
      submitted,
      'fuzzy',
      '2026-12-27T01:04:00.000Z',
    )
    expect(await savePracticeAnswer(session, question.id, 'fuzzy')).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'fuzzy',
    })
    expect((await listPracticeSessions())[0]?.answers[question.id]).toMatchObject({
      selfAssessment: 'fuzzy',
      assessedAt: '2026-12-27T01:04:00.000Z',
    })
  })

  it('refuses to update a learning record from an unanswered question', async () => {
    const session = newSession(demoBank(), ['demo-ch01-001'])
    await expect(
      savePracticeAnswer(session, 'demo-ch01-001', 'correct'),
    ).rejects.toThrow('Only completed answers')
  })

  it('migrates stored version-1 sessions and learning records on read', async () => {
    const bank = demoBank()
    const session = newSession(bank, ['demo-ch01-001'])
    const legacyParts = { ...session }
    delete (legacyParts as { mode?: string }).mode
    const legacySession = { ...legacyParts, storageVersion: 1 }
    const legacyRecord = {
      storageVersion: 1,
      subjectId: bank.subject.id,
      questionId: 'demo-ch01-001',
      inWrongBook: true,
      wrongCount: 2,
      lastOutcome: 'incorrect',
      lastAnsweredAt: '2026-12-25T13:02:00.000Z',
    }
    await putRaw(PRACTICE_SESSION_STORE_NAME, legacySession)
    await putRaw(LEARNING_RECORD_STORE_NAME, legacyRecord)

    expect(await listPracticeSessions()).toEqual([
      {
        ...legacyParts,
        storageVersion: 2,
        mode: 'sequential',
      },
    ])
    expect(await listLearningRecords()).toEqual([
      {
        ...legacyRecord,
        storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
      },
    ])
    expect(await readRawAll(PRACTICE_SESSION_STORE_NAME)).toEqual([
      {
        ...legacyParts,
        storageVersion: 2,
        mode: 'sequential',
      },
    ])
    expect(await readRawAll(LEARNING_RECORD_STORE_NAME)).toEqual([
      {
        ...legacyRecord,
        storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
      },
    ])
  })

  it('preserves a legacy wrong-book flag when saving an answer before list migration', async () => {
    const bank = demoBank()
    const question = bank.questions.find((item) => item.id === 'demo-ch01-001')
    if (!question || !isObjectiveQuestion(question)) {
      throw new Error('Missing demo question.')
    }
    await putRaw(LEARNING_RECORD_STORE_NAME, {
      storageVersion: 1,
      subjectId: bank.subject.id,
      questionId: question.id,
      inWrongBook: true,
      wrongCount: 3,
      lastOutcome: 'incorrect',
      lastAnsweredAt: '2026-12-25T13:02:00.000Z',
    })
    const session = newSession(bank, [question.id])
    session.answers[question.id] = makeObjectiveAnswer(
      question,
      'A',
      '2026-12-25T13:03:00.000Z',
    )
    const record = await savePracticeAnswer(session, question.id, 'correct')
    expect(record).toMatchObject({
      storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
      inWrongBook: true,
      wrongCount: 3,
      lastOutcome: 'correct',
    })
  })

  it('marks mastered or removed wrong-book entries explicitly and re-adds on a new mistake', async () => {
    const bank = demoBank()
    const question = bank.questions.find((item) => item.id === 'demo-ch01-001')
    if (!question || !isObjectiveQuestion(question)) {
      throw new Error('Missing demo question.')
    }

    const first = newSession(bank, [question.id])
    first.answers[question.id] = makeObjectiveAnswer(
      question,
      'B',
      '2026-12-25T13:02:00.000Z',
    )
    await savePracticeAnswer(first, question.id, 'incorrect')

    const mastered = await resolveWrongBookEntry(
      bank.subject.id,
      question.id,
      'mastered',
      '2026-12-25T14:00:00.000Z',
    )
    expect(mastered).toEqual({
      storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
      subjectId: bank.subject.id,
      questionId: question.id,
      inWrongBook: false,
      wrongCount: 1,
      lastOutcome: 'incorrect',
      lastAnsweredAt: '2026-12-25T13:02:00.000Z',
      resolution: 'mastered',
      resolvedAt: '2026-12-25T14:00:00.000Z',
    })
    expect((await listLearningRecords()).filter((record) => record.inWrongBook)).toEqual([])

    const second = {
      ...newSession(bank, [question.id]),
      sessionId: 'session-2',
      createdAt: '2026-12-25T14:01:00.000Z',
      updatedAt: '2026-12-25T14:01:00.000Z',
    }
    second.answers[question.id] = makeObjectiveAnswer(
      question,
      'A',
      '2026-12-25T14:01:00.000Z',
    )
    const afterCorrect = await savePracticeAnswer(second, question.id, 'correct')
    expect(afterCorrect).toMatchObject({
      inWrongBook: false,
      wrongCount: 1,
      lastOutcome: 'correct',
      resolution: 'mastered',
      resolvedAt: '2026-12-25T14:00:00.000Z',
    })

    const third = {
      ...newSession(bank, [question.id]),
      sessionId: 'session-3',
      createdAt: '2026-12-25T14:02:00.000Z',
      updatedAt: '2026-12-25T14:02:00.000Z',
    }
    third.answers[question.id] = makeObjectiveAnswer(
      question,
      'B',
      '2026-12-25T14:02:00.000Z',
    )
    const afterWrong = await savePracticeAnswer(third, question.id, 'incorrect')
    expect(afterWrong).toMatchObject({
      inWrongBook: true,
      wrongCount: 2,
      lastOutcome: 'incorrect',
    })
    expect(afterWrong.resolution).toBeUndefined()
    expect(afterWrong.resolvedAt).toBeUndefined()

    const removed = await resolveWrongBookEntry(
      bank.subject.id,
      question.id,
      'removed',
      '2026-12-25T14:03:00.000Z',
    )
    expect(removed).toMatchObject({
      inWrongBook: false,
      wrongCount: 2,
      resolution: 'removed',
      resolvedAt: '2026-12-25T14:03:00.000Z',
    })
    await expect(
      resolveWrongBookEntry(bank.subject.id, question.id, 'mastered'),
    ).rejects.toThrow('已经不在错题本')
    await expect(
      resolveWrongBookEntry(bank.subject.id, 'missing-question', 'mastered'),
    ).rejects.toThrow('未找到')
  })
})
