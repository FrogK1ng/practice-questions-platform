import { describe, expect, it } from 'vitest'
import { validateBank } from '../domain/validateBank'
import { buildImportGuidePrompt } from './importGuidePrompt'

describe('AI import guide prompt', () => {
  it('contains complete v2 requirements and an embedded valid five-type example', () => {
    const prompt = buildImportGuidePrompt()
    expect(prompt).toContain('只输出 JSON 对象本身')
    expect(prompt).toContain('schemaVersion 为整数 2')
    expect(prompt).toContain('single_choice')
    expect(prompt).toContain('multiple_choice')
    expect(prompt).toContain('true_false')
    expect(prompt).toContain('fill_blank')
    expect(prompt).toContain('short_answer')
    expect(prompt).toContain('所有未知字段都会被校验拒绝')

    const start = prompt.indexOf('```json\n')
    const end = prompt.lastIndexOf('\n```')
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    const parsed = validateBank(JSON.parse(prompt.slice(start + 8, end)))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value.schemaVersion).toBe(2)
    expect(parsed.value.questions).toHaveLength(5)
    expect(new Set(parsed.value.questions.map((question) => question.type)).size).toBe(5)
  })
})
