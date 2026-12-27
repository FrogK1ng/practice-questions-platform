import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import demoPaper from '../docs/examples/demo-paper.json'
import { cloneDemoBank, cloneDemoV2Bank } from './test/demoFixture'
import { BANK_DB_NAME, listStoredBanks } from './storage/bankRepository'
import {
  listLearningRecords,
  listPracticeSessions,
} from './storage/practiceRepository'
import {
  listPaperBlueprints,
  listPaperExams,
} from './storage/paperRepository'
import { listQuestionMarks, setQuestionMark } from './storage/questionMarkRepository'
import { loadSettings, saveSettings } from './storage/settingsRepository'
import {
  emptyShortcutBindings,
  type KeyShortcut,
  type ShortcutBindings,
} from './domain/keyboard'
import { RELEASES } from './data/releases'

function deleteBankDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(BANK_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database deletion was blocked.'))
  })
}

function jsonFile(fileName: string, value: unknown): File {
  return new File([JSON.stringify(value, null, 2)], fileName, {
    type: 'application/json',
  })
}

function normalizedText(element: HTMLElement): string {
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function statValue(scope: HTMLElement, label: string): string | null {
  const term = within(scope).getByText(label)
  return term.parentElement?.querySelector('dd')?.textContent ?? null
}

async function importFile(
  user: ReturnType<typeof userEvent.setup>,
  file: File,
): Promise<void> {
  const input = screen.getByLabelText('题库 JSON 文件') as HTMLInputElement
  await user.upload(input, file)
  await user.click(screen.getByRole('button', { name: '校验并导入' }))
}

async function findSavedCard(name: string): Promise<HTMLElement> {
  const library = screen.getByRole('region', { name: '本地题库' })
  return within(library).findByRole('article', { name })
}

function shortcut(
  key: string,
  modifiers: Partial<Pick<KeyShortcut, 'ctrl' | 'alt' | 'shift' | 'meta'>> = {},
): KeyShortcut {
  return {
    key,
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
    ...modifiers,
  }
}

function allAnswerShortcuts(): ShortcutBindings {
  return {
    ...emptyShortcutBindings(),
    nextQuestion: shortcut('Space'),
    submitAnswer: shortcut('Enter', { ctrl: true }),
    optionA: shortcut('a'),
    optionB: shortcut('b'),
    optionC: shortcut('c'),
    optionD: shortcut('d'),
    trueAnswer: shortcut('t'),
    falseAnswer: shortcut('f'),
    selfKnown: shortcut('j'),
    selfFuzzy: shortcut('k'),
    selfUnknown: shortcut('l'),
  }
}

describe('App import flow', () => {
  beforeEach(async () => {
    await deleteBankDatabase()
  })

  it('imports the demo bank, shows counts and restores it after a reload', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)

    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))

    const result = await screen.findByRole('region', {
      name: '导入成功，题库已保存',
    })
    const resultText = normalizedText(result)
    expect(resultText).toContain('软件测试基础（格式示例）')
    expect(resultText).toContain('demo-software-testing')
    expect(statValue(result, '章节')).toBe('2')
    expect(statValue(result, '知识点')).toBe('3')
    expect(statValue(result, '题目')).toBe('4')
    expect(statValue(result, '单选题')).toBe('1道')
    expect(statValue(result, '多选题')).toBe('1道')
    expect(statValue(result, '判断题')).toBe('1道')
    expect(statValue(result, '简答题')).toBe('1道')

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    expect(statValue(savedCard, '章节')).toBe('2')
    expect(statValue(savedCard, '单选题')).toBe('1道')

    view.unmount()
    render(<App />)

    const cardAfterReload = await findSavedCard('软件测试基础（格式示例）')
    expect(statValue(cardAfterReload, '知识点')).toBe('3')
    expect(statValue(cardAfterReload, '多选题')).toBe('1道')
    expect(screen.queryByRole('region', { name: /导入成功/ })).toBeNull()

    const stored = await listStoredBanks()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.bank.subject.id).toBe('demo-software-testing')
  })

  it('rejects an invalid bank atomically and keeps the previously imported data', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)

    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })

    const invalid = cloneDemoBank()
    invalid.questions[0].answer = 'E'
    await importFile(user, jsonFile('broken-bank.json', invalid))

    const result = await screen.findByRole('region', { name: '整份未导入' })
    const text = normalizedText(result)
    expect(text).toContain('$.questions[0].answer')
    expect(text).toContain('demo-ch01-001')
    expect(text).toContain('已有题库保持不变')
    expect(text).toContain('不是本题的选项 id')
    expect(text).toContain('broken-bank.json')

    const stored = await listStoredBanks()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.bank.questions[0]?.answer).toBe('A')
    expect(stored[0]?.bank.questions).toHaveLength(4)
    expect(stored[0]?.sourceFileName).toBe('demo-bank.json')

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    expect(statValue(savedCard, '题目')).toBe('4')
  })

  it('shows the diff for an existing subject and only replaces it after confirmation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)

    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })

    const updated = cloneDemoBank()
    updated.subject.name = '软件测试基础（更新版）'
    updated.questions[0].explanation = '更新后的解析'
    updated.questions = updated.questions.filter(
      (question: { id: string }) => question.id !== 'demo-ch02-002',
    )

    await importFile(user, jsonFile('demo-bank-v2.json', updated))
    const pending = await screen.findByRole('region', {
      name: '本地已有「软件测试基础（格式示例）」',
    })
    const pendingText = normalizedText(pending)
    expect(pendingText).toContain('软件测试基础（更新版）')
    expect(pendingText).toContain('新增 0 道，删除 1 道，修改 1 道，未变 2 道')
    expect(pendingText).toContain('简答题')

    let stored = await listStoredBanks()
    expect(stored[0]?.bank.subject.name).toBe('软件测试基础（格式示例）')
    expect(stored[0]?.bank.questions).toHaveLength(4)

    await user.click(within(pending).getByRole('button', { name: '取消' }))
    await screen.findByText('已取消更新，本地题库保持不变。')
    expect(
      screen.queryByRole('region', {
        name: '本地已有「软件测试基础（格式示例）」',
      }),
    ).toBeNull()
    stored = await listStoredBanks()
    expect(stored[0]?.bank.subject.name).toBe('软件测试基础（格式示例）')
    expect(stored[0]?.bank.questions).toHaveLength(4)

    await importFile(user, jsonFile('demo-bank-v2.json', updated))
    const pendingAgain = await screen.findByRole('region', {
      name: '本地已有「软件测试基础（格式示例）」',
    })
    await user.click(
      within(pendingAgain).getByRole('button', { name: '确认替换题库' }),
    )

    const success = await screen.findByRole('region', {
      name: '导入成功，已替换本地题库',
    })
    expect(normalizedText(success)).toContain('软件测试基础（更新版）')
    expect(statValue(success, '题目')).toBe('3')
    expect(statValue(success, '简答题')).toBe('0道')

    stored = await listStoredBanks()
    expect(stored[0]?.bank.subject.name).toBe('软件测试基础（更新版）')
    expect(stored[0]?.bank.questions).toHaveLength(3)
    expect(stored[0]?.bank.questions[0]?.explanation).toBe('更新后的解析')
    expect(stored[0]?.sourceFileName).toBe('demo-bank-v2.json')

    const savedCard = await findSavedCard('软件测试基础（更新版）')
    expect(statValue(savedCard, '简答题')).toBe('0道')
  })
})

