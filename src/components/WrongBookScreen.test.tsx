import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Bank } from '../domain/bank'
import { cloneDemoBank } from '../test/demoFixture'
import { validateBank } from '../domain/validateBank'
import { BANK_DB_NAME, saveBank } from '../storage/bankRepository'
import { LEARNING_RECORD_STORE_NAME, openAppDatabase } from '../storage/database'
import {
  LEARNING_RECORD_SCHEMA_VERSION,
  type LearningRecord,
} from '../storage/practiceRepository'
import { WrongBookScreen } from './WrongBookScreen'

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function bankWithSubject(source: Bank, id: string, name: string): Bank {
  const bank = structuredClone(source)
  bank.subject = { id, name }
  return bank
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(BANK_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database deletion was blocked.'))
  })
}

async function putLearningRecord(record: LearningRecord): Promise<void> {
  const database = await openAppDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(LEARNING_RECORD_STORE_NAME, 'readwrite')
      transaction.objectStore(LEARNING_RECORD_STORE_NAME).put(record)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

function learningRecord(
  subjectId: string,
  questionId: string,
  overrides: Partial<LearningRecord> = {},
): LearningRecord {
  return {
    storageVersion: LEARNING_RECORD_SCHEMA_VERSION,
    subjectId,
    questionId,
    inWrongBook: true,
    wrongCount: 1,
    lastOutcome: 'incorrect',
    lastAnsweredAt: '2026-12-25T13:02:00.000Z',
    ...overrides,
  }
}

function normalizedText(element: HTMLElement): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

describe('WrongBookScreen subject filter', () => {
  beforeEach(async () => {
    await deleteDatabase()
  })

  it('switches subjects without mixing wrong questions and ignores resolved records', async () => {
    const source = demoBank()
    const other = bankWithSubject(source, 'other-subject', '另一门科目')
    const empty = bankWithSubject(source, 'empty-subject', '暂无错题的科目')
    const demoRecord = await saveBank(source, 'demo-bank.json', '2026-12-25T12:00:00.000Z')
    const otherRecord = await saveBank(other, 'other-bank.json', '2026-12-25T12:01:00.000Z')
    const emptyRecord = await saveBank(empty, 'empty-bank.json', '2026-12-25T12:02:00.000Z')
    await putLearningRecord(learningRecord('demo-software-testing', 'demo-ch01-001'))
    await putLearningRecord(
      learningRecord('other-subject', 'demo-ch01-002', {
        lastOutcome: 'unknown',
      }),
    )
    await putLearningRecord(
      learningRecord('empty-subject', 'demo-ch01-001', {
        inWrongBook: false,
        resolution: 'mastered',
        resolvedAt: '2026-12-25T13:03:00.000Z',
      }),
    )

    const user = userEvent.setup()
    render(
      <WrongBookScreen
        banks={[demoRecord, otherRecord, emptyRecord]}
        sessions={[]}
        onBack={() => undefined}
        onStartPractice={async () => undefined}
      />,
    )

    await screen.findByRole('heading', { level: 3, name: /验证（Verification）/ })
    const subjectSelect = screen.getByLabelText('科目') as HTMLSelectElement
    expect(subjectSelect.value).toBe('demo-software-testing')
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '1 道错题符合当前筛选',
    )
    expect(
      screen.queryByRole('heading', { level: 3, name: /语句覆盖率达到/ }),
    ).toBeNull()

    await user.selectOptions(subjectSelect, 'other-subject')
    await screen.findByRole('heading', { level: 3, name: /语句覆盖率达到/ })
    expect(
      screen.queryByRole('heading', { level: 3, name: /验证（Verification）/ }),
    ).toBeNull()
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '1 道错题符合当前筛选',
    )
    expect(normalizedText(screen.getByText(/上次结果：/))).toContain('不会')

    await user.selectOptions(subjectSelect, 'empty-subject')
    await screen.findByRole('heading', { name: '这个科目还没有错题' })
    expect(
      screen.queryByRole('heading', { level: 3, name: /验证（Verification）/ }),
    ).toBeNull()
    expect(screen.queryByRole('region', { name: '筛选错题' })).toBeNull()
    expect(normalizedText(screen.getByText(/本科目错题/))).toBe('本科目错题 0 道')
  })
})
