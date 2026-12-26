import { describe, expect, it } from 'vitest'
import type { Bank, Question } from './bank'
import {
  SELF_ASSESSMENTS,
  arrangePracticeQuestionIds,
  assessShortAnswer,
  createPracticeSession,
  getFilterCounts,
  getKnowledgePointGroups,
  getMatchingQuestions,
  getOrderedQuestionIds,
  getOrderedQuestions,
  gradeObjective,
  isAnswerComplete,
  isObjectiveQuestion,
  isSessionComplete,
  makeObjectiveAnswer,
  makeShortAnswerSubmission,
  reconcileSessionWithBank,
  summarizeSession,
  wrongQuestionIds,
  type PracticeFilters,
} from './practice'
import { validateBank } from './validateBank'
import { cloneDemoBank, cloneDemoV2Bank } from '../test/demoFixture'

const EMPTY_FILTERS: PracticeFilters = {
  types: [],
  chapterIds: [],
  knowledgePointIds: [],
}

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function questionById(bank: Bank, id: string): Question {
  const question = bank.questions.find((item) => item.id === id)
  if (!question) throw new Error(`Missing ${id}`)
  return question
}

describe('practice range and ordering', () => {
  it('filters with OR inside a dimension and AND across dimensions', () => {
    const bank = demoBank()

    expect(
      getMatchingQuestions(bank, {
        types: ['single_choice', 'true_false'],
        chapterIds: ['ch01'],
        knowledgePointIds: ['kp-coverage'],
      }).map((item) => item.id),
    ).toEqual(['demo-ch01-002'])

    expect(
      getMatchingQuestions(bank, {
        types: ['multiple_choice', 'short_answer'],
        chapterIds: [],
        knowledgePointIds: ['kp-blackbox'],
      }).map((item) => item.id),
    ).toEqual(['demo-ch02-001', 'demo-ch02-002'])

    expect(
      getMatchingQuestions(bank, {
        types: ['single_choice'],
        chapterIds: [],
        knowledgePointIds: ['kp-blackbox'],
      }),
    ).toEqual([])
  })

  it('uses canonical order regardless of the stored question array order', () => {
    const bank = demoBank()
    bank.questions = [...bank.questions].reverse()
    bank.chapters = [...bank.chapters].reverse()

    expect(getOrderedQuestionIds(bank, EMPTY_FILTERS)).toEqual([
      'demo-ch01-001',
      'demo-ch01-002',
      'demo-ch02-001',
      'demo-ch02-002',
    ])
    expect(getOrderedQuestions(bank, EMPTY_FILTERS)[0]?.id).toBe('demo-ch01-001')
  })

  it('returns the same order for both the question objects and id list', () => {
    const bank = demoBank()
    expect(getOrderedQuestions(bank, EMPTY_FILTERS).map((item) => item.id)).toEqual(
      getOrderedQuestionIds(bank, EMPTY_FILTERS),
    )
  })

  it('computes facet counts while ignoring the candidate dimension own selection', () => {
    const bank = demoBank()

    expect(getFilterCounts(bank, EMPTY_FILTERS)).toEqual({
      total: 4,
      byType: {
        single_choice: 1,
        multiple_choice: 1,
        true_false: 1,
        fill_blank: 0,
        short_answer: 1,
      },
      byChapter: { ch01: 2, ch02: 2 },
      byKnowledgePoint: {
        'kp-verification': 1,
        'kp-coverage': 1,
        'kp-blackbox': 2,
      },
    })

    const filtered = getFilterCounts(bank, {
      ...EMPTY_FILTERS,
      types: ['single_choice'],
    })
    expect(filtered.total).toBe(1)
    expect(filtered.byType).toEqual({
      single_choice: 1,
      multiple_choice: 1,
      true_false: 1,
      fill_blank: 0,
      short_answer: 1,
    })
    expect(filtered.byChapter).toEqual({ ch01: 1, ch02: 0 })
    expect(filtered.byKnowledgePoint).toEqual({
      'kp-verification': 1,
      'kp-coverage': 0,
      'kp-blackbox': 0,
    })
  })

  it('computes chapter counts with other selected dimensions applied', () => {
    const bank = demoBank()
    const counts = getFilterCounts(bank, {
      types: ['multiple_choice', 'short_answer'],
      chapterIds: ['ch02'],
      knowledgePointIds: ['kp-blackbox'],
    })
    expect(counts.total).toBe(2)
    expect(counts.byType).toEqual({
      single_choice: 0,
      multiple_choice: 1,
      true_false: 0,
      fill_blank: 0,
      short_answer: 1,
    })
    expect(counts.byChapter).toEqual({ ch01: 0, ch02: 2 })
    expect(counts.byKnowledgePoint).toEqual({
      'kp-verification': 0,
      'kp-coverage': 0,
      'kp-blackbox': 2,
    })
  })

  it('groups knowledge points by chapter and respects selected chapters', () => {
    const bank = demoBank()
    const all = getKnowledgePointGroups(bank, [])
    expect(all.map((group) => group.chapterId)).toEqual(['ch01', 'ch02'])
    expect(all[0]?.knowledgePoints.map((item) => item.id)).toEqual([
      'kp-verification',
      'kp-coverage',
    ])
    expect(getKnowledgePointGroups(bank, ['ch02'])).toEqual([
      {
        chapterId: 'ch02',
        chapterName: '第2章 黑盒测试',
        knowledgePoints: [bank.knowledgePoints[2]],
      },
    ])
    expect(getKnowledgePointGroups(bank, ['missing'])).toEqual([])
  })

  it('arranges selected ids for reverse, random and custom modes without mutating input', () => {
    const ids = ['a', 'b', 'c', 'd']

    expect(arrangePracticeQuestionIds(ids, 'sequential')).toEqual(ids)
    expect(arrangePracticeQuestionIds(ids, 'reverse')).toEqual(['d', 'c', 'b', 'a'])
    expect(arrangePracticeQuestionIds(ids, 'custom')).toEqual(ids)
    expect(arrangePracticeQuestionIds(ids, 'random', () => 0)).toEqual([
      'b',
      'c',
      'd',
      'a',
    ])
    expect(arrangePracticeQuestionIds(ids, 'random', () => 0.999999999)).toEqual(
      ids,
    )
    expect(arrangePracticeQuestionIds([], 'random', () => 0.5)).toEqual([])
    expect(new Set(arrangePracticeQuestionIds(ids, 'random')).size).toBe(ids.length)
    expect(ids).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('objective grading', () => {
  it('grades single choice and true/false by equality', () => {
    const bank = demoBank()
    const single = questionById(bank, 'demo-ch01-001')
    const tf = questionById(bank, 'demo-ch01-002')
    if (!isObjectiveQuestion(single) || !isObjectiveQuestion(tf)) {
      throw new Error('Expected objective demo questions.')
    }

    expect(gradeObjective(single, 'A')).toBe(true)
    expect(gradeObjective(single, 'B')).toBe(false)
    expect(gradeObjective(tf, false)).toBe(true)
    expect(gradeObjective(tf, true)).toBe(false)
  })

  it('requires the exact set for multiple choice, independent of order', () => {
    const bank = demoBank()
    const multiple = questionById(bank, 'demo-ch02-001')
    if (!isObjectiveQuestion(multiple)) throw new Error('Expected objective question.')

    expect(gradeObjective(multiple, ['D', 'A', 'B'])).toBe(true)
    expect(gradeObjective(multiple, ['A', 'B'])).toBe(false)
    expect(gradeObjective(multiple, ['A', 'B', 'C', 'D'])).toBe(false)
    expect(gradeObjective(multiple, [])).toBe(false)
    expect(gradeObjective(multiple, 'A')).toBe(false)
  })
})

describe('practice session state', () => {
  it('validates and scores all four question kinds, including self-assessment', () => {
    const bank = demoBank()
    const now = '2026-12-25T13:00:00.000Z'
    const session = createPracticeSession({
      subjectId: bank.subject.id,
      questionIds: [
        'demo-ch01-001',
        'demo-ch01-002',
        'demo-ch02-001',
        'demo-ch02-002',
      ],
      sessionId: 'session-1',
      now,
    })
    expect(session.currentIndex).toBe(0)
    expect(session.completedAt).toBeUndefined()
    expect(session.storageVersion).toBe(2)
    expect(session.mode).toBe('sequential')

    const single = questionById(bank, 'demo-ch01-001')
    const tf = questionById(bank, 'demo-ch01-002')
    const multiple = questionById(bank, 'demo-ch02-001')
    if (!isObjectiveQuestion(single) || !isObjectiveQuestion(tf) || !isObjectiveQuestion(multiple)) {
      throw new Error('Expected objective demo questions.')
    }

    const singleAnswer = makeObjectiveAnswer(single, 'B', now)
    expect(singleAnswer).toMatchObject({ outcome: 'incorrect', response: 'B' })
    expect(gradeObjective(single, 'A')).toBe(true)

    const tfAnswer = makeObjectiveAnswer(tf, false, now)
    expect(tfAnswer.outcome).toBe('correct')

    const multipleAnswer = makeObjectiveAnswer(multiple, ['A', 'B'], now)
    expect(multipleAnswer.outcome).toBe('incorrect')

    const shortDraft = makeShortAnswerSubmission('  等价类划分……  ', now)
    expect(shortDraft.response).toBe('等价类划分……')
    expect(shortDraft.selfAssessment).toBeNull()
    expect(isAnswerComplete(shortDraft)).toBe(false)

    session.answers = {
      [single.id]: singleAnswer,
      [tf.id]: tfAnswer,
      [multiple.id]: multipleAnswer,
      'demo-ch02-002': shortDraft,
    }
    expect(isSessionComplete(session)).toBe(false)
    expect(summarizeSession(session)).toEqual({
      total: 4,
      submitted: 4,
      finalized: 3,
      unanswered: 0,
      pendingSelfAssessment: 1,
      objectiveCorrect: 1,
      objectiveIncorrect: 2,
      selfKnown: 0,
      selfFuzzy: 0,
      selfUnknown: 0,
      needsReview: 2,
    })

    const assessed = assessShortAnswer(shortDraft, 'fuzzy', '2026-12-25T13:01:00.000Z')
    expect(assessed).toMatchObject({
      selfAssessment: 'fuzzy',
      assessedAt: '2026-12-25T13:01:00.000Z',
      submittedAt: now,
    })
    session.answers['demo-ch02-002'] = assessed

    expect(isSessionComplete(session)).toBe(true)
    expect(summarizeSession(session)).toEqual({
      total: 4,
      submitted: 4,
      finalized: 4,
      unanswered: 0,
      pendingSelfAssessment: 0,
      objectiveCorrect: 1,
      objectiveIncorrect: 2,
      selfKnown: 0,
      selfFuzzy: 1,
      selfUnknown: 0,
      needsReview: 3,
    })
    expect(wrongQuestionIds(session)).toEqual([
      'demo-ch01-001',
      'demo-ch02-001',
      'demo-ch02-002',
    ])
    expect(SELF_ASSESSMENTS.map((item) => item.label)).toEqual(['会', '模糊', '不会'])
  })

  it('stores an explicit practice mode for a new round', () => {
    const session = createPracticeSession({
      subjectId: 'subject',
      questionIds: ['q-02', 'q-01'],
      sessionId: 'session-custom',
      mode: 'custom',
    })
    expect(session.mode).toBe('custom')
    expect(session.questionIds).toEqual(['q-02', 'q-01'])
  })

  it('rejects empty short-answer submissions and empty sessions', () => {
    expect(() => makeShortAnswerSubmission('   ', 'now')).toThrow()
    expect(() =>
      createPracticeSession({
        subjectId: 'subject',
        questionIds: [],
        sessionId: 'session',
      }),
    ).toThrow()
    expect(() =>
      createPracticeSession({
        subjectId: 'subject',
        questionIds: ['q-01', 'q-01'],
        sessionId: 'session-duplicate',
      }),
    ).toThrow('duplicate')
  })

  it('reconciles a session against a bank that removed some questions', () => {
    const bank = demoBank()
    const session = createPracticeSession({
      subjectId: bank.subject.id,
      questionIds: ['demo-ch01-001', 'demo-ch01-002', 'demo-ch02-001', 'demo-ch02-002'],
      sessionId: 'session-1',
      mode: 'reverse',
      now: '2026-12-25T13:00:00.000Z',
    })
    const single = questionById(bank, 'demo-ch01-001')
    if (!isObjectiveQuestion(single)) throw new Error('Expected objective question.')
    session.answers = {
      'demo-ch01-001': makeObjectiveAnswer(single, 'A', '2026-12-25T13:01:00.000Z'),
      'demo-ch02-002': makeShortAnswerSubmission('我的作答', '2026-12-25T13:02:00.000Z'),
    }
    session.currentIndex = 2

    const updatedBank = structuredClone(bank)
    updatedBank.questions = updatedBank.questions.filter(
      (item) => item.id === 'demo-ch01-001' || item.id === 'demo-ch02-001',
    )
    const reconciled = reconcileSessionWithBank(
      session,
      updatedBank,
      '2026-12-25T13:03:00.000Z',
    )
    expect(reconciled?.questionIds).toEqual(['demo-ch01-001', 'demo-ch02-001'])
    expect(Object.keys(reconciled?.answers ?? {})).toEqual(['demo-ch01-001'])
    expect(reconciled?.currentIndex).toBe(1)
    expect(reconciled?.mode).toBe('reverse')
    expect(reconciled?.updatedAt).toBe('2026-12-25T13:03:00.000Z')

    const emptyBank = structuredClone(bank)
    emptyBank.questions = []
    expect(
      reconcileSessionWithBank(session, emptyBank, '2026-12-25T13:03:00.000Z'),
    ).toBeNull()
  })

  it('filters fill_blank separately and treats it as a self-assessed text question', () => {
    const validated = validateBank(cloneDemoV2Bank())
    if (!validated.ok) throw new Error(JSON.stringify(validated.errors))
    const bank = validated.value
    const fill = questionById(bank, 'demo-ch02-003')
    expect(fill.type).toBe('fill_blank')
    expect(isObjectiveQuestion(fill)).toBe(false)
    expect(
      getOrderedQuestionIds(bank, { ...EMPTY_FILTERS, types: ['fill_blank'] }),
    ).toEqual(['demo-ch02-003'])
    const counts = getFilterCounts(bank, EMPTY_FILTERS)
    expect(counts.byType.fill_blank).toBe(1)
    expect(counts.byType.short_answer).toBe(1)

    const submission = makeShortAnswerSubmission('等价类', '2026-12-26T14:00:00.000Z')
    expect(isAnswerComplete(submission)).toBe(false)
    const assessed = assessShortAnswer(submission, 'known', '2026-12-26T14:01:00.000Z')
    expect(isAnswerComplete(assessed)).toBe(true)
    expect(assessed.selfAssessment).toBe('known')
  })
})
