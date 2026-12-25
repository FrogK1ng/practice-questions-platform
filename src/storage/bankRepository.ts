import type { Bank } from '../domain/bank'
import {
  APP_DB_NAME,
  BANK_STORE_NAME,
  openAppDatabase,
  requestToPromise,
  transactionDone,
} from './database'

export const BANK_DB_NAME = APP_DB_NAME
export const STORAGE_SCHEMA_VERSION = 1 as const

export interface StoredBank {
  storageVersion: typeof STORAGE_SCHEMA_VERSION
  subjectId: string
  bank: Bank
  importedAt: string
  sourceFileName: string
}

export async function listStoredBanks(): Promise<StoredBank[]> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(BANK_STORE_NAME, 'readonly')
    const done = transactionDone(transaction)
    const request = transaction
      .objectStore(BANK_STORE_NAME)
      .getAll() as IDBRequest<StoredBank[]>
    const [records] = await Promise.all([requestToPromise(request), done])

    for (const record of records) {
      if (record.storageVersion !== STORAGE_SCHEMA_VERSION) {
        throw new Error(
          `本地题库数据版本为 ${String(record.storageVersion)}，当前应用只支持版本 ${STORAGE_SCHEMA_VERSION}。`,
        )
      }
    }
    return records
  } finally {
    database.close()
  }
}

/**
 * Insert a new subject or replace an existing one with the same subject id.
 * Callers must already have shown and confirmed a diff for replacements.
 */
export async function saveBank(
  bank: Bank,
  sourceFileName: string,
  importedAt: string = new Date().toISOString(),
): Promise<StoredBank> {
  const record: StoredBank = {
    storageVersion: STORAGE_SCHEMA_VERSION,
    subjectId: bank.subject.id,
    bank,
    importedAt,
    sourceFileName,
  }

  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(BANK_STORE_NAME, 'readwrite')
    const done = transactionDone(transaction)
    transaction.objectStore(BANK_STORE_NAME).put(record)
    await done
    return record
  } finally {
    database.close()
  }
}