describe('App practice flow', () => {
  beforeEach(async () => {
    await deleteBankDatabase()
  })

  it('selects a range, completes a sequential round, scores it, saves records and retries wrong questions', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )

    expect(
      await screen.findByRole('heading', { level: 1, name: '选择练习范围' }),
    ).toBeTruthy()
    expect(normalizedText(screen.getByText(/道题匹配当前范围/))).toBe(
      '4 道题匹配当前范围',
    )

    await user.click(screen.getByRole('checkbox', { name: /单选题/ }))
    expect(normalizedText(screen.getByText(/道题匹配当前范围/))).toBe(
      '1 道题匹配当前范围',
    )
    await user.click(screen.getByRole('checkbox', { name: /第2章 黑盒测试/ }))
    expect(normalizedText(screen.getByText(/道题匹配当前范围/))).toBe(
      '0 道题匹配当前范围',
    )
    expect(screen.getByText(/当前范围没有匹配题目/)).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: /开始顺序练习/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await user.click(screen.getByRole('checkbox', { name: /第2章 黑盒测试/ }))
    await user.click(screen.getByRole('checkbox', { name: /单选题/ }))
    expect(normalizedText(screen.getByText(/道题匹配当前范围/))).toBe(
      '4 道题匹配当前范围',
    )
    await user.click(screen.getByRole('button', { name: /开始顺序练习/ }))

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(
      screen.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }),
    )
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：A/)
    expect(screen.getByText('A. 是否按照需求正确地构建了产品')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /下一题/ }))

    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.click(screen.getByRole('radio', { name: '错误' }))
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText('回答正确')
    await user.click(screen.getByRole('button', { name: /下一题/ }))

    await screen.findByRole('heading', { level: 2, name: /下列哪些属于黑盒测试技术/ })
    await user.click(screen.getByRole('checkbox', { name: /等价类划分/ }))
    await user.click(screen.getByRole('checkbox', { name: /边界值分析/ }))
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：A、B、D/)
    await user.click(screen.getByRole('button', { name: /下一题/ }))

    await screen.findByRole('heading', { level: 2, name: /简述等价类划分的基本思路/ })
    await user.type(
      screen.getByLabelText('你的答案'),
      '把输入域划分为有效等价类和无效等价类。',
    )
    await user.click(screen.getByRole('button', { name: '提交并查看参考答案' }))
    await screen.findByRole('heading', { name: '对照参考答案' })
    expect(screen.getByText(/把输入域划分为若干个互不相交的等价类/)).toBeTruthy()
    expect(screen.getByText(/评分要点：划分等价类/)).toBeTruthy()

    const resultButton = screen.getByRole('button', {
      name: '查看本轮结果',
    }) as HTMLButtonElement
    expect(resultButton.disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: '模糊' }))
    await screen.findByText(/已自评：模糊/)
    expect(resultButton.disabled).toBe(false)
    expect(
      (screen.getByRole('button', { name: '会' }) as HTMLButtonElement).disabled,
    ).toBe(false)
    await user.click(screen.getByRole('button', { name: '会' }))
    await screen.findByText(/已自评：会/)
    expect((await listPracticeSessions())[0]?.answers['demo-ch02-002']).toMatchObject({
      selfAssessment: 'known',
    })
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({ inWrongBook: false, wrongCount: 0, lastOutcome: 'known' })
    await user.click(screen.getByRole('button', { name: '模糊' }))
    await screen.findByText(/已自评：模糊/)
    await user.click(resultButton)

    await screen.findByRole('heading', { level: 1, name: '这一轮练完了。' })
    const summaryPanel = screen.getByRole('region', { name: '作答统计' })
    expect(statValue(summaryPanel, '客观题答对')).toBe('1')
    expect(statValue(summaryPanel, '客观题答错')).toBe('2')
    expect(statValue(summaryPanel, '参考自评 · 会')).toBe('0')
    expect(statValue(summaryPanel, '参考自评 · 模糊')).toBe('1')
    expect(statValue(summaryPanel, '参考自评 · 不会')).toBe('0')
    expect(statValue(summaryPanel, '需要复习')).toBe('3')
    expect(
      within(summaryPanel).getByRole('button', { name: '只重做错题（3 道）' }),
    ).toBeTruthy()

    const sessions = await listPracticeSessions()
    expect(sessions).toHaveLength(1)
    expect(sessions[0]?.completedAt).toBeTruthy()
    expect(sessions[0]?.questionIds).toEqual([
      'demo-ch01-001',
      'demo-ch01-002',
      'demo-ch02-001',
      'demo-ch02-002',
    ])
    const records = await listLearningRecords()
    expect(records).toHaveLength(4)
    expect(
      records
        .filter((record) => record.inWrongBook)
        .map((record) => record.questionId)
        .sort(),
    ).toEqual(['demo-ch01-001', 'demo-ch02-001', 'demo-ch02-002'])

    await user.click(
      within(summaryPanel).getByRole('button', { name: '只重做错题（3 道）' }),
    )
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    expect(screen.getByText('第 1 / 3 题')).toBeTruthy()
    const retrySession = (await listPracticeSessions())[0]
    expect(retrySession?.questionIds).toEqual([
      'demo-ch01-001',
      'demo-ch02-001',
      'demo-ch02-002',
    ])
    expect(retrySession?.completedAt).toBeUndefined()
  })

  it('keeps mid-round progress and previous feedback after a reload', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    await user.click(screen.getByRole('button', { name: /开始顺序练习/ }))

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(
      screen.getByRole('radio', { name: /是否按照需求正确地构建了产品/ }),
    )
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText('回答正确')
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })

    view.unmount()
    render(<App />)

    const library = await screen.findByRole('region', { name: '本地题库' })
    await within(library).findByText(/练习进行中 · 已完成 1 \/ 4 题/)
    const reloadedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(reloadedCard.closest('li')!).getByRole('button', { name: '继续练习' }),
    )
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.click(screen.getByRole('button', { name: /上一题/ }))

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    expect(screen.getByText('回答正确')).toBeTruthy()
    const previousAnswer = screen.getByRole('radio', {
      name: /是否按照需求正确地构建了产品/,
    }) as HTMLInputElement
    expect(previousAnswer.checked).toBe(true)
    expect(previousAnswer.disabled).toBe(true)
  })

  it('renders question text and feedback as inert text, never as executable HTML', async () => {
    const user = userEvent.setup()
    const input = cloneDemoBank()
    input.questions[0].stem =
      '<img src=x onerror="window.__pwned=1"> 验证是什么？'
    input.questions[0].options[1].text = '<b>选项注入</b>'
    input.questions[0].explanation =
      '<script>window.__pwned=2</script>解析文本'
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('unsafe-looking-demo.json', input))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    await user.click(screen.getByRole('button', { name: /开始顺序练习/ }))

    const heading = await screen.findByRole('heading', {
      level: 2,
      name: /验证是什么/,
    })
    const panel = heading.closest('section')
    expect(panel).not.toBeNull()
    expect(panel?.querySelector('img, script')).toBeNull()
    expect(heading.textContent).toContain('<img src=x onerror="window.__pwned=1">')

    await user.click(screen.getByRole('radio', { name: /选项注入/ }))
    expect(screen.getByText('<b>选项注入</b>')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：A/)

    expect(panel?.querySelector('img, script, b')).toBeNull()
    expect(
      within(panel!).getByText(
        '<script>window.__pwned=2</script>解析文本',
      ),
    ).toBeTruthy()
    expect((window as unknown as { __pwned?: unknown }).__pwned).toBeUndefined()
  })
})

