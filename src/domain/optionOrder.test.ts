import { describe, expect, it } from 'vitest'
import { cloneDemoV2Bank } from '../test/demoFixture'
import { validateBank } from './validateBank'
import {
  buildChoiceOptionOrders,
  correctChoiceDisplayMarks,
  optionDisplayLabel,
  optionDisplayMark,
  orderOptionsByIds,
  shuffleOptionIds,
} from './optionOrder'

describe('choice option shuffle', () => {
  it('returns a permutation, never mutates the input and always changes an unchanged draw', () => {
    const original = ['A', 'B', 'C', 'D']
    const shuffled = shuffleOptionIds(original, () => 0.999999)
    expect(original).toEqual(['A', 'B', 'C', 'D'])
    expect(shuffled).not.toEqual(original)
    expect([...shuffled].sort()).toEqual([...original].sort())
    expect(shuffleOptionIds(['A'], () => 0)).toEqual(['A'])
    expect(shuffleOptionIds([], () => 0)).toEqual([])
    expect(shuffleOptionIds(original, () => 0)).toEqual(shuffleOptionIds(original, () => 0))
  })

  it('builds orders only for single-choice and multiple-choice questions', () => {
    const validated = validateBank(cloneDemoV2Bank())
    if (!validated.ok) throw new Error(JSON.stringify(validated.errors))
    const orders = buildChoiceOptionOrders(validated.value.questions, () => 0.999999)
    const expectedIds = validated.value.questions
      .filter(
        (question) =>
          question.type === 'single_choice' || question.type === 'multiple_choice',
      )
      .map((question) => question.id)
      .sort()
    expect(Object.keys(orders).sort()).toEqual(expectedIds)
    for (const [questionId, order] of Object.entries(orders)) {
      const question = validated.value.questions.find((item) => item.id === questionId)
      if (
        question?.type !== 'single_choice' &&
        question?.type !== 'multiple_choice'
      ) {
        throw new Error(`Unexpected shuffled type for ${questionId}`)
      }
      expect(order).not.toEqual(question.options.map((option) => option.id))
      expect([...order].sort()).toEqual(
        question.options.map((option) => option.id).sort(),
      )
    }
  })

  it('applies saved orders defensively and appends unknown new options', () => {
    const options = [{ id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }]
    expect(orderOptionsByIds(options, ['C', 'A']).map((item) => item.id)).toEqual([
      'C',
      'A',
      'B',
      'D',
    ])
    expect(
      orderOptionsByIds(options, ['C', 'X', 'C', 'A']).map((item) => item.id),
    ).toEqual(['C', 'A', 'B', 'D'])
    expect(orderOptionsByIds(options, undefined).map((item) => item.id)).toEqual([
      'A',
      'B',
      'C',
      'D',
    ])
    expect(options.map((item) => item.id)).toEqual(['A', 'B', 'C', 'D'])
  })

  it('relabels displayed choices by shuffled position while keeping original option ids', () => {
    const validated = validateBank(cloneDemoV2Bank())
    if (!validated.ok) throw new Error(JSON.stringify(validated.errors))
    const single = validated.value.questions.find(
      (question) => question.id === 'demo-ch01-001',
    )
    const multiple = validated.value.questions.find(
      (question) => question.id === 'demo-ch02-001',
    )
    if (single?.type !== 'single_choice' || multiple?.type !== 'multiple_choice') {
      throw new Error('Missing demo choice questions.')
    }
    const singleOrder = ['C', 'A', 'B', 'D']
    expect(optionDisplayMark(single, 'A', singleOrder)).toBe('B')
    expect(optionDisplayMark(single, 'C', singleOrder)).toBe('A')
    expect(optionDisplayMark(single, 'A')).toBe('A')
    expect(correctChoiceDisplayMarks(single, singleOrder)).toEqual(['B'])
    expect(correctChoiceDisplayMarks(single)).toEqual(['A'])

    const multipleOrder = ['B', 'D', 'C', 'A']
    expect(correctChoiceDisplayMarks(multiple, multipleOrder)).toEqual(['A', 'B', 'D'])
    expect(correctChoiceDisplayMarks(multiple)).toEqual(['A', 'B', 'D'])
    expect(optionDisplayLabel(0)).toBe('A')
    expect(optionDisplayLabel(25)).toBe('Z')
  })
})
