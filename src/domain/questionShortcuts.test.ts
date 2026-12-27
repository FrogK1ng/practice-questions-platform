import { describe, expect, it } from 'vitest'
import type { Bank, Question } from './bank'
import { validateBank } from './validateBank'
import { cloneDemoBank } from '../test/demoFixture'
import {
  optionForShortcutAction,
  selfAssessmentForShortcutAction,
  selfAssessmentShortcutAction,
  trueFalseForShortcutAction,
} from './questionShortcuts'

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function demoQuestion(id: string): Question {
  const question = demoBank().questions.find((item) => item.id === id)
  if (question === undefined) throw new Error('Missing demo question.')
  return question
}

describe('question shortcut mapping', () => {
  it('maps A–D to option ids by letter or by position', () => {
    const single = demoQuestion('demo-ch01-001')
    expect(optionForShortcutAction(single, 'optionA')).toBe('A')
    expect(optionForShortcutAction(single, 'optionD')).toBe('D')

    const multiple = demoQuestion('demo-ch02-001')
    expect(optionForShortcutAction(multiple, 'optionB')).toBe('B')

    const reordered = structuredClone(multiple)
    if (reordered.type !== 'multiple_choice') throw new Error('Expected multiple choice.')
    reordered.options = [
      { id: 'one', text: 'one' },
      { id: 'two', text: 'two' },
      { id: 'three', text: 'three' },
      { id: 'four', text: 'four' },
    ]
    expect(optionForShortcutAction(reordered, 'optionA')).toBe('one')
    expect(optionForShortcutAction(reordered, 'optionD')).toBe('four')

    const shuffled = ['C', 'A', 'B', 'D']
    expect(optionForShortcutAction(single, 'optionA', shuffled)).toBe('C')
    expect(optionForShortcutAction(single, 'optionB', shuffled)).toBe('A')
    expect(optionForShortcutAction(single, 'optionD', shuffled)).toBe('D')
    expect(optionForShortcutAction(multiple, 'optionA', shuffled)).toBe('C')
  })

  it('does not map choice or true/false actions to the wrong question type', () => {
    expect(optionForShortcutAction(demoQuestion('demo-ch01-002'), 'optionA')).toBeUndefined()
    expect(optionForShortcutAction(demoQuestion('demo-ch02-002'), 'optionA')).toBeUndefined()
    expect(trueFalseForShortcutAction('trueAnswer')).toBe(true)
    expect(trueFalseForShortcutAction('falseAnswer')).toBe(false)
  })

  it('maps self-assessment shortcuts to their grades in both directions', () => {
    expect(selfAssessmentForShortcutAction('selfKnown')).toBe('known')
    expect(selfAssessmentForShortcutAction('selfFuzzy')).toBe('fuzzy')
    expect(selfAssessmentForShortcutAction('selfUnknown')).toBe('unknown')
    expect(selfAssessmentShortcutAction('known')).toBe('selfKnown')
    expect(selfAssessmentShortcutAction('fuzzy')).toBe('selfFuzzy')
    expect(selfAssessmentShortcutAction('unknown')).toBe('selfUnknown')
  })
})