describe('App practice modes and wrong book', () => {
  beforeEach(async () => {
    await deleteBankDatabase()
  })

  it('starts a reverse round and stores the chosen mode', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })

    expect(
      (screen.getByRole('radio', { name: /顺序刷题/ }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.click(screen.getByRole('radio', { name: /倒序刷题/ }))
    await user.click(screen.getByRole('button', { name: /开始倒序练习（4 道）/ }))

    await screen.findByRole('heading', { level: 2, name: /简述等价类划分的基本思路/ })
    const session = (await listPracticeSessions())[0]
    expect(session?.mode).toBe('reverse')
    expect(session?.questionIds).toEqual([
      'demo-ch02-002',
      'demo-ch02-001',
      'demo-ch01-002',
      'demo-ch01-001',
    ])
  })

  it('builds an explicit custom order and stores random mode as a permutation', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    await user.click(screen.getByRole('radio', { name: /自定义刷题/ }))

    await user.click(
      screen.getByRole('button', { name: /加入自定义列表：简述等价类划分的基本思路/ }),
    )
    await user.click(
      screen.getByRole('button', { name: /加入自定义列表：下列哪一项最贴切地描述了/ }),
    )
    let selectedItems = within(
      screen.getByRole('list', { name: '已选自定义题目顺序' }),
    ).getAllByRole('listitem')
    expect(normalizedText(selectedItems[0]!)).toContain('简述等价类划分的基本思路')
    expect(normalizedText(selectedItems[1]!)).toContain('验证（Verification）')

    await user.click(screen.getByRole('button', { name: /上移第 2 位：/ }))
    selectedItems = within(
      screen.getByRole('list', { name: '已选自定义题目顺序' }),
    ).getAllByRole('listitem')
    expect(normalizedText(selectedItems[0]!)).toContain('验证（Verification）')
    expect(normalizedText(selectedItems[1]!)).toContain('简述等价类划分的基本思路')

    await user.click(
      screen.getByRole('button', {
        name: /从自定义列表移除：简述等价类划分的基本思路/,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /加入自定义列表：简述等价类划分的基本思路/ }),
    )
    await user.click(screen.getByRole('button', { name: /开始自定义练习（2 道）/ }))

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    let session = (await listPracticeSessions())[0]
    expect(session?.mode).toBe('custom')
    expect(session?.questionIds).toEqual(['demo-ch01-001', 'demo-ch02-002'])

    await user.click(screen.getByRole('button', { name: /退出练习/ }))
    await screen.findByRole('region', { name: '本地题库' })
    const cardAfterExit = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(cardAfterExit.closest('li')!).getByRole('button', {
        name: '重新选择范围',
      }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    expect(
      (screen.getByRole('radio', { name: /自定义刷题/ }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.click(screen.getByRole('radio', { name: /乱序刷题/ }))
    await user.click(
      screen.getByRole('button', { name: /重新开始并替换进度（4 道）/ }),
    )
    await screen.findByText('第 1 / 4 题')

    session = (await listPracticeSessions())[0]
    expect(session?.mode).toBe('random')
    expect(new Set(session?.questionIds).size).toBe(4)
    expect([...(session?.questionIds ?? [])].sort()).toEqual([
      'demo-ch01-001',
      'demo-ch01-002',
      'demo-ch02-001',
      'demo-ch02-002',
    ])
  })

  it('reviews wrong questions, filters them, redoes one, marks mastered and removes with persistence', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    await user.click(screen.getByRole('button', { name: /开始顺序练习/ }))

    // Two mistakes in the same virtual chapter: a single choice and a true/false.
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(screen.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }))
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：A/)
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.click(screen.getByRole('radio', { name: '正确' }))
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：错误/)
    await user.click(screen.getByRole('button', { name: /退出练习/ }))

    await screen.findByRole('region', { name: '本地题库' })
    await user.click(screen.getByRole('button', { name: '错题本' }))
    await screen.findByRole('heading', { level: 1, name: '错题本' })
    await screen.findByRole('heading', { level: 3, name: /验证（Verification）/ })
    expect(
      (screen.getByLabelText('科目') as HTMLSelectElement).value,
    ).toBe('demo-software-testing')
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '2 道错题符合当前筛选',
    )

    await user.click(screen.getByRole('checkbox', { name: /单选题/ }))
    expect(
      (await screen.findByRole('heading', { level: 3, name: /验证（Verification）/ }))
        .textContent,
    ).toContain('验证')
    expect(
      screen.queryByRole('heading', { level: 3, name: /语句覆盖率达到/ }),
    ).toBeNull()
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '1 道错题符合当前筛选',
    )
    await user.click(screen.getByRole('checkbox', { name: /第2章 黑盒测试/ }))
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '0 道错题符合当前筛选',
    )
    expect(screen.getByText(/当前筛选没有错题/)).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: /开始错题练习/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await user.click(screen.getByRole('button', { name: '清除筛选' }))
    await screen.findByRole('heading', { level: 3, name: /语句覆盖率达到/ })
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '2 道错题符合当前筛选',
    )
    await user.click(screen.getByRole('checkbox', { name: /覆盖准则/ }))
    await screen.findByRole('heading', { level: 3, name: /语句覆盖率达到/ })
    expect(
      screen.queryByRole('heading', { level: 3, name: /验证（Verification）/ }),
    ).toBeNull()
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '1 道错题符合当前筛选',
    )
    await user.click(screen.getByRole('button', { name: '清除筛选' }))
    await screen.findByRole('heading', { level: 3, name: /验证（Verification）/ })

    const firstCard = screen
      .getByRole('heading', { level: 3, name: /验证（Verification）/ })
      .closest('li')!
    await user.click(within(firstCard).getByRole('button', { name: '重做这道题' }))
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(screen.getByRole('radio', { name: /是否按照需求正确地构建了产品/ }))
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText('回答正确')
    await user.click(screen.getByRole('button', { name: '查看本轮结果' }))
    await screen.findByRole('heading', { level: 1, name: '这一轮练完了。' })
    await user.click(screen.getByRole('button', { name: /返回本地题库/ }))

    await screen.findByRole('region', { name: '本地题库' })
    await user.click(screen.getByRole('button', { name: '错题本' }))
    await screen.findByRole('heading', { level: 3, name: /验证（Verification）/ })
    let records = await listLearningRecords()
    expect(records.find((record) => record.questionId === 'demo-ch01-001')).toMatchObject({
      inWrongBook: true,
      lastOutcome: 'correct',
      wrongCount: 1,
    })

    const cardAfterRedo = screen
      .getByRole('heading', { level: 3, name: /验证（Verification）/ })
      .closest('li')!
    await user.click(
      within(cardAfterRedo).getByRole('button', { name: '标记已掌握' }),
    )
    await screen.findByText(/已标记为.*已掌握/)
    expect(
      screen.queryByRole('heading', { level: 3, name: /验证（Verification）/ }),
    ).toBeNull()
    expect(normalizedText(screen.getByText(/道错题符合当前筛选/))).toBe(
      '1 道错题符合当前筛选',
    )
    records = await listLearningRecords()
    expect(records.find((record) => record.questionId === 'demo-ch01-001')).toMatchObject({
      inWrongBook: false,
      resolution: 'mastered',
    })

    await user.click(screen.getByRole('button', { name: '开始错题练习（1 道）' }))
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    expect(screen.getByText('第 1 / 1 题')).toBeTruthy()
    let session = (await listPracticeSessions())[0]
    expect(session?.questionIds).toEqual(['demo-ch01-002'])
    await user.click(screen.getByRole('button', { name: /退出练习/ }))

    await screen.findByRole('region', { name: '本地题库' })
    await user.click(screen.getByRole('button', { name: '错题本' }))
    await screen.findByRole('heading', { level: 3, name: /语句覆盖率达到/ })
    expect(screen.getByText(/当前科目还有一轮未完成的练习/)).toBeTruthy()
    const lastCard = screen
      .getByRole('heading', { level: 3, name: /语句覆盖率达到/ })
      .closest('li')!
    await user.click(within(lastCard).getByRole('button', { name: '移出错题本' }))
    await screen.findByText('已从错题本移出。')
    await screen.findByRole('heading', { name: '这个科目还没有错题' })
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull()
    records = await listLearningRecords()
    expect(records.find((record) => record.questionId === 'demo-ch01-002')).toMatchObject({
      inWrongBook: false,
      resolution: 'removed',
    })

    view.unmount()
    render(<App />)
    await screen.findByRole('region', { name: '本地题库' })
    await user.click(await screen.findByRole('button', { name: '错题本' }))
    await screen.findByRole('heading', { name: '这个科目还没有错题' })
    expect(await listLearningRecords()).toHaveLength(2)
  })
})

