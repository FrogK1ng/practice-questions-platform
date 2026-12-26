import {
  createQuestionMarkRecord,
  isQuestionMarkRecord,
  type QuestionMarkRecord,
} from '../domain/questionMarks'
import {
  QUESTION_MARK_STORE_NAME,
  openAppDatabase,
  requestToPromise,
  transactionDone,
} from './database'

function normalizeQuestionMark(raw: unknown): QuestionMarkRecord {
  if (!isQuestionMarkRecord(raw)) {
    throw new Error('本地已做标记记录格式无效，请刷新页面后重试。')
  }
  return raw
}

export async function listQuestionMarks(): Promise<QuestionMarkRecord[]> {
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(QUESTION_MARK_STORE_NAME, 'readonly')
    const done = transactionDone(transaction)
    const request = transaction
      .objectStore(QUESTION_MARK_STORE_NAME)
      .getAll() as IDBRequest<unknown[]>
    const [records] = await Promise.all([requestToPromise(request), done])
    return records
      .map(normalizeQuestionMark)
      .sort(
        (left, right) =>
          left.subjectId.localeCompare(right.subjectId) ||
          left.questionId.localeCompare(right.questionId),
      )
  } finally {
    database.close()
  }
}

/**
 * Manually mark or unmark a question from the question-bank browser.
 * Unmarking stores `done: false` (instead of deleting) so the latest explicit
 * choice remains inspectable and an older auto record cannot reappear.
 */
export async function setQuestionMark(
  subjectId: string,
  questionId: string,
  done: boolean,
  updatedAt: string = new Date().toISOString(),
): Promise<QuestionMarkRecord> {
  const record = createQuestionMarkRecord(
    subjectId,
    questionId,
    done,
    'manual',
    updatedAt,
  )
  const database = await openAppDatabase()
  try {
    const transaction = database.transaction(
      QUESTION_MARK_STORE_NAME,
      'readwrite',
    )
    const doneTransaction = transactionDone(transaction)
    transaction.objectStore(QUESTION_MARK_STORE_NAME).put(record)
    await doneTransaction
    return record
  } finally {
    database.close()
  }
}

/**
 * Called inside an existing question-answer transaction. Already-done records
 * are left untouched (preserving their source and timestamp); otherwise an
 * automatic `done: true` mark is queued in the same transaction.
 */
export async function markQuestionDoneInTransaction(
  store: IDBObjectStore,
  subjectId: string,
  questionId: string,
  doneAt: string,
): Promise<void> {
  const raw = await requestToPromise(
    store.get([subjectId, questionId]) as IDBRequest<unknown>,
  )
  if (raw !== undefined) {
    const previous = normalizeQuestionMark(raw)
    if (previous.done) return
  }
  store.put(createQuestionMarkRecord(subjectId, questionId, true, 'auto', doneAt))
}
