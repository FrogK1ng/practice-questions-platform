import { describe, expect, it } from 'vitest'
import demoPaper from '../../docs/examples/demo-paper.json'
import { cloneDemoBank, cloneDemoV2Bank } from '../test/demoFixture'
import type { Bank, Question } from './bank'
import {
  assessPaperShortAnswer,
  blueprintQuestionCount,
  blueprintTotalPoints,
  createSeededRandom,
  generatePaperExam,
  getMissingExamQuestionIds,
  isExamResponseComplete,
  submitPaperExam,
  summarizePaperExam,
  type PaperExam,
} from './paper'
import {
  validatePaperBlueprint,
  type PaperBlueprint,
  type PaperBlueprintSection,
} from './blueprint'
import { validateBank } from './validateBank'

const NOW = '2026-12-25T15:00:00.000Z'

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function expandedBank(): Bank {
  const bank = demoBank()
  const extras = bank.questions.map((question) => ({
    ...structuredClone(question),
    id: `${question.id}-clone`,
    order: question.order + 100,
  })) as Question[]
  bank.questions = [...bank.questions, ...extras]
  return bank
}

function demoBlueprint(): PaperBlueprint {
  const result = validatePaperBlueprint(structuredClone(demoPaper))
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function makeBlueprint(
  sections: PaperBlueprintSection[],
  overrides: Partial<PaperBlueprint> = {},
): PaperBlueprint {
  return {
    schemaVersion: 1,
    title: '测试小卷',
    bankId: 'demo-software-testing',
    sections,
    ...overrides,
  }
}

function makeSection(
  overrides: Partial<PaperBlueprintSection> = {},
): PaperBlueprintSection {
  return {
    id: 'single',
    name: '一、单选题',
    type: 'single_choice',
    filters: {},
    count: 1,
    pointsPerQuestion: 2,
    order: 'sequential',
    ...overrides,
  }
}

function generateDemoExam(overrides: Partial<PaperExam> = {}): PaperExam {
  const blueprint = demoBlueprint()
  const result = generatePaperExam(blueprint, demoBank(), {
    examId: 'exam-1',
    now: NOW,
  })
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return { ...result.value, ...overrides }
}

describe('paper generation', () => {
  it('generates the public demo blueprint with a computed total and no repeated questions', () => {
    const blueprint = demoBlueprint()
    expect(blueprintQuestionCount(blueprint)).toBe(4)
    expect(blueprintTotalPoints(blueprint)).toBe(12)

    const result = generatePaperExam(blueprint, demoBank(), {
      examId: 'exam-demo',
      now: NOW,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const exam = result.value
    expect(exam).toMatchObject({
      storageVersion: 1,
      examId: 'exam-demo',
      subjectId: 'demo-software-testing',
      title: blueprint.title,
      seed: 20261225,
      timeLimitMinutes: 20,
      totalPoints: 12,
      currentIndex: 0,
      answers: {},
      createdAt: NOW,
      startedAt: NOW,
      updatedAt: NOW,
    })
    expect(exam.submittedAt).toBeUndefined()
    expect(exam.sections.map((section) => section.id)).toEqual([
      'single',
      'multiple',
      'judge',
      'short',
    ])
    expect(exam.sections.map((section) => section.questionIds)).toEqual([
      ['demo-ch01-001'],
      ['demo-ch02-001'],
      ['demo-ch01-002'],
      ['demo-ch02-002'],
    ])
    expect(getMissingExamQuestionIds(exam, demoBank())).toEqual([])
    expect(exam.blueprint).toEqual(blueprint)
    expect(JSON.stringify(exam)).not.toContain('验证关注')
    expect(JSON.stringify(exam.blueprint)).not.toContain('stem')
  })

  it('reproduces the same selection/order for a seed and draws differently across seeds', () => {
    const bank = expandedBank()
    const blueprint = makeBlueprint([
      makeSection({ filters: { chapterIds: ['ch01'] }, count: 1, order: 'sequential' }),
    ])
    // Use explicit seeds via the blueprint without mutating the base blueprint.
    const withSeed = { ...blueprint, seed: 11 }
    const runA = generatePaperExam(withSeed, bank, { examId: 'a', now: NOW })
    const runB = generatePaperExam(withSeed, bank, { examId: 'b', now: NOW })
    if (!runA.ok || !runB.ok) throw new Error('Expected generated papers.')
    expect(runA.value.sections[0]?.questionIds).toEqual(runB.value.sections[0]?.questionIds)
    const picks = new Set<string>()
    for (let seed = 0; seed < 40; seed += 1) {
      const result = generatePaperExam({ ...blueprint, seed }, bank, {
        examId: `seed-${seed}`,
        now: NOW,
      })
      if (!result.ok) throw new Error(JSON.stringify(result.errors))
      const ids = result.value.sections[0]?.questionIds ?? []
      expect(ids).toHaveLength(1)
      picks.add(ids[0] ?? '')
    }
    expect(picks.size).toBeGreaterThan(1)
  })

  it('generates a seed when omitted, records it, and uses it for reproducibility', () => {
    const blueprint = demoBlueprint()
    delete (blueprint as Partial<PaperBlueprint>).seed
    const resultA = generatePaperExam(blueprint, demoBank(), {
      examId: 'generated-seed-a',
      now: NOW,
      newSeed: () => 777,
    })
    const resultB = generatePaperExam(blueprint, demoBank(), {
      examId: 'generated-seed-b',
      now: NOW,
      newSeed: () => 777,
    })
    expect(resultA.ok && resultB.ok).toBe(true)
    if (!resultA.ok || !resultB.ok) return
    expect(resultA.value.seed).toBe(777)
    expect(resultA.value.sections).toEqual(resultB.value.sections)
  })

  it('honors section order semantics after random selection', () => {
    const bank = expandedBank()
    const filters = { chapterIds: ['ch01'] }
    const sections = ['sequential', 'reverse'].map((order) =>
      makeSection({
        id: `s-${order}`,
        filters,
        count: 2,
        pointsPerQuestion: 1.5,
        order: order as 'sequential' | 'reverse',
      }),
    )
    const sequential = generatePaperExam(
      makeBlueprint([sections[0]!], { seed: 22 }),
      bank,
      { examId: 'seq', now: NOW },
    )
    const reverse = generatePaperExam(
      makeBlueprint([sections[1]!], { seed: 22 }),
      bank,
      { examId: 'rev', now: NOW },
    )
    if (!sequential.ok || !reverse.ok) throw new Error('Expected generated papers.')
    expect(sequential.value.sections[0]?.questionIds).toEqual([
      'demo-ch01-001',
      'demo-ch01-001-clone',
    ])
    expect(reverse.value.sections[0]?.questionIds).toEqual([
      'demo-ch01-001-clone',
      'demo-ch01-001',
    ])
    expect(sequential.value.totalPoints).toBe(3)
    expect(reverse.value.totalPoints).toBe(3)
  })

  it('applies knowledge-point and difficulty filters', () => {
    const bank = demoBank()
    const clone = bank.questions.find((question) => question.id === 'demo-ch01-001')
    if (clone === undefined) throw new Error('Missing demo question.')
    const harder: Question = {
      ...structuredClone(clone),
      id: 'demo-ch01-001-hard',
      difficulty: 4,
      order: 500,
    }
    bank.questions.push(harder)
    const blueprint = makeBlueprint(
      [
        makeSection({
          filters: {
            chapterIds: ['ch01'],
            knowledgePointIds: ['kp-verification'],
            difficulty: { min: 3, max: 5 },
          },
          count: 1,
        }),
      ],
      { seed: 1 },
    )
    const result = generatePaperExam(blueprint, bank, { examId: 'hard', now: NOW })
    if (!result.ok) throw new Error(JSON.stringify(result.errors))
    expect(result.value.sections[0]?.questionIds).toEqual(['demo-ch01-001-hard'])
  })

  it('fails the whole paper and reports the first insufficient section with its gap', () => {
    const bank = expandedBank()
    const blueprint = makeBlueprint(
      [
        makeSection({
          id: 'too-many',
          name: '一、单选题',
          count: 3,
          filters: { chapterIds: ['ch01'] },
        }),
      ],
      { seed: 1 },
    )
    const result = generatePaperExam(blueprint, bank, { examId: 'short', now: NOW })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]).toMatchObject({
      code: 'SECTION_SHORTAGE',
      path: '$.sections[0]',
      sectionId: 'too-many',
      requiredCount: 3,
      availableCount: 2,
      shortage: 1,
    })
    expect(result.errors[0]?.message).toContain('还缺 1 道')
    expect('value' in result).toBe(false)
  })

  it('accounts for earlier sections using shared candidates greedily', () => {
    const bank = expandedBank()
    const sections = [
      makeSection({ id: 'first', count: 2, filters: { chapterIds: ['ch01'] } }),
      makeSection({ id: 'second', count: 2, filters: { chapterIds: ['ch01'] } }),
    ]
    const blueprint = makeBlueprint(sections, { seed: 1 })
    const result = generatePaperExam(blueprint, bank, { examId: 'greedy', now: NOW })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors[0]).toMatchObject({
      code: 'SECTION_SHORTAGE',
      path: '$.sections[1]',
      sectionId: 'second',
      requiredCount: 2,
      availableCount: 0,
      shortage: 2,
    })
  })

  it('rejects a blueprint pointing at a different bank or invalid references', () => {
    const wrongBank = generatePaperExam(
      { ...demoBlueprint(), bankId: 'another-bank' },
      demoBank(),
      { examId: 'wrong', now: NOW },
    )
    expect(wrongBank.ok).toBe(false)
    if (!wrongBank.ok) expect(wrongBank.errors[0]?.code).toBe('BANK_MISMATCH')
  })
})

