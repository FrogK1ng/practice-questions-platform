import { describe, expect, it } from 'vitest'
import type { Bank } from './bank'
import { validateBank } from './validateBank'
import { diffBanks } from './bankDiff'
import { cloneDemoBank } from '../test/demoFixture'

function demoBank(): Bank {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) {
    throw new Error('The demo fixture must validate.')
  }
  return result.value
}

describe('diffBanks', () => {
  it('reports no changes for identical content', () => {
    const bank = demoBank()
    expect(diffBanks(bank, structuredClone(bank))).toEqual({
      added: 0,
      removed: 0,
      modified: 0,
      unchanged: 4,
      byType: [
        { type: 'single_choice', before: 1, after: 1 },
        { type: 'multiple_choice', before: 1, after: 1 },
        { type: 'true_false', before: 1, after: 1 },
        { type: 'fill_blank', before: 0, after: 0 },
        { type: 'short_answer', before: 1, after: 1 },
      ],
      hasAnyChange: false,
    })
  })

  it('matches by stable id and reports added, removed and modified questions', () => {
    const before = demoBank()
    const input = cloneDemoBank()
    input.subject.name = '更新后的科目名'
    input.questions[3].explanation = '修改后的解析'
    const added = structuredClone(input.questions[0])
    added.id = 'demo-ch01-003'
    added.order = 30
    added.stem = '新增的单选题'
    input.questions.push(added)
    input.questions = input.questions.filter(
      (question: { type: string }) => question.type !== 'true_false',
    )
    const validated = validateBank(input)
    if (!validated.ok) {
      throw new Error(JSON.stringify(validated.errors))
    }

    const diff = diffBanks(before, validated.value)
    expect(diff.added).toBe(1)
    expect(diff.removed).toBe(1)
    expect(diff.modified).toBe(1)
    expect(diff.unchanged).toBe(2)
    expect(diff.hasAnyChange).toBe(true)
    expect(diff.byType).toEqual([
      { type: 'single_choice', before: 1, after: 2 },
      { type: 'multiple_choice', before: 1, after: 1 },
      { type: 'true_false', before: 1, after: 0 },
      { type: 'fill_blank', before: 0, after: 0 },
      { type: 'short_answer', before: 1, after: 1 },
    ])
  })

  it('does not treat array reordering as added or removed questions', () => {
    const before = demoBank()
    const after = structuredClone(before)
    after.questions.reverse()

    const diff = diffBanks(before, after)
    expect(diff.added).toBe(0)
    expect(diff.removed).toBe(0)
    expect(diff.modified).toBe(0)
    expect(diff.unchanged).toBe(4)
    expect(diff.hasAnyChange).toBe(true)
  })
})
