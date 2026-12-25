import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import App from './App'
import { cloneDemoBank } from './test/demoFixture'
import { BANK_DB_NAME, listStoredBanks } from './storage/bankRepository'
import {
  listLearningRecords,
  listPracticeSessions,
} from './storage/practiceRepository'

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
    await user.click(resultButton)

    await screen.findByRole('heading', { level: 1, name: '这一轮练完了。' })
    const summaryPanel = screen.getByRole('region', { name: '作答统计' })
    expect(statValue(summaryPanel, '客观题答对')).toBe('1')
    expect(statValue(summaryPanel, '客观题答错')).toBe('2')
    expect(statValue(summaryPanel, '简答自评 · 会')).toBe('0')
    expect(statValue(summaryPanel, '简答自评 · 模糊')).toBe('1')
    expect(statValue(summaryPanel, '简答自评 · 不会')).toBe('0')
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
