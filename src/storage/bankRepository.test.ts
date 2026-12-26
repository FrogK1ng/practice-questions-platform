import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import type { Bank } from '../domain/bank'
import { validateBank } from '../domain/validateBank'
import { cloneDemoBank } from '../test/demoFixture'
import {
  BANK_DB_NAME,
  listStoredBanks,
  saveBank,
  STORAGE_SCHEMA_VERSION,
  type StoredBank,
} from './bankRepository'
import {
  APP_DB_VERSION,
  LEARNING_RECORD_STORE_NAME,
  PAPER_BLUEPRINT_STORE_NAME,
  PAPER_EXAM_STORE_NAME,
  PRACTICE_SESSION_STORE_NAME,
  QUESTION_MARK_STORE_NAME,
  openAppDatabase,
} from './database'
import {
  listLearningRecords,
  listPracticeSessions,
} from './practiceRepository'
import { listQuestionMarks } from './questionMarkRepository'

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) {
    throw new Error('The demo fixture must validate.')
  }
  return result.value
}

function deleteBankDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(BANK_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database deletion was blocked.'))
  })
}

function createLegacyV1Database(record: StoredBank): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(BANK_DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('banks', { keyPath: 'subjectId' })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('banks', 'readwrite')
      transaction.objectStore('banks').put(record)
      transaction.oncomplete = () => {
        database.close()
        resolve()
      }
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    }
  })
}

describe('bank repository', () => {
  beforeEach(async () => {
    await deleteBankDatabase()
  })

  afterAll(async () => {
    await deleteBankDatabase()
  })

  it('starts empty, saves a validated bank and reads it back', async () => {
    expect(await listStoredBanks()).toEqual([])

    const bank = demoBank()
    const record = await saveBank(bank, 'demo-bank.json', '2026-12-25T12:00:00.000Z')
    expect(record).toMatchObject({
      storageVersion: STORAGE_SCHEMA_VERSION,
      subjectId: 'demo-software-testing',
      sourceFileName: 'demo-bank.json',
      importedAt: '2026-12-25T12:00:00.000Z',
    })

    const stored = await listStoredBanks()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.bank).toEqual(bank)
  })

  it('replaces only the subject with the same id and keeps other subjects', async () => {
    const first = demoBank()
    const other = structuredClone(first)
    other.subject = { id: 'another-subject', name: '另一门科目' }
    await saveBank(first, 'first.json', '2026-12-25T12:00:00.000Z')
    await saveBank(other, 'other.json', '2026-12-25T12:01:00.000Z')

    const updated = structuredClone(first)
    updated.subject.name = '更新后的科目名'
    updated.questions = updated.questions.slice(0, 2)
    await saveBank(updated, 'updated.json', '2026-12-25T12:02:00.000Z')

    const stored = await listStoredBanks()
    expect(stored).toHaveLength(2)
    const byId = new Map(stored.map((record) => [record.subjectId, record]))
    expect(byId.get('demo-software-testing')?.bank.subject.name).toBe('更新后的科目名')
    expect(byId.get('demo-software-testing')?.bank.questions).toHaveLength(2)
    expect(byId.get('demo-software-testing')?.sourceFileName).toBe('updated.json')
    expect(byId.get('another-subject')?.bank.subject.name).toBe('另一门科目')
  })

  it('upgrades a version-1 database without losing its banks', async () => {
    const bank = demoBank()
    await createLegacyV1Database({
      storageVersion: STORAGE_SCHEMA_VERSION,
      subjectId: bank.subject.id,
      bank,
      importedAt: '2026-12-25T12:00:00.000Z',
      sourceFileName: 'demo-bank.json',
    })

    const stored = await listStoredBanks()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.bank).toEqual(bank)
    expect(await listPracticeSessions()).toEqual([])
    expect(await listLearningRecords()).toEqual([])

    const database = await openAppDatabase()
    try {
      expect(database.version).toBe(APP_DB_VERSION)
      expect(database.objectStoreNames.contains(PRACTICE_SESSION_STORE_NAME)).toBe(true)
      expect(database.objectStoreNames.contains(LEARNING_RECORD_STORE_NAME)).toBe(true)
      expect(database.objectStoreNames.contains(PAPER_BLUEPRINT_STORE_NAME)).toBe(true)
      expect(database.objectStoreNames.contains(PAPER_EXAM_STORE_NAME)).toBe(true)
      expect(database.objectStoreNames.contains(QUESTION_MARK_STORE_NAME)).toBe(true)
    } finally {
      database.close()
    }
  })

  it('upgrades v4 to v5 and reclassifies only tagged legacy fill-blank questions', async () => {
    const legacyInput = cloneDemoBank()
    legacyInput.questions[3].tags = ['填空题']
    const extraShort = structuredClone(legacyInput.questions[3])
    extraShort.id = 'demo-ch02-004'
    extraShort.order = 40
    extraShort.tags = ['简答题']
    legacyInput.questions.push(extraShort)
    const legacyResult = validateBank(legacyInput)
    if (!legacyResult.ok) throw new Error(JSON.stringify(legacyResult.errors))

    const untouchedInput = cloneDemoBank()
    untouchedInput.subject = { id: 'another-subject', name: '另一门科目' }
    const untouchedResult = validateBank(untouchedInput)
    if (!untouchedResult.ok) throw new Error(JSON.stringify(untouchedResult.errors))

    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(BANK_DB_NAME, 4)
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
        database.createObjectStore('questionMarks', {
          keyPath: ['subjectId', 'questionId'],
        })
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction(
          ['banks', 'questionMarks'],
          'readwrite',
        )
        transaction.objectStore('banks').put({
          storageVersion: STORAGE_SCHEMA_VERSION,
          subjectId: legacyResult.value.subject.id,
          bank: legacyResult.value,
          importedAt: '2026-12-26T01:00:00.000Z',
          sourceFileName: 'legacy.json',
        })
        transaction.objectStore('banks').put({
          storageVersion: STORAGE_SCHEMA_VERSION,
          subjectId: untouchedResult.value.subject.id,
          bank: untouchedResult.value,
          importedAt: '2026-12-26T01:01:00.000Z',
          sourceFileName: 'other.json',
        })
        transaction.objectStore('questionMarks').put({
          storageVersion: 1,
          subjectId: legacyResult.value.subject.id,
          questionId: 'demo-ch01-001',
          done: true,
          source: 'manual',
          updatedAt: '2026-12-26T01:02:00.000Z',
        })
        transaction.oncomplete = () => {
          database.close()
          resolve()
        }
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      }
    })

    const stored = await listStoredBanks()
    const migrated = stored.find((item) => item.subjectId === 'demo-software-testing')
    const untouched = stored.find((item) => item.subjectId === 'another-subject')
    expect(migrated?.bank.schemaVersion).toBe(2)
    expect(untouched?.bank.schemaVersion).toBe(1)
    expect(migrated?.bank.questions).toHaveLength(5)
    expect(
      migrated?.bank.questions.find((question) => question.id === 'demo-ch02-002')?.type,
    ).toBe('fill_blank')
    expect(
      migrated?.bank.questions.find((question) => question.id === 'demo-ch02-004')?.type,
    ).toBe('short_answer')
    expect(await listQuestionMarks()).toHaveLength(1)
    const database = await openAppDatabase()
    try {
      expect(database.version).toBe(APP_DB_VERSION)
      expect(database.version).toBe(5)
    } finally {
      database.close()
    }
  })
})
