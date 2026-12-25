export const APP_DB_NAME = 'practice-questions-platform'
export const APP_DB_VERSION = 3

export const BANK_STORE_NAME = 'banks'
export const PRACTICE_SESSION_STORE_NAME = 'practiceSessions'
export const LEARNING_RECORD_STORE_NAME = 'learningRecords'
export const PAPER_BLUEPRINT_STORE_NAME = 'paperBlueprints'
export const PAPER_EXAM_STORE_NAME = 'paperExams'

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

function upgradeDatabase(database: IDBDatabase): void {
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
}

export function openAppDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(
      new Error('当前浏览器不支持 IndexedDB，无法在本地保存学习数据。'),
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(APP_DB_NAME, APP_DB_VERSION)
    request.onupgradeneeded = () => upgradeDatabase(request.result)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () =>
      reject(request.error ?? new Error('无法打开本地学习数据库。'))
  })
}
