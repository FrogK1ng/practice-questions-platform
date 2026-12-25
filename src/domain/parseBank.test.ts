import { describe, expect, it } from 'vitest'
import { parseBankBytes, parseBankText } from './parseBank'
import { cloneDemoBank } from '../test/demoFixture'

describe('parseBankText', () => {
  it('accepts a leading UTF-8 BOM before valid JSON', () => {
    const result = parseBankText('\uFEFF' + JSON.stringify(cloneDemoBank()))

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.questions).toHaveLength(4)
    }
  })

  it('reports a JSON syntax error with a line and column', () => {
    const result = parseBankText('{\n  "format": "practice-questions-bank",\n}')

    expect(result.ok).toBe(false)
    if (result.ok) return

    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({
      code: 'INVALID_JSON',
      path: '$',
      line: 3,
    })
    expect(result.errors[0]?.column).toBeGreaterThanOrEqual(1)
    expect(result.errors[0]?.message).toContain('第 3 行')
  })

  it('runs schema validation after parsing', () => {
    const input = cloneDemoBank()
    input.questions[0].answer = 'E'
    const result = parseBankText(JSON.stringify(input))

    expect(result.ok).toBe(false)
    if (result.ok) return

    expect(result.errors[0]).toMatchObject({
      code: 'UNKNOWN_OPTION',
      path: '$.questions[0].answer',
      questionId: 'demo-ch01-001',
    })
  })
})

describe('parseBankBytes', () => {
  it('decodes strict UTF-8 and validates Chinese text', () => {
    const bytes = new TextEncoder().encode(JSON.stringify(cloneDemoBank()))
    const result = parseBankBytes(bytes)

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.subject.name).toBe('软件测试基础（格式示例）')
    }
  })

  it('rejects bytes that are not valid UTF-8', () => {
    const result = parseBankBytes(new Uint8Array([0x7b, 0xff, 0x7d]))

    expect(result.ok).toBe(false)
    if (result.ok) return

    expect(result.errors).toEqual([
      expect.objectContaining({ code: 'INVALID_UTF8', path: '$' }),
    ])
  })
})