describe('App paper center and exam flow', () => {
  beforeEach(async () => {
    await deleteBankDatabase()
  })

  it('imports a blueprint, runs an exam, scores objective answers, self-assesses short answers and persists results', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    await user.click(await screen.findByRole('button', { name: '组卷' }))
    await screen.findByRole('heading', { level: 1, name: '组卷' })
    await screen.findByRole('heading', { level: 2, name: '按条件随机组卷' })
    await screen.findByText(/还没有保存的蓝图/)

    const textarea = screen.getByLabelText('粘贴蓝图 JSON') as HTMLTextAreaElement
    const invalid = structuredClone(demoPaper)
    invalid.sections[0]!.filters.chapterIds = ['missing-chapter']
    await user.click(textarea)
    await user.paste(JSON.stringify(invalid))
    await user.click(screen.getByRole('button', { name: '校验并保存粘贴的蓝图' }))
    await screen.findByText(/蓝图校验未通过/)
    expect(screen.getAllByText(/missing-chapter/).length).toBeGreaterThan(0)
    expect(await listPaperBlueprints()).toHaveLength(0)

    await user.clear(textarea)
    await user.click(textarea)
    await user.paste(JSON.stringify(demoPaper))
    await user.click(screen.getByRole('button', { name: '校验并保存粘贴的蓝图' }))
    await screen.findByText(/蓝图「软件测试基础·示例小测」已保存/)
    const blueprintList = await screen.findByRole('list', {
      name: '已保存的蓝图列表',
    })
    const blueprintCard = within(blueprintList)
      .getByRole('heading', { level: 3, name: '软件测试基础·示例小测' })
      .closest('li')!
    const blueprintText = normalizedText(blueprintCard)
    expect(blueprintText).toContain('4 个大题')
    expect(blueprintText).toContain('12 分')
    expect(blueprintText).toContain('一、单项选择题')
    expect(blueprintText).not.toContain('正确答案')
    expect(blueprintText).not.toContain('验证关注')

    await user.click(
      within(blueprintCard).getByRole('button', { name: '生成试卷' }),
    )
    await screen.findByRole('heading', {
      level: 1,
      name: '软件测试基础·示例小测',
    })
    expect(screen.getByText(/考试模式 · 交卷前不显示答案/)).toBeTruthy()
    expect(screen.queryByText(/回答错误。正确答案/)).toBeNull()
    expect(screen.queryByText('正确答案')).toBeNull()

    // Single choice (wrong), multiple choice (wrong), true/false (correct).
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(screen.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }))
    await user.click(screen.getByRole('button', { name: /下一题/ }))

    await screen.findByRole('heading', { level: 2, name: /下列哪些属于黑盒测试技术/ })
    await user.click(screen.getByRole('checkbox', { name: /等价类划分/ }))
    await user.click(screen.getByRole('checkbox', { name: /边界值分析/ }))
    await user.click(screen.getByRole('button', { name: /下一题/ }))

    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.click(screen.getByRole('radio', { name: '错误' }))
    await user.click(screen.getByRole('button', { name: /下一题/ }))

    await screen.findByRole('heading', { level: 2, name: /简述等价类划分的基本思路/ })
    await user.type(
      screen.getByLabelText('你的答案（交卷前可修改）'),
      '先划分有效等价类和无效等价类，再设计用例覆盖。',
    )
    expect(screen.queryByRole('heading', { name: '对照参考答案' })).toBeNull()
    expect(screen.queryByText('正确答案')).toBeNull()

    await user.click(screen.getByRole('button', { name: '交卷' }))
    const confirm = await screen.findByRole('region', { name: '确认交卷' })
    expect(normalizedText(confirm)).toContain('所有题目均已作答')
    await user.click(
      within(confirm).getByRole('button', { name: '确认交卷并查看结果' }),
    )
    await screen.findByRole('region', { name: '考试成绩' })
    const scorePanel = screen.getByRole('region', { name: '考试成绩' })
    expect(statValue(scorePanel, '客观题答对')).toBe('1')
    expect(statValue(scorePanel, '客观题答错')).toBe('2')
    expect(statValue(scorePanel, '未作答')).toBe('0')
    expect(statValue(scorePanel, '参考自评 · 会')).toBe('0')
    expect(statValue(scorePanel, '参考自评 · 模糊')).toBe('0')
    expect(statValue(scorePanel, '参考自评 · 不会')).toBe('0')
    expect(statValue(scorePanel, '待自评题数')).toBe('1')
    let scoreLine = screen.getByText('当前得分').closest('p')!
    expect(normalizedText(scoreLine)).toContain('2 / 12 分')

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await screen.findByText(/回答错误。正确答案：A/)
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /下列哪些属于黑盒测试技术/ })
    await screen.findByText(/回答错误。正确答案：A、B、D/)
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await screen.findByText('回答正确', { exact: true })
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /简述等价类划分的基本思路/ })
    await screen.findByRole('heading', { name: '对照参考答案' })
    await screen.findByText(/把输入域划分为若干个互不相交的等价类/)
    await user.click(screen.getByRole('button', { name: '模糊' }))
    await screen.findByText(/已自评：模糊/)
    expect(statValue(scorePanel, '待自评题数')).toBe('0')
    expect(statValue(scorePanel, '参考自评 · 模糊')).toBe('1')
    scoreLine = screen.getByText('最终得分').closest('p')!
    expect(normalizedText(scoreLine)).toContain('2 / 12 分')
    const assessmentGroup = screen.getByRole('group', { name: '简答题自评' })
    expect(
      (within(assessmentGroup).getByRole('button', { name: '会' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
    await user.click(within(assessmentGroup).getByRole('button', { name: '会' }))
    await screen.findByText(/已自评：会/)
    expect(statValue(scorePanel, '参考自评 · 会')).toBe('1')
    expect(statValue(scorePanel, '参考自评 · 模糊')).toBe('0')
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({ inWrongBook: false, wrongCount: 0, lastOutcome: 'known' })
    await user.click(within(assessmentGroup).getByRole('button', { name: '模糊' }))
    await screen.findByText(/已自评：模糊/)
    expect(statValue(scorePanel, '参考自评 · 会')).toBe('0')
    expect(statValue(scorePanel, '参考自评 · 模糊')).toBe('1')

    const storedExam = (await listPaperExams())[0]
    expect(storedExam?.submittedAt).toBeTruthy()
    expect(storedExam?.answers['demo-ch02-002']?.selfAssessment).toBe('fuzzy')
    expect(await listPaperBlueprints()).toHaveLength(1)
    const records = await listLearningRecords()
    expect(records).toHaveLength(4)
    expect(
      records
        .filter((record) => record.inWrongBook)
        .map((record) => record.questionId)
        .sort(),
    ).toEqual(['demo-ch01-001', 'demo-ch02-001', 'demo-ch02-002'])

    await user.click(screen.getByRole('button', { name: /返回组卷中心/ }))
    await screen.findByRole('heading', { level: 1, name: '组卷' })
    await screen.findByText(/已交卷 · 得分 2 \/ 12 分/)

    view.unmount()
    render(<App />)
    await screen.findByRole('region', { name: '本地题库' })
    await user.click(await screen.findByRole('button', { name: '组卷' }))
    const currentExams = await screen.findByRole('list', { name: '当前试卷列表' })
    await user.click(
      within(currentExams).getByRole('button', { name: '查看结果' }),
    )
    await screen.findByRole('region', { name: '考试成绩' })
    expect(
      normalizedText(screen.getByText('最终得分').closest('p')!),
    ).toContain('2 / 12 分')
  })

  it('rejects a random draw shortage without partial records, then generates and confirms replacement', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    await user.click(screen.getByRole('button', { name: '组卷' }))
    await screen.findByRole('heading', { level: 2, name: '按条件随机组卷' })

    const titleInput = screen.getByLabelText('试卷标题')
    const countInput = screen.getByLabelText('题目数量')
    await user.clear(titleInput)
    await user.type(titleInput, '缺口卷')
    await user.clear(countInput)
    await user.type(countInput, '2')
    await user.click(screen.getByRole('button', { name: '生成随机试卷' }))
    await screen.findByRole('heading', { level: 2, name: '整份试卷未生成' })
    expect(screen.getByText(/还缺 1 道/)).toBeTruthy()
    expect(await listPaperBlueprints()).toHaveLength(0)
    expect(await listPaperExams()).toHaveLength(0)

    await user.clear(countInput)
    await user.type(countInput, '1')
    await user.clear(titleInput)
    await user.type(titleInput, '随机卷')
    await user.click(screen.getByRole('button', { name: '生成随机试卷' }))
    await screen.findByRole('heading', { level: 1, name: '随机卷' })
    const firstExam = (await listPaperExams())[0]!
    expect(firstExam.title).toBe('随机卷')
    expect(firstExam.submittedAt).toBeUndefined()
    const savedBlueprints = await listPaperBlueprints()
    expect(savedBlueprints).toHaveLength(1)
    expect(savedBlueprints[0]?.origin).toBe('quick')
    expect(savedBlueprints[0]?.blueprint.title).toBe('随机卷')

    await user.click(screen.getByRole('button', { name: /保存并退出考试/ }))
    await screen.findByRole('heading', { level: 1, name: '组卷' })
    await screen.findByText(/进行中 · 已答 0 \/ 1 题/)
    const blueprintList = await screen.findByRole('list', {
      name: '已保存的蓝图列表',
    })
    const card = within(blueprintList)
      .getByRole('heading', { level: 3, name: '随机卷' })
      .closest('li')!
    await user.click(within(card).getByRole('button', { name: '生成试卷' }))
    const confirm = await screen.findByRole('region', { name: '确认替换当前试卷' })
    expect(normalizedText(confirm)).toContain('随机卷')
    await user.click(within(confirm).getByRole('button', { name: '取消' }))
    expect(screen.queryByRole('region', { name: '确认替换当前试卷' })).toBeNull()

    await user.click(within(card).getByRole('button', { name: '生成试卷' }))
    const confirmAgain = await screen.findByRole('region', {
      name: '确认替换当前试卷',
    })
    await user.click(
      within(confirmAgain).getByRole('button', { name: '确认生成并替换' }),
    )
    await screen.findByRole('heading', { level: 1, name: '随机卷' })
    const examsAfter = await listPaperExams()
    expect(examsAfter).toHaveLength(1)
    expect(examsAfter[0]?.examId).not.toBe(firstExam.examId)
    expect(await listPaperBlueprints()).toHaveLength(1)
  })
})