describe('paper exam state', () => {
  it('knows which response shapes are complete', () => {
    const bank = demoBank()
    const single = bank.questions.find((question) => question.id === 'demo-ch01-001')!
    const multiple = bank.questions.find((question) => question.id === 'demo-ch02-001')!
    const short = bank.questions.find((question) => question.id === 'demo-ch02-002')!
    expect(isExamResponseComplete(single, 'A')).toBe(true)
    expect(isExamResponseComplete(single, '')).toBe(false)
    expect(isExamResponseComplete(multiple, [])).toBe(false)
    expect(isExamResponseComplete(multiple, ['A'])).toBe(true)
    expect(isExamResponseComplete(short, '   ')).toBe(false)
    expect(isExamResponseComplete(short, '我的作答')).toBe(true)
  })

  it('keeps answers hidden from scoring until submit and scores only after submission flow', () => {
    const exam = generateDemoExam()
    exam.answers = {
      'demo-ch01-001': { response: 'B', savedAt: '2026-12-25T15:01:00.000Z' },
      'demo-ch01-002': { response: false, savedAt: '2026-12-25T15:01:01.000Z' },
      'demo-ch02-001': { response: ['A', 'B'], savedAt: '2026-12-25T15:01:02.000Z' },
      'demo-ch02-002': {
        response: '我的简答',
        savedAt: '2026-12-25T15:01:03.000Z',
      },
    }
    expect(exam.submittedAt).toBeUndefined()
    const submitted = submitPaperExam(exam, demoBank(), '2026-12-25T15:02:00.000Z')
    expect(submitted.exam.submittedAt).toBe('2026-12-25T15:02:00.000Z')
    expect(exam.submittedAt).toBeUndefined()
    expect(submitted.outcomes).toEqual([
      {
        questionId: 'demo-ch01-001',
        outcome: 'incorrect',
        answeredAt: '2026-12-25T15:01:00.000Z',
      },
      {
        questionId: 'demo-ch02-001',
        outcome: 'incorrect',
        answeredAt: '2026-12-25T15:01:02.000Z',
      },
      {
        questionId: 'demo-ch01-002',
        outcome: 'correct',
        answeredAt: '2026-12-25T15:01:01.000Z',
      },
    ])
    let summary = summarizePaperExam(submitted.exam, demoBank())
    expect(summary).toMatchObject({
      totalQuestions: 4,
      answered: 4,
      unanswered: 0,
      objectiveCorrect: 1,
      objectiveIncorrect: 2,
      pendingSelfAssessment: 1,
      selfKnown: 0,
      selfFuzzy: 0,
      selfUnknown: 0,
      needsReview: 2,
      score: 2,
      totalPoints: 12,
      final: false,
    })

    const assessed = assessPaperShortAnswer(
      submitted.exam,
      demoBank(),
      'demo-ch02-002',
      'known',
      '2026-12-25T15:03:00.000Z',
    )
    expect(assessed.outcome).toEqual({
      questionId: 'demo-ch02-002',
      outcome: 'known',
      answeredAt: '2026-12-25T15:01:03.000Z',
    })
    summary = summarizePaperExam(assessed.exam, demoBank())
    expect(summary).toMatchObject({
      selfKnown: 1,
      pendingSelfAssessment: 0,
      score: 7,
      final: true,
      needsReview: 2,
    })
  })

  it('supports fuzzy/unknown self-assessment at zero points and counts unanswered questions', () => {
    const bank = demoBank()
    const exam = generateDemoExam()
    exam.answers = {
      'demo-ch01-001': { response: 'A', savedAt: '2026-12-25T15:01:00.000Z' },
      'demo-ch02-001': { response: ['A', 'B', 'D'], savedAt: '2026-12-25T15:01:01.000Z' },
      'demo-ch02-002': { response: '有写但不确定', savedAt: '2026-12-25T15:01:02.000Z' },
    }
    const submitted = submitPaperExam(exam, bank, '2026-12-25T15:02:00.000Z')
    expect(submitted.outcomes).toEqual([
      {
        questionId: 'demo-ch01-001',
        outcome: 'correct',
        answeredAt: '2026-12-25T15:01:00.000Z',
      },
      {
        questionId: 'demo-ch02-001',
        outcome: 'correct',
        answeredAt: '2026-12-25T15:01:01.000Z',
      },
    ])
    const assessed = assessPaperShortAnswer(
      submitted.exam,
      bank,
      'demo-ch02-002',
      'fuzzy',
      '2026-12-25T15:03:00.000Z',
    )
    const summary = summarizePaperExam(assessed.exam, bank)
    expect(summary).toMatchObject({
      totalQuestions: 4,
      answered: 3,
      unanswered: 1,
      objectiveCorrect: 2,
      objectiveIncorrect: 0,
      selfFuzzy: 1,
      pendingSelfAssessment: 0,
      needsReview: 1,
      score: 5,
      totalPoints: 12,
      final: true,
    })
  })

  it('rejects re-submission / pre-submit assessment but allows changing self-assessment', () => {
    const exam = generateDemoExam()
    expect(() =>
      assessPaperShortAnswer(exam, demoBank(), 'demo-ch02-002', 'known', NOW),
    ).toThrow('交卷后')
    const submitted = submitPaperExam(exam, demoBank(), '2026-12-25T15:02:00.000Z')
    expect(() => submitPaperExam(submitted.exam, demoBank(), NOW)).toThrow('已经交卷')
    expect(() =>
      assessPaperShortAnswer(submitted.exam, demoBank(), 'demo-ch02-002', 'known', NOW),
    ).toThrow('未作答')

    const withAnswer = generateDemoExam({
      answers: {
        'demo-ch02-002': { response: '答案', savedAt: NOW },
      },
    })
    const submittedWithAnswer = submitPaperExam(withAnswer, demoBank(), NOW).exam
    const assessed = assessPaperShortAnswer(
      submittedWithAnswer,
      demoBank(),
      'demo-ch02-002',
      'unknown',
      NOW,
    ).exam
    const revised = assessPaperShortAnswer(
      assessed,
      demoBank(),
      'demo-ch02-002',
      'known',
      '2026-12-25T15:04:00.000Z',
    )
    expect(revised.exam.answers['demo-ch02-002']).toMatchObject({
      selfAssessment: 'known',
      assessedAt: '2026-12-25T15:04:00.000Z',
    })
    expect(revised.outcome).toMatchObject({ outcome: 'known', questionId: 'demo-ch02-002' })
    expect(assessed.answers['demo-ch02-002']?.selfAssessment).toBe('unknown')
  })

  it('excludes marked-done question ids before drawing and fails atomically if that creates a shortage', () => {
    const blueprint = makeBlueprint([makeSection()])
    const blocked = generatePaperExam(blueprint, demoBank(), {
      examId: 'exam-excluded',
      now: NOW,
      excludedQuestionIds: ['demo-ch01-001'],
    })
    expect(blocked.ok).toBe(false)
    if (blocked.ok) return
    expect(blocked.errors[0]).toMatchObject({
      code: 'SECTION_SHORTAGE',
      sectionId: 'single',
      requiredCount: 1,
      availableCount: 0,
      shortage: 1,
    })

    const allowed = generatePaperExam(blueprint, demoBank(), {
      examId: 'exam-allowed',
      now: NOW,
      excludedQuestionIds: ['demo-ch02-001'],
    })
    expect(allowed.ok).toBe(true)
    if (!allowed.ok) return
    expect(allowed.value.sections[0]?.questionIds).toEqual(['demo-ch01-001'])
  })

  it('produces deterministic random numbers from the seed helper', () => {
    const first = createSeededRandom(123)
    const second = createSeededRandom(123)
    expect([first(), first(), first()]).toEqual([second(), second(), second()])
  })

  it('shuffles stored choice-option orders deterministically when the blueprint enables it', () => {
    const blueprint: PaperBlueprint = {
      ...demoBlueprint(),
      seed: 20261227,
      shuffleOptions: true,
    }
    const first = generatePaperExam(blueprint, demoBank(), {
      examId: 'exam-shuffle-options',
      now: NOW,
    })
    const second = generatePaperExam(blueprint, demoBank(), {
      examId: 'exam-shuffle-options',
      now: NOW,
    })
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(first.value.optionOrders).toBeDefined()
    expect(Object.keys(first.value.optionOrders ?? {}).sort()).toEqual([
      'demo-ch01-001',
      'demo-ch02-001',
    ])
    expect(first.value.optionOrders).toEqual(second.value.optionOrders)
    expect(first.value.optionOrders?.['demo-ch01-001']).not.toEqual(['A', 'B', 'C', 'D'])
    expect([...(first.value.optionOrders?.['demo-ch02-001'] ?? [])].sort()).toEqual(
      ['A', 'B', 'C', 'D'],
    )
    expect(first.value.blueprint.shuffleOptions).toBe(true)

    const disabled = generatePaperExam(
      { ...demoBlueprint(), seed: 20261227 },
      demoBank(),
      { examId: 'exam-no-shuffle-options', now: NOW },
    )
    expect(disabled.ok).toBe(true)
    if (disabled.ok) expect(disabled.value.optionOrders).toBeUndefined()
  })

  it('treats fill_blank as a distinct self-assessed question in paper blueprints and exams', () => {
    const validated = validateBank(cloneDemoV2Bank())
    if (!validated.ok) throw new Error(JSON.stringify(validated.errors))
    const bank = validated.value
    const blueprint = makeBlueprint([
      makeSection({
        id: 'fill',
        name: '一、填空题',
        type: 'fill_blank',
        count: 1,
        pointsPerQuestion: 5,
      }),
    ])
    const generated = generatePaperExam(blueprint, bank, { examId: 'exam-fill', now: NOW })
    expect(generated.ok).toBe(true)
    if (!generated.ok) return
    expect(generated.value.sections[0]?.type).toBe('fill_blank')
    expect(generated.value.sections[0]?.questionIds).toEqual(['demo-ch02-003'])

    const question = bank.questions.find((item) => item.id === 'demo-ch02-003')
    if (question === undefined) throw new Error('Missing demo fill-blank question.')
    expect(isExamResponseComplete(question, '等价类')).toBe(true)
    expect(isExamResponseComplete(question, '   ')).toBe(false)

    const answered: PaperExam = {
      ...generated.value,
      answers: {
        'demo-ch02-003': { response: '等价类', savedAt: NOW },
      },
    }
    const submitted = submitPaperExam(answered, bank, NOW).exam
    expect(submitPaperExam(answered, bank, NOW).outcomes).toEqual([])
    expect(summarizePaperExam(submitted, bank)).toMatchObject({
      objectiveCorrect: 0,
      objectiveIncorrect: 0,
      selfKnown: 0,
      pendingSelfAssessment: 1,
      totalPoints: 5,
      final: false,
    })

    const assessed = assessPaperShortAnswer(submitted, bank, 'demo-ch02-003', 'known', NOW).exam
    expect(summarizePaperExam(assessed, bank)).toMatchObject({
      objectiveCorrect: 0,
      selfKnown: 1,
      pendingSelfAssessment: 0,
      score: 5,
      totalPoints: 5,
      final: true,
    })
  })
})
