import { describe, expect, it } from 'vitest'
import { summarizeBank } from './bank'
import { validateBank, type ValidationIssue } from './validateBank'
import { cloneDemoBank, cloneDemoV2Bank } from '../test/demoFixture'

function expectIssue(
  errors: ValidationIssue[],
  expected: Partial<ValidationIssue>,
): void {
  expect(errors).toEqual(
    expect.arrayContaining([expect.objectContaining(expected)]),
  )
}

describe('validateBank', () => {
  it('accepts the public demo bank and produces its summary', () => {
    const result = validateBank(cloneDemoBank())

    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(summarizeBank(result.value)).toEqual({
      subjectId: 'demo-software-testing',
      subjectName: '软件测试基础（格式示例）',
      chapterCount: 2,
      knowledgePointCount: 3,
      questionCount: 4,
      byType: {
        single_choice: 1,
        multiple_choice: 1,
        true_false: 1,
        fill_blank: 0,
        short_answer: 1,
      },
    })
    expect(result.value.knowledgePoints).toHaveLength(3)
  })

  it('defaults omitted optional arrays', () => {
    const input = cloneDemoBank()
    delete input.knowledgePoints
    for (const question of input.questions) {
      delete question.knowledgePointIds
      delete question.tags
    }

    const result = validateBank(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.value.knowledgePoints).toEqual([])
    expect(result.value.questions.every((question) => question.knowledgePointIds.length === 0)).toBe(true)
  })

  it('reports all missing top-level fields with their paths', () => {
    const result = validateBank({})
    expect(result.ok).toBe(false)
    if (result.ok) return

    for (const path of [
      '$.schemaVersion',
      '$.format',
      '$.subject',
      '$.chapters',
      '$.questions',
    ]) {
      expectIssue(result.errors, { path })
    }
    expect(result.errors.some((issue) => issue.path === '$.knowledgePoints')).toBe(false)
  })

  it('rejects unknown fields at nested levels and includes the question id', () => {
    const input = cloneDemoBank()
    input.questions[0].anwser = 'A'
    input.questions[0].options[0].colour = 'green'
    input.subject.extra = true

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'UNKNOWN_FIELD',
      path: '$.questions[0].anwser',
      questionId: 'demo-ch01-001',
    })
    expectIssue(result.errors, {
      code: 'UNKNOWN_FIELD',
      path: '$.questions[0].options[0].colour',
      questionId: 'demo-ch01-001',
    })
    expectIssue(result.errors, { code: 'UNKNOWN_FIELD', path: '$.subject.extra' })
  })

  it('rejects a newer schema version with an update-app message', () => {
    const input = cloneDemoBank()
    input.schemaVersion = 3
    input.futureField = true

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      path: '$.schemaVersion',
    })
    expect(result.errors[0]?.message).toContain('更新应用')
  })

  it('accepts schema-v2 fill-blank questions and rejects them in v1 files', () => {
    const result = validateBank(cloneDemoV2Bank())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.schemaVersion).toBe(2)
    expect(summarizeBank(result.value)).toMatchObject({
      questionCount: 5,
      byType: {
        single_choice: 1,
        multiple_choice: 1,
        true_false: 1,
        fill_blank: 1,
        short_answer: 1,
      },
    })
    expect(result.value.questions.find((question) => question.id === 'demo-ch02-003')).toEqual(
      expect.objectContaining({
        type: 'fill_blank',
        answer: '等价类',
      }),
    )

    const fillInV1 = cloneDemoBank()
    fillInV1.questions.push(cloneDemoV2Bank().questions[4])
    const rejected = validateBank(fillInV1)
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) {
      expectIssue(rejected.errors, {
        code: 'INVALID_QUESTION_TYPE',
        path: '$.questions[4].type',
        questionId: 'demo-ch02-003',
      })
    }

    const emptyFillAnswer = cloneDemoV2Bank()
    emptyFillAnswer.questions[4].answer = '   '
    const emptyResult = validateBank(emptyFillAnswer)
    expect(emptyResult.ok).toBe(false)
    if (!emptyResult.ok) {
      expectIssue(emptyResult.errors, {
        code: 'EMPTY_VALUE',
        path: '$.questions[4].answer',
        questionId: 'demo-ch02-003',
      })
    }
  })

  it('rejects a wrong format and invalid id format', () => {
    const input = cloneDemoBank()
    input.format = 'something-else'
    input.subject.id = 'bad id!'

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, { code: 'INVALID_FORMAT', path: '$.format' })
    expectIssue(result.errors, { code: 'INVALID_ID', path: '$.subject.id' })
  })

  it('keeps chapter and knowledge-point ids in one shared namespace', () => {
    const input = cloneDemoBank()
    input.knowledgePoints[0].id = 'ch01'

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'DUPLICATE_ID',
      path: '$.knowledgePoints[0].id',
    })
  })

  it('rejects duplicate chapter, knowledge-point and question ids', () => {
    const input = cloneDemoBank()
    input.chapters[1].id = 'ch01'
    input.knowledgePoints[1].id = 'kp-verification'
    input.questions[1].id = 'demo-ch01-001'

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, { code: 'DUPLICATE_ID', path: '$.chapters[1].id' })
    expectIssue(result.errors, {
      code: 'DUPLICATE_ID',
      path: '$.knowledgePoints[1].id',
    })
    expectIssue(result.errors, {
      code: 'DUPLICATE_ID',
      path: '$.questions[1].id',
      questionId: 'demo-ch01-001',
    })
  })

  it('reports dangling chapter and knowledge-point references', () => {
    const input = cloneDemoBank()
    input.questions[0].chapterId = 'missing-chapter'
    input.questions[1].knowledgePointIds = ['missing-kp']
    input.knowledgePoints[0].chapterId = 'missing-chapter'

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'UNKNOWN_REFERENCE',
      path: '$.questions[0].chapterId',
      questionId: 'demo-ch01-001',
    })
    expectIssue(result.errors, {
      code: 'UNKNOWN_REFERENCE',
      path: '$.questions[1].knowledgePointIds[0]',
      questionId: 'demo-ch01-002',
    })
    expectIssue(result.errors, {
      code: 'UNKNOWN_REFERENCE',
      path: '$.knowledgePoints[0].chapterId',
    })
  })

  it('rejects a knowledge point that belongs to another chapter', () => {
    const input = cloneDemoBank()
    input.questions[0].knowledgePointIds = ['kp-blackbox']

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'KNOWLEDGE_POINT_CHAPTER_MISMATCH',
      path: '$.questions[0].knowledgePointIds[0]',
      questionId: 'demo-ch01-001',
    })
  })

  it('requires at least two options with unique ids and non-empty text', () => {
    const oneOption = cloneDemoBank()
    oneOption.questions[0].options = [oneOption.questions[0].options[0]]
    const oneOptionResult = validateBank(oneOption)
    expect(oneOptionResult.ok).toBe(false)
    if (!oneOptionResult.ok) {
      expectIssue(oneOptionResult.errors, {
        code: 'TOO_FEW_OPTIONS',
        path: '$.questions[0].options',
      })
    }

    const duplicate = cloneDemoBank()
    duplicate.questions[0].options[1].id = 'A'
    duplicate.questions[0].options[1].text = '   '
    const duplicateResult = validateBank(duplicate)
    expect(duplicateResult.ok).toBe(false)
    if (!duplicateResult.ok) {
      expectIssue(duplicateResult.errors, {
        code: 'DUPLICATE_OPTION_ID',
        path: '$.questions[0].options[1].id',
      })
      expectIssue(duplicateResult.errors, {
        code: 'EMPTY_VALUE',
        path: '$.questions[0].options[1].text',
      })
    }
  })

  it('rejects options on true/false and short-answer questions', () => {
    const input = cloneDemoBank()
    input.questions[1].options = [{ id: 'A', text: '错' }]

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'UNEXPECTED_FIELD',
      path: '$.questions[1].options',
      questionId: 'demo-ch01-002',
    })
  })

  it('checks single-choice answers against option ids', () => {
    const input = cloneDemoBank()
    input.questions[0].answer = 'E'

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'UNKNOWN_OPTION',
      path: '$.questions[0].answer',
      questionId: 'demo-ch01-001',
    })
    expect(result.errors.find((issue) => issue.path === '$.questions[0].answer')?.message).toContain('E')
  })

  it('requires multiple-choice answers to be non-empty, unique and valid option ids', () => {
    const input = cloneDemoBank()
    input.questions[2].answer = ['A', 'A', 'Z']

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'DUPLICATE_ANSWER',
      path: '$.questions[2].answer[1]',
      questionId: 'demo-ch02-001',
    })
    expectIssue(result.errors, {
      code: 'UNKNOWN_OPTION',
      path: '$.questions[2].answer[2]',
      questionId: 'demo-ch02-001',
    })

    const wrongShape = cloneDemoBank()
    wrongShape.questions[2].answer = 'A'
    const wrongShapeResult = validateBank(wrongShape)
    expect(wrongShapeResult.ok).toBe(false)
    if (!wrongShapeResult.ok) {
      expectIssue(wrongShapeResult.errors, {
        code: 'INVALID_ANSWER_TYPE',
        path: '$.questions[2].answer',
      })
    }
  })

  it('checks true/false, short-answer, difficulty, order and tags types', () => {
    const input = cloneDemoBank()
    input.questions[1].answer = 'false'
    input.questions[3].answer = '   '
    input.questions[0].order = -1
    input.questions[0].difficulty = 6
    input.questions[0].tags = ['ok', 7]

    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (result.ok) return

    expectIssue(result.errors, {
      code: 'INVALID_ANSWER_TYPE',
      path: '$.questions[1].answer',
      questionId: 'demo-ch01-002',
    })
    expectIssue(result.errors, {
      code: 'EMPTY_VALUE',
      path: '$.questions[3].answer',
      questionId: 'demo-ch02-002',
    })
    expectIssue(result.errors, { code: 'INVALID_ORDER', path: '$.questions[0].order' })
    expectIssue(result.errors, { code: 'INVALID_DIFFICULTY', path: '$.questions[0].difficulty' })
    expectIssue(result.errors, { code: 'INVALID_TYPE', path: '$.questions[0].tags[1]' })
  })

  it('rejects empty chapters, empty questions and non-object roots', () => {
    const input = cloneDemoBank()
    input.chapters = []
    input.questions = []
    const result = validateBank(input)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expectIssue(result.errors, { code: 'EMPTY_ARRAY', path: '$.chapters' })
      expectIssue(result.errors, { code: 'EMPTY_ARRAY', path: '$.questions' })
    }

    const rootResult = validateBank([])
    expect(rootResult.ok).toBe(false)
    if (!rootResult.ok) {
      expect(rootResult.errors[0]).toMatchObject({ code: 'INVALID_ROOT', path: '$' })
    }
  })
})