describe('App experience improvements', () => {
  beforeEach(async () => {
    await deleteBankDatabase()
  })

  it('turns snow off, records a custom next shortcut and uses it after answering a question', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    expect(document.querySelector('.snowfall')).not.toBeNull()
    expect(loadSettings().shortcuts.nextQuestion).toBeNull()

    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    await user.click(screen.getByRole('button', { name: /开始顺序练习/ }))
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })

    const firstChoice = screen.getByRole('radio', {
      name: /是否构建了用户真正需要的产品/,
    }) as HTMLInputElement
    await user.click(firstChoice)
    await user.click(screen.getByRole('button', { name: '设置' }))
    const dialog = await screen.findByRole('dialog', { name: '设置' })
    await waitFor(() =>
      expect(document.querySelector('.site-header')?.hasAttribute('inert')).toBe(true),
    )
    expect(within(dialog).getAllByText('未绑定')).toHaveLength(11)

    await user.click(
      within(dialog).getByRole('checkbox', { name: /显示淡淡的雪花/ }),
    )
    expect(document.querySelector('.snowfall')).toBeNull()
    expect(loadSettings().snowEnabled).toBe(false)

    await user.click(
      within(dialog).getByRole('button', { name: '录入「下一题」快捷键' }),
    )
    await screen.findByText(/请按下想设置的按键/)
    await user.keyboard(' ')
    await within(dialog).findByText('空格', { selector: 'kbd' })
    expect(loadSettings().shortcuts.nextQuestion).toEqual({
      key: 'Space',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    })

    await user.click(within(dialog).getByRole('button', { name: '关闭设置' }))
    await waitFor(() =>
      expect(document.querySelector('.site-header')?.hasAttribute('inert')).toBe(false),
    )
    expect(screen.queryByRole('dialog', { name: '设置' })).toBeNull()
    expect(
      (
        screen.getByRole('radio', {
          name: /是否构建了用户真正需要的产品/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true)
    expect(normalizedText(screen.getByText(/当前绑定|下一题快捷键/))).toContain(
      '空格',
    )

    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：A/)
    await user.keyboard(' ')
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })

    view.unmount()
    render(<App />)
    await findSavedCard('软件测试基础（格式示例）')
    expect(document.querySelector('.snowfall')).toBeNull()
    expect(loadSettings().shortcuts.nextQuestion?.key).toBe('Space')
  })

  it('auto-marks answered questions, lets the bank browser change marks, and excludes done questions unless ignored', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await user.click(
      await screen.findByRole('button', { name: /开始顺序练习/ }),
    )
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(
      screen.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }),
    )
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    await screen.findByText(/回答错误。正确答案：A/)
    expect(await listQuestionMarks()).toEqual([
      {
        storageVersion: 1,
        subjectId: 'demo-software-testing',
        questionId: 'demo-ch01-001',
        done: true,
        source: 'auto',
        updatedAt: expect.any(String),
      },
    ])

    await user.click(screen.getByRole('button', { name: /退出练习/ }))
    await screen.findByRole('region', { name: '本地题库' })
    await user.click(screen.getByRole('button', { name: '题库' }))
    await screen.findByRole('heading', { level: 1, name: '题库浏览' })
    await screen.findByText(/已标记已做过 1 道/)
    const questionList = await screen.findByRole('list', { name: '题目列表' })
    const firstCard = within(questionList)
      .getByRole('heading', { level: 3, name: /验证（Verification）/ })
      .closest('li')!
    const firstCheckbox = within(firstCard).getByRole('checkbox', {
      name: '已做过',
    }) as HTMLInputElement
    expect(firstCheckbox.checked).toBe(true)

    await user.click(within(firstCard).getByText('查看选项、答案与解析'))
    await within(firstCard).findByText('A. 是否按照需求正确地构建了产品')

    await user.click(firstCheckbox)
    await screen.findByText(/已标记已做过 0 道/)
    await waitFor(() =>
      expect(
        (
          within(firstCard).getByRole('checkbox', {
            name: '已做过',
          }) as HTMLInputElement
        ).disabled,
      ).toBe(false),
    )
    expect(
      (
        within(firstCard).getByRole('checkbox', {
          name: '已做过',
        }) as HTMLInputElement
      ).checked,
    ).toBe(false)
    let marks = await listQuestionMarks()
    expect(marks[0]).toMatchObject({ done: false, source: 'manual' })

    await user.click(within(firstCard).getByRole('checkbox', { name: '已做过' }))
    await screen.findByText(/已标记已做过 1 道/)
    await waitFor(() =>
      expect(
        (
          within(firstCard).getByRole('checkbox', {
            name: '已做过',
          }) as HTMLInputElement
        ).disabled,
      ).toBe(false),
    )
    marks = await listQuestionMarks()
    expect(marks[0]).toMatchObject({ done: true, source: 'manual' })

    await user.click(screen.getByRole('button', { name: /返回本地题库/ }))
    await screen.findByRole('region', { name: '本地题库' })
    await user.click(screen.getByRole('button', { name: '组卷' }))
    await screen.findByRole('heading', { level: 2, name: '按条件随机组卷' })
    expect(
      normalizedText(view.container.querySelector('.paper-done-policy')!),
    ).toContain('当前共有 1 道题被标记为已做过')
    let availability = screen.getByText(/当前条件可用/)
    expect(normalizedText(availability)).toContain('当前条件可用 0 道题')
    expect(normalizedText(availability)).toContain('已按默认规则排除 1 道已做过的题')

    await user.click(screen.getByRole('button', { name: '生成随机试卷' }))
    await screen.findByRole('heading', { level: 2, name: '整份试卷未生成' })
    await screen.findByText(/还缺 1 道/)
    expect(await listPaperExams()).toHaveLength(0)
    expect(await listPaperBlueprints()).toHaveLength(0)

    await user.click(
      screen.getByRole('checkbox', { name: /无视已做标记/ }),
    )
    await screen.findByText(/已无视标记：包含 1 道已做过的题/)
    availability = screen.getByText(/当前条件可用/)
    expect(normalizedText(availability)).toContain('当前条件可用 1 道题')
    await user.click(screen.getByRole('button', { name: '生成随机试卷' }))
    await screen.findByRole('heading', { level: 1, name: '随机小测' })
    const exam = (await listPaperExams())[0]
    expect(exam?.sections[0]?.questionIds).toEqual(['demo-ch01-001'])
    expect((await listQuestionMarks())[0]).toMatchObject({ done: true })
  })

  it('records answer shortcuts, allows context-shared keys and clears conflicting bindings', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await user.click(
      await screen.findByRole('button', { name: /开始顺序练习/ }),
    )
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })

    await user.click(screen.getByRole('button', { name: '设置' }))
    const dialog = await screen.findByRole('dialog', { name: '设置' })
    async function record(label: string, keys: string) {
      await user.click(
        within(dialog).getByRole('button', { name: `录入「${label}」快捷键` }),
      )
      await screen.findByText(/请按下想设置的按键/)
      await user.keyboard(keys)
      await waitFor(() =>
        expect(screen.queryByText(/请按下想设置的按键/)).toBeNull(),
      )
    }

    await record('提交答案', '{Control>}{Enter}{/Control}')
    await waitFor(() =>
      expect(loadSettings().shortcuts.submitAnswer).toEqual(
        shortcut('Enter', { ctrl: true }),
      ),
    )
    await record('下一题', '{Control>}{Enter}{/Control}')
    await waitFor(() => {
      expect(loadSettings().shortcuts.nextQuestion).toEqual(
        shortcut('Enter', { ctrl: true }),
      )
      expect(loadSettings().shortcuts.submitAnswer).toEqual(
        shortcut('Enter', { ctrl: true }),
      )
    })
    await record('自评“会”', '{Control>}{Enter}{/Control}')
    await waitFor(() => {
      expect(loadSettings().shortcuts.selfKnown).toEqual(
        shortcut('Enter', { ctrl: true }),
      )
      expect(loadSettings().shortcuts.submitAnswer).toEqual(
        shortcut('Enter', { ctrl: true }),
      )
      expect(loadSettings().shortcuts.nextQuestion).toBeNull()
    })
    expect(within(dialog).getByText(/已改绑到「自评“会”」/)).toBeTruthy()
    await record('选项 A', 'a')
    await waitFor(() =>
      expect(loadSettings().shortcuts.optionA).toEqual(shortcut('a')),
    )
    await record('选择“正确”', 't')
    await waitFor(() =>
      expect(loadSettings().shortcuts.trueAnswer).toEqual(shortcut('t')),
    )
    await record('选项 C', 't')
    await waitFor(() => {
      expect(loadSettings().shortcuts.trueAnswer).toEqual(shortcut('t'))
      expect(loadSettings().shortcuts.optionC).toEqual(shortcut('t'))
    })
    await record('选择“错误”', 't')
    await waitFor(() => {
      expect(loadSettings().shortcuts.trueAnswer).toBeNull()
      expect(loadSettings().shortcuts.falseAnswer).toEqual(shortcut('t'))
      expect(loadSettings().shortcuts.optionC).toEqual(shortcut('t'))
    })
    expect(
      within(dialog).getByText(/已改绑到「选择“错误”」/),
    ).toBeTruthy()

    await user.click(within(dialog).getByRole('button', { name: '关闭设置' }))
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    await user.keyboard('a')
    await waitFor(() =>
      expect(
        (
          screen.getByRole('radio', {
            name: /是否按照需求正确地构建了产品/,
          }) as HTMLInputElement
        ).checked,
      ).toBe(true),
    )
    await user.keyboard('{Control>}{Enter}{/Control}')
    await screen.findByText('回答正确')
    expect(loadSettings().shortcuts.trueAnswer).toBeNull()
  })

  it('uses submit, option and true/false shortcuts in practice, including Ctrl+Enter in the textarea', async () => {
    saveSettings({
      storageVersion: 3,
      shortcuts: allAnswerShortcuts(),
      snowEnabled: false,
    })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await user.click(
      await screen.findByRole('button', { name: /开始顺序练习/ }),
    )

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.keyboard('a')
    expect(
      (
        screen.getByRole('radio', {
          name: /是否按照需求正确地构建了产品/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true)
    await user.keyboard('{Control>}{Enter}{/Control}')
    await screen.findByText('回答正确')
    await user.keyboard(' ')

    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.keyboard('f')
    expect(
      (screen.getByRole('radio', { name: /错误/ }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.keyboard('{Control>}{Enter}{/Control}')
    await screen.findByText('回答正确')
    await user.keyboard(' ')

    await screen.findByRole('heading', { level: 2, name: /下列哪些属于黑盒测试技术/ })
    await user.keyboard('c')
    const optionC = screen.getByRole('checkbox', { name: /判定覆盖/ }) as HTMLInputElement
    expect(optionC.checked).toBe(true)
    await user.keyboard('c')
    expect(optionC.checked).toBe(false)
    await user.keyboard('a')
    await user.keyboard('b')
    await user.keyboard('d')
    expect(
      (screen.getByRole('checkbox', { name: /等价类划分/ }) as HTMLInputElement).checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: /边界值分析/ }) as HTMLInputElement).checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: /因果图法/ }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.keyboard('{Control>}{Enter}{/Control}')
    await screen.findByText('回答正确')
    await user.keyboard(' ')

    await screen.findByRole('heading', { level: 2, name: /简述等价类划分/ })
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    await user.click(textarea)
    await user.type(textarea, '先划分有效等价类和无效等价类，再分别覆盖。')
    await user.keyboard('{Control>}{Enter}{/Control}')
    await screen.findByRole('heading', { level: 3, name: '对照参考答案' })
    expect(textarea.disabled).toBe(true)
    const selfGroup = screen.getByRole('group', { name: '简答题自评' })
    await user.keyboard('k')
    await screen.findByText(/已自评：模糊/)
    expect(
      within(selfGroup).getByRole('button', { name: '模糊' }).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(
      (within(selfGroup).getByRole('button', { name: '会' }) as HTMLButtonElement).disabled,
    ).toBe(false)
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({ inWrongBook: true, wrongCount: 1, lastOutcome: 'fuzzy' })

    await user.keyboard('j')
    await screen.findByText(/已自评：会/)
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({ inWrongBook: false, wrongCount: 0, lastOutcome: 'known' })
    await user.keyboard('l')
    await screen.findByText(/已自评：不会/)
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({ inWrongBook: true, wrongCount: 1, lastOutcome: 'unknown' })
    await user.keyboard('j')
    await screen.findByText(/已自评：会/)
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({ inWrongBook: false, wrongCount: 0, lastOutcome: 'known' })
  })

  it('uses option A and true/false shortcuts in exam mode before submitting the paper', async () => {
    saveSettings({
      storageVersion: 3,
      shortcuts: allAnswerShortcuts(),
      snowEnabled: false,
    })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    await user.click(screen.getByRole('button', { name: '组卷' }))
    await screen.findByRole('heading', { level: 2, name: '按条件随机组卷' })

    const blueprintTextarea = screen.getByLabelText('粘贴蓝图 JSON') as HTMLTextAreaElement
    await user.click(blueprintTextarea)
    await user.paste(JSON.stringify(demoPaper))
    await user.click(screen.getByRole('button', { name: '校验并保存粘贴的蓝图' }))
    await screen.findByText(/蓝图「软件测试基础·示例小测」已保存/)
    const blueprintList = await screen.findByRole('list', {
      name: '已保存的蓝图列表',
    })
    const blueprintCard = within(blueprintList)
      .getByRole('heading', { level: 3, name: '软件测试基础·示例小测' })
      .closest('li')!
    await user.click(within(blueprintCard).getByRole('button', { name: '生成试卷' }))
    await screen.findByRole('heading', { level: 1, name: '软件测试基础·示例小测' })

    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.keyboard('a')
    expect(
      (
        screen.getByRole('radio', {
          name: /是否按照需求正确地构建了产品/,
        }) as HTMLInputElement
      ).checked,
    ).toBe(true)
    await user.keyboard(' ')

    await screen.findByRole('heading', { level: 2, name: /下列哪些属于黑盒测试技术/ })
    await user.keyboard('a')
    await user.keyboard('b')
    await user.keyboard('d')
    expect(
      (screen.getByRole('checkbox', { name: /等价类划分/ }) as HTMLInputElement).checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: /边界值分析/ }) as HTMLInputElement).checked,
    ).toBe(true)
    expect(
      (screen.getByRole('checkbox', { name: /因果图法/ }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.keyboard(' ')

    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.keyboard('f')
    expect(
      (screen.getByRole('radio', { name: '错误' }) as HTMLInputElement).checked,
    ).toBe(true)
    await user.keyboard(' ')
    await screen.findByRole('heading', { level: 2, name: /简述等价类划分的基本思路/ })

    const exam = (await listPaperExams())[0]
    expect(exam?.submittedAt).toBeUndefined()
    expect(exam?.answers['demo-ch01-001']?.response).toBe('A')
    expect(exam?.answers['demo-ch02-001']?.response).toEqual(['A', 'B', 'D'])
    expect(exam?.answers['demo-ch01-002']?.response).toBe(false)

    await user.type(
      screen.getByLabelText('你的答案（交卷前可修改）'),
      '等价类划分把输入域划分为有效和无效等价类。',
    )
    await user.click(screen.getByRole('button', { name: '交卷' }))
    const submitConfirm = await screen.findByRole('region', { name: '确认交卷' })
    await user.click(
      within(submitConfirm).getByRole('button', { name: '确认交卷并查看结果' }),
    )
    const scorePanel = await screen.findByRole('region', { name: '考试成绩' })
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /下列哪些属于黑盒测试技术/ })
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    await user.click(screen.getByRole('button', { name: /下一题/ }))
    await screen.findByRole('heading', { level: 2, name: /简述等价类划分/ })
    await screen.findByRole('heading', { level: 3, name: '对照参考答案' })

    await user.keyboard('j')
    await screen.findByText(/已自评：会/)
    expect(statValue(scorePanel, '参考自评 · 会')).toBe('1')
    await user.keyboard('k')
    await screen.findByText(/已自评：模糊/)
    expect(statValue(scorePanel, '参考自评 · 会')).toBe('0')
    expect(statValue(scorePanel, '参考自评 · 模糊')).toBe('1')
    expect((await listPaperExams())[0]?.answers['demo-ch02-002']?.selfAssessment).toBe(
      'fuzzy',
    )
  })

  it('excludes done questions in practice setup by default and restores them when ignored', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    await setQuestionMark('demo-software-testing', 'demo-ch01-001', true)

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    expect(
      await screen.findByRole('button', { name: /开始顺序练习（3 道）/ }),
    ).toBeTruthy()
    expect(
      screen.getByText(/本题库已标记 1 道已做过；新练习默认不包含这些题/),
    ).toBeTruthy()
    expect(
      normalizedText(view.container.querySelector('.setup-match__count')!),
    ).toContain('3 道题匹配当前范围')

    const ignoreToggle = screen.getByRole('checkbox', {
      name: /无视已做标记/,
    }) as HTMLInputElement
    expect(ignoreToggle.checked).toBe(false)
    await user.click(ignoreToggle)
    expect(
      await screen.findByRole('button', { name: /开始顺序练习（4 道）/ }),
    ).toBeTruthy()
    expect(
      screen.getByText(/本题库已标记 1 道已做过；当前无视标记/),
    ).toBeTruthy()
    expect(
      normalizedText(view.container.querySelector('.setup-match__count')!),
    ).toContain('4 道题匹配当前范围')

    await user.click(ignoreToggle)
    const start = await screen.findByRole('button', { name: /开始顺序练习（3 道）/ })
    await user.click(start)
    await screen.findByRole('heading', { level: 2, name: /语句覆盖率达到/ })
    const sessions = await listPracticeSessions()
    expect(sessions[0]?.subjectId).toBe('demo-software-testing')
    expect(sessions[0]?.questionIds).toEqual([
      'demo-ch01-002',
      'demo-ch02-001',
      'demo-ch02-002',
    ])
  })

  it('opens the release announcement and lists versions, dates, features and fixes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await user.click(screen.getByRole('button', { name: /版本更新公告/ }))
    await screen.findByRole('heading', { level: 1, name: '版本更新公告' })

    expect(screen.getByText(RELEASES[0]!.version)).toBeTruthy()
    expect(screen.getByText(RELEASES[RELEASES.length - 1]!.version)).toBeTruthy()
    expect(screen.getAllByText('2026-12-26').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('heading', { level: 3, name: '新增功能' })).toHaveLength(
      RELEASES.length,
    )
    expect(screen.getAllByRole('heading', { level: 3, name: '修复' })).toHaveLength(
      RELEASES.length,
    )
    expect(screen.getByText(/当前版本是 v0\.1\.8/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /返回首页/ }))
    await screen.findByText(/还没有导入题库/)
  })

  it('explains the JSON import requirements and offers the demo bank for download', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await user.click(screen.getByRole('button', { name: '查看 JSON 格式要求' }))
    const dialog = await screen.findByRole('dialog', { name: '题库 JSON 格式要求' })
    const text = normalizedText(dialog)
    expect(text).toContain('practice-questions-bank')
    expect(text).toContain('schemaVersion')
    expect(text).toContain('true_false')
    expect(text).toContain('fill_blank')
    expect(text).toContain('short_answer')
    expect(text).toContain('一个文件描述一个科目')
    expect(text).toContain('未知字段都会报错')

    const download = within(dialog).getByRole('link', {
      name: '下载示例题库 JSON',
    }) as HTMLAnchorElement
    expect(download.getAttribute('download')).toBe('demo-bank-v2.json')
    expect(download.getAttribute('href')).toContain('data:application/json')

    expect(dialog.querySelector('.import-guide-code')?.textContent).toContain(
      '"schemaVersion": 2',
    )
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    await user.click(
      within(dialog).getByRole('button', { name: '复制格式要求（给 AI）' }),
    )
    expect(writeText).toHaveBeenCalledTimes(1)
    const prompt = writeText.mock.calls[0]?.[0] as string
    expect(prompt).toContain('只输出 JSON 对象本身')
    expect(prompt).toContain('schemaVersion 为整数 2')
    expect(prompt).toContain('fill_blank')
    expect(prompt).toContain('"id": "demo-ch02-003"')
    expect(within(dialog).getByRole('status').textContent).toContain(
      '已复制格式要求与示例',
    )
    await waitFor(() =>
      expect(document.querySelector('.site-header')?.hasAttribute('inert')).toBe(true),
    )
    await user.click(within(dialog).getByRole('button', { name: '关闭说明' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '题库 JSON 格式要求' })).toBeNull(),
    )
    expect(document.querySelector('.site-header')?.hasAttribute('inert')).toBe(false)
  })

  it('filters and practices fill-in-the-blank questions as their own type', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank-v2.json', cloneDemoV2Bank()))
    const result = await screen.findByRole('region', { name: '导入成功，题库已保存' })
    expect(statValue(result, '题目')).toBe('5')
    expect(statValue(result, '填空题')).toBe('1道')

    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    expect(statValue(savedCard, '填空题')).toBe('1道')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    const fillFilter = screen.getByRole('checkbox', { name: /填空题\s*1 道/ })
    expect(fillFilter).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: /简答题\s*1 道/ })).toBeTruthy()
    await user.click(fillFilter)

    const start = await screen.findByRole('button', { name: /开始顺序练习（1 道）/ })
    await user.click(start)
    await screen.findByRole('heading', { level: 2, name: /按照等价类划分/ })
    expect(screen.getByText(/先填写你的答案/)).toBeTruthy()
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement
    await user.type(textarea, '等价类')
    await user.click(screen.getByRole('button', { name: '提交并查看参考答案' }))
    await screen.findByRole('heading', { level: 3, name: '对照参考答案' })
    const assessment = screen.getByRole('group', { name: '填空题自评' })
    await user.click(within(assessment).getByRole('button', { name: '会' }))
    await screen.findByText(/已自评：会/)

    const sessions = await listPracticeSessions()
    expect(sessions[0]?.questionIds).toEqual(['demo-ch02-003'])
    expect(sessions[0]?.answers['demo-ch02-003']).toMatchObject({
      kind: 'short_answer',
      selfAssessment: 'known',
    })
  })

  it('can shuffle choice options for a new practice round and restores the same order after reload', async () => {
    saveSettings({
      storageVersion: 3,
      shortcuts: allAnswerShortcuts(),
      snowEnabled: false,
    })
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    const savedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(savedCard.closest('li')!).getByRole('button', { name: '开始练习' }),
    )
    await screen.findByRole('heading', { level: 1, name: '选择练习范围' })
    const shuffleToggle = screen.getByRole('checkbox', {
      name: '打乱选择题选项',
    }) as HTMLInputElement
    expect(shuffleToggle.checked).toBe(false)
    await user.click(shuffleToggle)
    expect(shuffleToggle.checked).toBe(true)
    await user.click(screen.getByRole('button', { name: /开始顺序练习（4 道）/ }))
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })

    const sessions = await listPracticeSessions()
    const optionOrder = sessions[0]?.optionOrders?.['demo-ch01-001']
    expect(optionOrder).toBeDefined()
    expect(optionOrder).not.toEqual(['A', 'B', 'C', 'D'])
    expect([...(optionOrder ?? [])].sort()).toEqual(['A', 'B', 'C', 'D'])
    const displayedOptionIds = () =>
      [...document.querySelectorAll('.answer-option input')].map(
        (element) => (element as HTMLInputElement).value,
      )
    const optionMarks = () =>
      [...document.querySelectorAll('.answer-option__key')].map((element) =>
        element.textContent?.trim(),
      )
    expect(displayedOptionIds()).toEqual(optionOrder)
    expect(optionMarks()).toEqual(['A', 'B', 'C', 'D'])

    const wrongDisplayIndex = (optionOrder ?? []).findIndex((id) => id !== 'A')
    expect(wrongDisplayIndex).toBeGreaterThanOrEqual(0)
    await user.keyboard(['a', 'b', 'c', 'd'][wrongDisplayIndex]!)
    expect(
      (screen.getByRole('radio', { checked: true }) as HTMLInputElement).value,
    ).toBe(optionOrder?.[wrongDisplayIndex])
    await user.click(screen.getByRole('button', { name: '提交答案' }))
    const correctMark = String.fromCharCode(65 + (optionOrder ?? []).indexOf('A'))
    await screen.findByText(new RegExp(`回答错误。正确答案：${correctMark}`))
    expect(
      screen.getByText(`${correctMark}. 是否按照需求正确地构建了产品`),
    ).toBeTruthy()
    expect((await listPracticeSessions())[0]?.answers['demo-ch01-001']).toMatchObject({
      kind: 'objective',
      outcome: 'incorrect',
    })

    view.unmount()
    render(<App />)
    await screen.findByRole('region', { name: '本地题库' })
    const reloadedCard = await findSavedCard('软件测试基础（格式示例）')
    await user.click(
      within(reloadedCard.closest('li')!).getByRole('button', { name: '继续练习' }),
    )
    await screen.findByRole('heading', { level: 2, name: /验证（Verification）/ })
    expect(displayedOptionIds()).toEqual(optionOrder)
    expect(optionMarks()).toEqual(['A', 'B', 'C', 'D'])
    expect((await listPracticeSessions())[0]?.optionOrders?.['demo-ch01-001']).toEqual(
      optionOrder,
    )
  })

  it('can shuffle choice options when creating a paper and keeps the order across reload', async () => {
    const user = userEvent.setup()
    const view = render(<App />)
    await screen.findByText(/还没有导入题库/)
    await importFile(user, jsonFile('demo-bank.json', cloneDemoBank()))
    await screen.findByRole('region', { name: '导入成功，题库已保存' })
    await user.click(screen.getByRole('button', { name: '组卷' }))
    await screen.findByRole('heading', { level: 2, name: '按条件随机组卷' })
    await user.click(
      screen.getByRole('checkbox', { name: '打乱选择题选项' }),
    )
    await user.click(screen.getByRole('button', { name: '生成随机试卷' }))
    await screen.findByRole('heading', { level: 1, name: '随机小测' })

    const exam = (await listPaperExams())[0]
    expect(exam?.blueprint.shuffleOptions).toBe(true)
    const optionOrder = exam?.optionOrders?.['demo-ch01-001']
    expect(optionOrder).toBeDefined()
    expect(optionOrder).not.toEqual(['A', 'B', 'C', 'D'])
    const displayedOptionIds = () =>
      [...document.querySelectorAll('.answer-option input')].map(
        (element) => (element as HTMLInputElement).value,
      )
    const optionMarks = () =>
      [...document.querySelectorAll('.answer-option__key')].map((element) =>
        element.textContent?.trim(),
      )
    expect(displayedOptionIds()).toEqual(optionOrder)
    expect(optionMarks()).toEqual(['A', 'B', 'C', 'D'])

    await user.click(screen.getByRole('button', { name: /保存并退出考试/ }))
    await screen.findByRole('heading', { level: 1, name: '组卷' })
    const blueprintList = await screen.findByRole('list', {
      name: '已保存的蓝图列表',
    })
    expect(normalizedText(blueprintList)).toContain('选择题选项乱序')
    expect((await listPaperBlueprints())[0]?.blueprint.shuffleOptions).toBe(true)

    view.unmount()
    render(<App />)
    await screen.findByRole('region', { name: '本地题库' })
    await user.click(await screen.findByRole('button', { name: '组卷' }))
    const currentExams = await screen.findByRole('list', { name: '当前试卷列表' })
    await user.click(within(currentExams).getByRole('button', { name: '继续考试' }))
    await screen.findByRole('heading', { level: 1, name: '随机小测' })
    expect(displayedOptionIds()).toEqual(optionOrder)
    expect(optionMarks()).toEqual(['A', 'B', 'C', 'D'])
    expect((await listPaperExams())[0]?.optionOrders?.['demo-ch01-001']).toEqual(
      optionOrder,
    )
  })
})
