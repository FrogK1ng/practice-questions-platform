import { describe, expect, it } from 'vitest'
import {
  createQuestionMarkRecord,
  doneQuestionIds,
  isQuestionMarkRecord,
} from './questionMarks'

describe('question marks', () => {
  it('validates and creates per-question done records', () => {
    const record = createQuestionMarkRecord(
      'subject-a',
      'q1',
      true,
      'manual',
      '2026-12-26T00:00:00.000Z',
    )
    expect(record).toEqual({
      storageVersion: 1,
      subjectId: 'subject-a',
      questionId: 'q1',
      done: true,
      source: 'manual',
      updatedAt: '2026-12-26T00:00:00.000Z',
    })
    expect(isQuestionMarkRecord(record)).toBe(true)
    expect(isQuestionMarkRecord({ ...record, storageVersion: 2 })).toBe(false)
    expect(isQuestionMarkRecord({ ...record, done: 'yes' })).toBe(false)
    expect(isQuestionMarkRecord(null)).toBe(false)
    expect(() => createQuestionMarkRecord('', 'q1', true, 'auto', 'now')).toThrow()
  })

  it('collects only done ids for the selected subject', () => {
    const records = [
      createQuestionMarkRecord('subject-a', 'q1', true, 'auto', 'now'),
      createQuestionMarkRecord('subject-a', 'q2', false, 'manual', 'now'),
      createQuestionMarkRecord('subject-b', 'q3', true, 'manual', 'now'),
    ]
    expect([...doneQuestionIds(records, 'subject-a')]).toEqual(['q1'])
    expect([...doneQuestionIds(records, 'subject-b')]).toEqual(['q3'])
    expect([...doneQuestionIds(records, 'missing')]).toEqual([])
  })
})
