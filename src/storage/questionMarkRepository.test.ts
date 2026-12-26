import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import {
  APP_DB_NAME,
  APP_DB_VERSION,
  openAppDatabase,
} from './database'
import {
  listQuestionMarks,
  setQuestionMark,
} from './questionMarkRepository'

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(APP_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database deletion was blocked.'))
  })
}

async function createLegacyV3WithLearningRecords(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(APP_DB_NAME, 3)
    request.onupgradeneeded = () => {
      const database = request.result
      database.createObjectStore('banks', { keyPath: 'subjectId' })
      database.createObjectStore('practiceSessions', { keyPath: 'subjectId' })
      const learning = database.createObjectStore('learningRecords', {
        keyPath: ['subjectId', 'questionId'],
      })
      learning.createIndex('subjectId', 'subjectId', { unique: false })
      database.createObjectStore('paperBlueprints', { keyPath: 'localId' })
      database.createObjectStore('paperExams', { keyPath: 'subjectId' })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('learningRecords', 'readwrite')
      const store = transaction.objectStore('learningRecords')
      store.put({
        storageVersion: 2,
        subjectId: 'demo-software-testing',
        questionId: 'demo-ch01-001',
        inWrongBook: true,
        wrongCount: 1,
        lastOutcome: 'incorrect',
        lastAnsweredAt: '2026-12-25T15:01:00.000Z',
      })
      store.put({
        storageVersion: 2,
        subjectId: 'another-subject',
        questionId: 'other-q1',
        inWrongBook: false,
        wrongCount: 0,
        lastOutcome: 'correct',
        lastAnsweredAt: '2026-12-25T15:02:00.000Z',
      })
      transaction.oncomplete = () => {
        database.close()
        resolve()
      }
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    }
  })
}

describe('question mark repository', () => {
  beforeEach(async () => {
    await deleteDatabase()
  })

  afterAll(async () => {
    await deleteDatabase()
  })

  it('saves manual marks, unmarks and reads sorted records', async () => {
    expect(await listQuestionMarks()).toEqual([])

    await setQuestionMark(
      'demo-software-testing',
      'demo-ch02-001',
      true,
      '2026-12-26T01:00:00.000Z',
    )
    await setQuestionMark(
      'demo-software-testing',
      'demo-ch01-001',
      false,
      '2026-12-26T01:01:00.000Z',
    )
    const marks = await listQuestionMarks()
    expect(marks).toEqual([
      {
        storageVersion: 1,
        subjectId: 'demo-software-testing',
        questionId: 'demo-ch01-001',
        done: false,
        source: 'manual',
        updatedAt: '2026-12-26T01:01:00.000Z',
      },
      {
        storageVersion: 1,
        subjectId: 'demo-software-testing',
        questionId: 'demo-ch02-001',
        done: true,
        source: 'manual',
        updatedAt: '2026-12-26T01:00:00.000Z',
      },
    ])

    await setQuestionMark(
      'demo-software-testing',
      'demo-ch02-001',
      false,
      '2026-12-26T01:02:00.000Z',
    )
    expect((await listQuestionMarks())[1]).toMatchObject({
      questionId: 'demo-ch02-001',
      done: false,
      source: 'manual',
    })
  })

  it('upgrades v3 to v4 and backfills automatic done marks from learning history', async () => {
    await createLegacyV3WithLearningRecords()

    const marks = await listQuestionMarks()
    expect(marks).toEqual([
      {
        storageVersion: 1,
        subjectId: 'another-subject',
        questionId: 'other-q1',
        done: true,
        source: 'auto',
        updatedAt: '2026-12-25T15:02:00.000Z',
      },
      {
        storageVersion: 1,
        subjectId: 'demo-software-testing',
        questionId: 'demo-ch01-001',
        done: true,
        source: 'auto',
        updatedAt: '2026-12-25T15:01:00.000Z',
      },
    ])
    const database = await openAppDatabase()
    try {
      expect(database.version).toBe(APP_DB_VERSION)
      expect(database.version).toBe(5)
    } finally {
      database.close()
    }
  })
})
