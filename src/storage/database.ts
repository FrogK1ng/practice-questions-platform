export const APP_DB_NAME = 'practice-questions-platform'
export const APP_DB_VERSION = 5

export const BANK_STORE_NAME = 'banks'
export const PRACTICE_SESSION_STORE_NAME = 'practiceSessions'
export const LEARNING_RECORD_STORE_NAME = 'learningRecords'
export const PAPER_BLUEPRINT_STORE_NAME = 'paperBlueprints'
export const PAPER_EXAM_STORE_NAME = 'paperExams'
export const QUESTION_MARK_STORE_NAME = 'questionMarks'

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(request.error ?? new Error('读取本地数据库时发生错误。'))
  })
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('写入本地数据库时发生错误。'))
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('本地数据库事务已中止。'))
  })
}

/**
 * Before schema v2 existed, the private offline normalizer stored
 * fill-in-the-blank questions as `short_answer` while keeping the original
 * category in tags[0]. Reclassify exactly those legacy records when upgrading
 * existing local banks. This does not touch the imported source file or any
 * unrelated short answers.
 */
function migrateLegacyFillBlankBank(rawBank: unknown): unknown {
  if (typeof rawBank !== 'object' || rawBank === null || Array.isArray(rawBank)) {
    return rawBank
  }
  const bank = rawBank as Record<string, unknown>
  if (bank.schemaVersion !== 1 || !Array.isArray(bank.questions)) return rawBank

  let changed = false
  const questions = bank.questions.map((rawQuestion) => {
    if (
      typeof rawQuestion !== 'object' ||
      rawQuestion === null ||
      Array.isArray(rawQuestion)
    ) {
      return rawQuestion
    }
    const question = rawQuestion as Record<string, unknown>
    if (
      question.type !== 'short_answer' ||
      !Array.isArray(question.tags) ||
      question.tags[0] !== '填空题'
    ) {
      return rawQuestion
    }
    changed = true
    return { ...question, type: 'fill_blank' }
  })
  return changed ? { ...bank, schemaVersion: 2, questions } : rawBank
}

function upgradeDatabase(
  database: IDBDatabase,
  transaction: IDBTransaction,
  oldVersion: number,
): void {
  if (!database.objectStoreNames.contains(BANK_STORE_NAME)) {
    database.createObjectStore(BANK_STORE_NAME, { keyPath: 'subjectId' })
  }

  if (!database.objectStoreNames.contains(PRACTICE_SESSION_STORE_NAME)) {
    database.createObjectStore(PRACTICE_SESSION_STORE_NAME, {
      keyPath: 'subjectId',
    })
  }

  if (!database.objectStoreNames.contains(LEARNING_RECORD_STORE_NAME)) {
    const store = database.createObjectStore(LEARNING_RECORD_STORE_NAME, {
      keyPath: ['subjectId', 'questionId'],
    })
    store.createIndex('subjectId', 'subjectId', { unique: false })
  }

  if (!database.objectStoreNames.contains(PAPER_BLUEPRINT_STORE_NAME)) {
    database.createObjectStore(PAPER_BLUEPRINT_STORE_NAME, {
      keyPath: 'localId',
    })
  }

  if (!database.objectStoreNames.contains(PAPER_EXAM_STORE_NAME)) {
    database.createObjectStore(PAPER_EXAM_STORE_NAME, {
      keyPath: 'subjectId',
    })
  }

  if (!database.objectStoreNames.contains(QUESTION_MARK_STORE_NAME)) {
    database.createObjectStore(QUESTION_MARK_STORE_NAME, {
      keyPath: ['subjectId', 'questionId'],
    })
  }

  // Existing learning history already proves that a question was attempted.
  // Backfill one automatic mark per learning record when upgrading to v4.
  if (oldVersion < 4) {
    const markStore = transaction.objectStore(QUESTION_MARK_STORE_NAME)
    const learningStore = transaction.objectStore(LEARNING_RECORD_STORE_NAME)
    const request = learningStore.getAll() as IDBRequest<unknown[]>
    request.onsuccess = () => {
      for (const raw of request.result) {
        if (typeof raw !== 'object' || raw === null) continue
        const record = raw as Record<string, unknown>
        if (
          typeof record.subjectId !== 'string' ||
          record.subjectId.length === 0 ||
          typeof record.questionId !== 'string' ||
          record.questionId.length === 0
        ) {
          continue
        }
        markStore.put({
          storageVersion: 1,
          subjectId: record.subjectId,
          questionId: record.questionId,
          done: true,
          source: 'auto',
          updatedAt:
            typeof record.lastAnsweredAt === 'string'
              ? record.lastAnsweredAt
              : new Date().toISOString(),
        })
      }
    }
  }

  // v5: split the old private-bank convention (fill blanks encoded as tagged
  // short answers) into the first-class fill_blank question type.
  if (oldVersion < 5) {
    const bankStore = transaction.objectStore(BANK_STORE_NAME)
    const request = bankStore.getAll() as IDBRequest<unknown[]>
    request.onsuccess = () => {
      for (const raw of request.result) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) continue
        const record = raw as Record<string, unknown>
        const upgradedBank = migrateLegacyFillBlankBank(record.bank)
        if (upgradedBank !== record.bank) {
          bankStore.put({ ...record, bank: upgradedBank })
        }
      }
    }
  }
}

export function openAppDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('当前浏览器不支持 IndexedDB，无法在本地保存学习数据。'),
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(APP_DB_NAME, APP_DB_VERSION)
    request.onupgradeneeded = (event) => {
      const transaction = request.transaction
      if (transaction !== null) {
        upgradeDatabase(request.result, transaction, event.oldVersion)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(request.error ?? new Error('无法打开本地学习数据库。'))
  })
}
