import { describe, expect, it } from 'vitest'
import demoPaper from '../../docs/examples/demo-paper.json'
import { cloneDemoBank } from '../test/demoFixture'
import {
  PAPER_BLUEPRINT_SCHEMA_VERSION,
  parsePaperBlueprintBytes,
  parsePaperBlueprintText,
  validatePaperBlueprint,
  validatePaperBlueprintReferences,
  type PaperBlueprint,
} from './blueprint'
import { validateBank } from './validateBank'

function rawBlueprint(): any {
  return structuredClone(demoPaper)
}

function validBlueprint(): PaperBlueprint {
  const result = validatePaperBlueprint(rawBlueprint())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function demoBank() {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

describe('paper blueprint validation', () => {
  it('accepts the public example blueprint', () => {
    const result = validatePaperBlueprint(rawBlueprint())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.schemaVersion).toBe(PAPER_BLUEPRINT_SCHEMA_VERSION)
    expect(result.value.title).toBe('软件测试基础·示例小测')
    expect(result.value.bankId).toBe('demo-software-testing')
    expect(result.value.timeLimitMinutes).toBe(20)
    expect(result.value.seed).toBe(20261225)
    expect(result.value.sections).toHaveLength(4)
    expect(result.value.sections.map((section) => section.type)).toEqual([
      'single_choice',
      'multiple_choice',
      'true_false',
      'short_answer',
    ])
    expect(result.value.sections[1]?.order).toBe('random')
  })

  it('rejects unknown fields, including forbidden question or total fields', () => {
    const withTotal = { ...rawBlueprint(), totalPoints: 12 }
    const totalResult = validatePaperBlueprint(withTotal)
    expect(totalResult.ok).toBe(false)
    if (!totalResult.ok) {
      expect(totalResult.errors.some((error) => error.path === '$.totalPoints')).toBe(true)
    }

    const withQuestions = { ...rawBlueprint(), questions: ['demo-ch01-001'] }
    const questionsResult = validatePaperBlueprint(withQuestions)
    expect(questionsResult.ok).toBe(false)

    const withSectionExtra = rawBlueprint()
    withSectionExtra.sections[0].questionIds = ['demo-ch01-001']
    const sectionResult = validatePaperBlueprint(withSectionExtra)
    expect(sectionResult.ok).toBe(false)
    if (!sectionResult.ok) {
      expect(sectionResult.errors[0]).toMatchObject({
        code: 'UNKNOWN_FIELD',
        path: '$.sections[0].questionIds',
        sectionId: 'single',
      })
    }
  })

  it('reports structural errors with paths and section ids', () => {
    const value = rawBlueprint()
    value.schemaVersion = 2
    value.title = '   '
    value.timeLimitMinutes = 0
    value.seed = 1.5
    value.sections = []
    const result = validatePaperBlueprint(value)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.map((error) => error.code)).toEqual(
      expect.arrayContaining([
        'UNSUPPORTED_VERSION',
        'EMPTY_VALUE',
        'INVALID_TIME_LIMIT',
        'INVALID_SEED',
        'EMPTY_ARRAY',
      ]),
    )
    expect(result.errors.find((error) => error.code === 'UNSUPPORTED_VERSION')?.path).toBe(
      '$.schemaVersion',
    )
  })

  it('rejects invalid sections, points, ranges and duplicate ids', () => {
    const value = rawBlueprint()
    value.sections[0].id = 'same-id'
    value.sections[1].id = 'same-id'
    value.sections[1].type = 'essay'
    value.sections[1].count = 0
    value.sections[1].pointsPerQuestion = 1.234
    value.sections[1].order = 'zigzag'
    value.sections[2].filters.difficulty = { min: 4, max: 2 }
    value.sections[2].filters.chapterIds = 'ch01'
    const result = validatePaperBlueprint(value)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'DUPLICATE_ID', sectionId: 'same-id' }),
        expect.objectContaining({ code: 'INVALID_TYPE', path: '$.sections[1].type' }),
        expect.objectContaining({ code: 'INVALID_COUNT', path: '$.sections[1].count' }),
        expect.objectContaining({ code: 'INVALID_POINTS', path: '$.sections[1].pointsPerQuestion' }),
        expect.objectContaining({ code: 'INVALID_ORDER', path: '$.sections[1].order' }),
        expect.objectContaining({ code: 'INVALID_RANGE', path: '$.sections[2].filters.difficulty' }),
        expect.objectContaining({ code: 'INVALID_TYPE', path: '$.sections[2].filters.chapterIds' }),
      ]),
    )
  })

  it('requires complete difficulty bounds and validates filter values', () => {
    const value = rawBlueprint()
    value.sections[0].filters.difficulty = { min: 1 }
    value.sections[0].filters.knowledgePointIds = ['kp-verification', 'bad id']
    value.sections[0].filters.extra = true
    const result = validatePaperBlueprint(value)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'REQUIRED', path: '$.sections[0].filters.difficulty.max' }),
        expect.objectContaining({ code: 'INVALID_ID', path: '$.sections[0].filters.knowledgePointIds[1]' }),
        expect.objectContaining({ code: 'UNKNOWN_FIELD', path: '$.sections[0].filters.extra' }),
      ]),
    )
  })

  it('checks chapter and knowledge-point references against the bank', () => {
    const bank = demoBank()
    expect(validatePaperBlueprintReferences(validBlueprint(), bank)).toEqual([])

    const mismatch = validatePaperBlueprintReferences(
      { ...validBlueprint(), bankId: 'another-bank' },
      bank,
    )
    expect(mismatch[0]).toMatchObject({
      code: 'BANK_MISMATCH',
      path: '$.bankId',
    })

    const value = rawBlueprint()
    value.sections[0].filters.chapterIds = ['missing-chapter']
    value.sections[1].filters.knowledgePointIds = ['missing-kp']
    const validated = validatePaperBlueprint(value)
    if (!validated.ok) throw new Error(JSON.stringify(validated.errors))
    const errors = validatePaperBlueprintReferences(validated.value, bank)
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'UNRESOLVED_REFERENCE',
          path: '$.sections[0].filters.chapterIds[0]',
          sectionId: 'single',
        }),
        expect.objectContaining({
          code: 'UNRESOLVED_REFERENCE',
          path: '$.sections[1].filters.knowledgePointIds[0]',
          sectionId: 'multiple',
        }),
      ]),
    )
  })

  it('parses text and strict UTF-8 bytes with positioned JSON errors', () => {
    const text = JSON.stringify(rawBlueprint(), null, 2)
    expect(parsePaperBlueprintText('\ufeff' + text).ok).toBe(true)
    expect(parsePaperBlueprintBytes(new TextEncoder().encode(text)).ok).toBe(true)

    const syntax = parsePaperBlueprintText('{\n  "schemaVersion": 1,\n}')
    expect(syntax.ok).toBe(false)
    if (!syntax.ok) {
      const issue = syntax.errors[0]
      expect(issue?.code).toBe('INVALID_JSON')
      expect(issue?.line).toBeGreaterThan(0)
      expect(issue?.column).toBeGreaterThan(0)
    }

    const invalidUtf8 = parsePaperBlueprintBytes(new Uint8Array([0xff, 0xfe]))
    expect(invalidUtf8.ok).toBe(false)
    if (!invalidUtf8.ok) expect(invalidUtf8.errors[0]?.code).toBe('INVALID_UTF8')
  })

  it('accepts the optional shuffleOptions boolean and rejects other types', () => {
    const enabled = { ...rawBlueprint(), shuffleOptions: true }
    const valid = validatePaperBlueprint(enabled)
    expect(valid.ok).toBe(true)
    if (valid.ok) expect(valid.value.shuffleOptions).toBe(true)

    const invalid = validatePaperBlueprint({ ...rawBlueprint(), shuffleOptions: 'yes' })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'INVALID_TYPE',
            path: '$.shuffleOptions',
          }),
        ]),
      )
    }
  })
})
