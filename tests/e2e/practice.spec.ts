import { expect, test, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const demoBankPath = fileURLToPath(
  new URL('../../docs/examples/demo-bank.json', import.meta.url),
)

async function openHome(page: Page): Promise<void> {
  await page.goto('/')
}

async function importDemo(page: Page): Promise<void> {
  await page.getByLabel('题库 JSON 文件', { exact: true }).setInputFiles(demoBankPath)
  await page.getByRole('button', { name: '校验并导入' }).click()
  await expect(
    page.getByRole('region', { name: '导入成功，题库已保存' }),
  ).toBeVisible()
}

async function openSetup(page: Page): Promise<void> {
  await page
    .locator('.saved-item')
    .getByRole('button', { name: '开始练习' })
    .click()
  await expect(
    page.getByRole('heading', { level: 1, name: '选择练习范围' }),
  ).toBeVisible()
}

async function startAll(page: Page): Promise<void> {
  await page.getByRole('button', { name: /开始顺序练习/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth)
}

async function readStats(
  scope: Locator,
  label: string,
): Promise<Record<string, string>> {
  return scope
    .locator(`dl[aria-label="${label}"] > div`)
    .evaluateAll((nodes) =>
      Object.fromEntries(
        nodes.map((node) => [
          node.querySelector('dt')?.textContent ?? '',
          node.querySelector('dd')?.textContent ?? '',
        ]),
      ),
    ) as Promise<Record<string, string>>
}

interface PracticeSnapshot {
  session: {
    questionIds: string[]
    completedAt: string | null
    currentIndex: number
    mode: string
  } | null
  records: Array<{
    questionId: string
    inWrongBook: boolean
    wrongCount: number
    lastOutcome: string
    resolution: string | null
  }>
}

async function readPracticeSnapshot(page: Page): Promise<PracticeSnapshot> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('practice-questions-platform')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const sessionRequest = database
        .transaction('practiceSessions', 'readonly')
        .objectStore('practiceSessions')
        .get('demo-software-testing')
      const recordRequest = database
        .transaction('learningRecords', 'readonly')
        .objectStore('learningRecords')
        .getAll()
      const [session, records] = await Promise.all([
        new Promise<any>((resolve, reject) => {
          sessionRequest.onsuccess = () => resolve(sessionRequest.result)
          sessionRequest.onerror = () => reject(sessionRequest.error)
        }),
        new Promise<any[]>((resolve, reject) => {
          recordRequest.onsuccess = () => resolve(recordRequest.result)
          recordRequest.onerror = () => reject(recordRequest.error)
        }),
      ])
      return {
        session: session
          ? {
              questionIds: session.questionIds,
              completedAt: session.completedAt ?? null,
              currentIndex: session.currentIndex,
              mode: session.mode,
            }
          : null,
        records: records
          .filter((record) => record.subjectId === 'demo-software-testing')
          .map((record) => ({
            questionId: record.questionId,
            inWrongBook: record.inWrongBook,
            wrongCount: record.wrongCount,
            lastOutcome: record.lastOutcome,
            resolution: record.resolution ?? null,
          })),
      }
    } finally {
      database.close()
    }
  })
}

test('filters a range, completes all four question types, saves feedback and retries wrong questions', async ({
  page,
}) => {
  await openHome(page)
  await importDemo(page)
  await openSetup(page)

  const count = page.locator('.setup-match__count')
  await expect(count).toContainText('4')
  await expect(count).toContainText('道题匹配当前范围')

  await page.getByRole('checkbox', { name: /单选题/ }).check()
  await expect(count).toContainText('1')
  await expect(count).not.toContainText('4')
  await page.getByRole('checkbox', { name: /第2章 黑盒测试/ }).check()
  await expect(count).toContainText('0')
  await expect(page.getByText(/当前范围没有匹配题目/)).toBeVisible()
  await expect(page.getByRole('button', { name: /开始顺序练习/ })).toBeDisabled()
  await expectNoHorizontalOverflow(page)

  await page.getByRole('checkbox', { name: /第2章 黑盒测试/ }).uncheck()
  await page.getByRole('checkbox', { name: /单选题/ }).uncheck()
  await expect(count).toContainText('4')
  await page.getByRole('button', { name: /开始顺序练习/ }).click()

  // Single choice: wrong answer, immediate correct answer and explanation.
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await expect(page.getByText('第 1 / 4 题')).toBeVisible()
  await page.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答错误。正确答案：A/)).toBeVisible()
  await expect(page.getByText('A. 是否按照需求正确地构建了产品')).toBeVisible()
  await expect(page.getByText(/验证关注“是否正确地构建产品”/)).toBeVisible()
  await expect(page.getByRole('radio', { name: /是否构建了用户真正需要的产品/ })).toBeDisabled()
  await page.getByRole('button', { name: /下一题/ }).click()

  // True/false: correct.
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await page.getByRole('radio', { name: '错误', exact: true }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()

  // Multiple choice: a proper subset must be wrong (no partial credit).
  await expect(page.locator('h2.question-stem')).toContainText('下列哪些属于黑盒测试技术')
  await page.getByRole('checkbox', { name: /等价类划分/ }).check()
  await page.getByRole('checkbox', { name: /边界值分析/ }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答错误。正确答案：A、B、D/)).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()

  // Short answer: reference is hidden until submission, then self-assess.
  await expect(page.locator('h2.question-stem')).toContainText('简述等价类划分的基本思路')
  await expect(page.getByRole('heading', { name: '对照参考答案', exact: true })).toHaveCount(0)
  await page
    .getByLabel('你的答案', { exact: true })
    .fill('把输入域划分为有效等价类和无效等价类，并覆盖每个等价类。')
  await page.getByRole('button', { name: '提交并查看参考答案' }).click()
  await expect(page.getByRole('heading', { name: '对照参考答案', exact: true })).toBeVisible()
  await expect(page.getByText(/把输入域划分为若干个互不相交的等价类/)).toBeVisible()
  await expect(page.getByText(/评分要点：划分等价类/)).toBeVisible()
  await expect(page.getByRole('button', { name: '查看本轮结果' })).toBeDisabled()
  await page.getByRole('button', { name: '模糊', exact: true }).click()
  await expect(page.getByText(/已自评：模糊/)).toBeVisible()
  await expect(page.getByRole('button', { name: '查看本轮结果' })).toBeEnabled()
  await page.getByRole('button', { name: '查看本轮结果' }).click()

  await expect(
    page.getByRole('heading', { level: 1, name: '这一轮练完了。' }),
  ).toBeVisible()
  const summary = page.getByRole('region', { name: '作答统计' })
  expect(await readStats(summary, '本轮作答统计')).toEqual({
    客观题答对: '1',
    客观题答错: '2',
    '参考自评 · 会': '0',
    '参考自评 · 模糊': '1',
    '参考自评 · 不会': '0',
    需要复习: '3',
  })
  await expect(
    summary.getByRole('button', { name: '只重做错题（3 道）' }),
  ).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const snapshot = await readPracticeSnapshot(page)
  expect(snapshot.session?.completedAt).not.toBeNull()
  expect(snapshot.session?.questionIds).toEqual([
    'demo-ch01-001',
    'demo-ch01-002',
    'demo-ch02-001',
    'demo-ch02-002',
  ])
  expect(snapshot.records).toHaveLength(4)
  expect(
    snapshot.records
      .filter((record) => record.inWrongBook)
      .map((record) => record.questionId)
      .sort(),
  ).toEqual(['demo-ch01-001', 'demo-ch02-001', 'demo-ch02-002'])

  await page.getByRole('button', { name: '只重做错题（3 道）' }).click()
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await expect(page.getByText('第 1 / 3 题')).toBeVisible()
  const retried = await readPracticeSnapshot(page)
  expect(retried.session).toMatchObject({
    questionIds: ['demo-ch01-001', 'demo-ch02-001', 'demo-ch02-002'],
    completedAt: null,
    currentIndex: 0,
  })
})

test('keeps answered progress, current question and feedback after a reload', async ({
  page,
}) => {
  await openHome(page)
  await importDemo(page)
  await openSetup(page)
  await startAll(page)

  await page
    .getByRole('radio', { name: /是否按照需求正确地构建了产品/ })
    .check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')

  await page.reload()
  await expect(page.locator('.saved-item__progress')).toContainText(
    '练习进行中 · 已完成 1 / 4 题',
  )
  await page.locator('.saved-item').getByRole('button', { name: '继续练习' }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await expect(page.getByText('第 2 / 4 题')).toBeVisible()
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: /上一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  const previousAnswer = page.getByRole('radio', {
    name: /是否按照需求正确地构建了产品/,
  })
  await expect(previousAnswer).toBeChecked()
  await expect(previousAnswer).toBeDisabled()
})

test('offers reverse, random and custom modes and keeps a random round order after reload', async ({
  page,
}) => {
  await openHome(page)
  await importDemo(page)
  await openSetup(page)
  await expect(page.getByRole('radio', { name: /顺序刷题/ })).toBeChecked()

  await page.getByRole('radio', { name: /倒序刷题/ }).check()
  await page.getByRole('button', { name: /开始倒序练习（4 道）/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('简述等价类划分的基本思路')
  let snapshot = await readPracticeSnapshot(page)
  expect(snapshot.session).toMatchObject({
    mode: 'reverse',
    questionIds: [
      'demo-ch02-002',
      'demo-ch02-001',
      'demo-ch01-002',
      'demo-ch01-001',
    ],
    currentIndex: 0,
  })
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: /退出练习/ }).click()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await page.locator('.saved-item').getByRole('button', { name: '重新选择范围' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '选择练习范围' })).toBeVisible()
  await expect(page.getByRole('radio', { name: /倒序刷题/ })).toBeChecked()

  await page.getByRole('radio', { name: /自定义刷题/ }).check()
  await page
    .getByRole('button', { name: /加入自定义列表：简述等价类划分的基本思路/ })
    .click()
  await page
    .getByRole('button', { name: /加入自定义列表：下列哪一项最贴切地描述了/ })
    .click()
  const selectedList = page.getByRole('list', { name: '已选自定义题目顺序' })
  await expect(selectedList.locator('li')).toHaveCount(2)
  await expect(selectedList.locator('li').nth(0)).toContainText('简述等价类划分的基本思路')
  await expect(selectedList.locator('li').nth(1)).toContainText('验证（Verification）')
  await page.getByRole('button', { name: /上移第 2 位：/ }).click()
  await expect(selectedList.locator('li').nth(0)).toContainText('验证（Verification）')
  await expect(selectedList.locator('li').nth(1)).toContainText('简述等价类划分的基本思路')
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: /重新开始并替换进度（2 道）/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  snapshot = await readPracticeSnapshot(page)
  expect(snapshot.session).toMatchObject({
    mode: 'custom',
    questionIds: ['demo-ch01-001', 'demo-ch02-002'],
  })

  await page.getByRole('button', { name: /退出练习/ }).click()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await page.locator('.saved-item').getByRole('button', { name: '重新选择范围' }).click()
  await expect(page.getByRole('radio', { name: /自定义刷题/ })).toBeChecked()
  await expect(page.getByRole('list', { name: '已选自定义题目顺序' }).locator('li')).toHaveCount(2)
  await page.getByRole('radio', { name: /乱序刷题/ }).check()
  await page.getByRole('button', { name: /重新开始并替换进度（4 道）/ }).click()
  await expect(page.getByText('第 1 / 4 题')).toBeVisible()

  snapshot = await readPracticeSnapshot(page)
  expect(snapshot.session?.mode).toBe('random')
  expect(snapshot.session?.questionIds).toHaveLength(4)
  expect(new Set(snapshot.session?.questionIds).size).toBe(4)
  const randomOrder = snapshot.session?.questionIds
  expect([...(randomOrder ?? [])].sort()).toEqual([
    'demo-ch01-001',
    'demo-ch01-002',
    'demo-ch02-001',
    'demo-ch02-002',
  ])
  await expectNoHorizontalOverflow(page)

  await page.reload()
  await expect(page.locator('.saved-item__progress')).toContainText('练习进行中')
  await expect(page.locator('.saved-item__progress')).toContainText('乱序')
  let afterReload = await readPracticeSnapshot(page)
  expect(afterReload.session?.questionIds).toEqual(randomOrder)
  expect(afterReload.session?.mode).toBe('random')
  expect(afterReload.session?.currentIndex).toBe(0)
  await page.locator('.saved-item').getByRole('button', { name: '继续练习' }).click()
  await expect(page.getByText('第 1 / 4 题')).toBeVisible()
  afterReload = await readPracticeSnapshot(page)
  expect(afterReload.session?.questionIds).toEqual(randomOrder)
})

test('collects and filters wrong questions, redoes them, and persists mastered or removed states', async ({
  page,
}) => {
  await openHome(page)
  await importDemo(page)
  await openSetup(page)
  await page.getByRole('button', { name: /开始顺序练习/ }).click()

  // Make two mistakes: single choice and true/false, both from chapter 1.
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await page.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答错误。正确答案：A/)).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await page.getByRole('radio', { name: '正确', exact: true }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答错误。正确答案：错误/)).toBeVisible()
  await page.getByRole('button', { name: /退出练习/ }).click()

  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await page.getByRole('button', { name: '错题本', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '错题本' })).toBeVisible()
  await expect(page.locator('.wrong-card')).toHaveCount(2)
  await expect(page.getByLabel('科目', { exact: true })).toHaveValue('demo-software-testing')
  const matchCount = page.locator('.setup-match__count')
  await expect(matchCount).toContainText('2')
  await expect(matchCount).toContainText('道错题符合当前筛选')
  await expectNoHorizontalOverflow(page)

  await page.getByRole('checkbox', { name: /单选题/ }).check()
  await expect(matchCount).toContainText('1')
  await expect(page.locator('.wrong-card')).toHaveCount(1)
  await expect(page.locator('.wrong-card')).toContainText('验证（Verification）')
  await page.getByRole('checkbox', { name: /第2章 黑盒测试/ }).check()
  await expect(matchCount).toContainText('0')
  await expect(page.getByText(/当前筛选没有错题/)).toBeVisible()
  await expect(page.getByRole('button', { name: /开始错题练习/ })).toBeDisabled()
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.locator('.wrong-card')).toHaveCount(2)
  await page.getByRole('checkbox', { name: /覆盖准则/ }).check()
  await expect(matchCount).toContainText('1')
  await expect(page.locator('.wrong-card')).toContainText('语句覆盖率达到')
  await page.getByRole('button', { name: '清除筛选' }).click()
  await expect(page.locator('.wrong-card')).toHaveCount(2)

  const firstCard = page.locator('.wrong-card').filter({ hasText: '验证（Verification）' })
  await firstCard.getByRole('button', { name: '重做这道题' }).click()
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await page.getByRole('radio', { name: /是否按照需求正确地构建了产品/ }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '查看本轮结果' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '这一轮练完了。' })).toBeVisible()
  await page.getByRole('button', { name: /返回本地题库/ }).click()

  await page.getByRole('button', { name: '错题本', exact: true }).click()
  await expect(page.locator('.wrong-card')).toHaveCount(2)
  let snapshot = await readPracticeSnapshot(page)
  expect(snapshot.records.find((record) => record.questionId === 'demo-ch01-001')).toMatchObject({
    inWrongBook: true,
    lastOutcome: 'correct',
    wrongCount: 1,
  })

  const firstCardAgain = page.locator('.wrong-card').filter({ hasText: '验证（Verification）' })
  await firstCardAgain.getByRole('button', { name: '标记已掌握' }).click()
  await expect(page.getByText(/已标记为.*已掌握/)).toBeVisible()
  await expect(page.locator('.wrong-card')).toHaveCount(1)
  snapshot = await readPracticeSnapshot(page)
  expect(snapshot.records.find((record) => record.questionId === 'demo-ch01-001')).toMatchObject({
    inWrongBook: false,
    resolution: 'mastered',
  })

  await page.getByRole('button', { name: '开始错题练习（1 道）' }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await expect(page.getByText('第 1 / 1 题')).toBeVisible()
  snapshot = await readPracticeSnapshot(page)
  expect(snapshot.session).toMatchObject({
    questionIds: ['demo-ch01-002'],
    mode: 'sequential',
    completedAt: null,
  })
  await page.getByRole('button', { name: /退出练习/ }).click()
  await page.getByRole('button', { name: '错题本', exact: true }).click()
  await expect(page.getByText(/当前科目还有一轮未完成的练习/)).toBeVisible()
  await expect(page.locator('.wrong-card')).toHaveCount(1)

  const lastCard = page.locator('.wrong-card').filter({ hasText: '语句覆盖率达到' })
  await lastCard.getByRole('button', { name: '移出错题本' }).click()
  await expect(page.getByText('已从错题本移出。')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: '这个科目还没有错题' }),
  ).toBeVisible()
  await expect(page.locator('.wrong-card')).toHaveCount(0)
  snapshot = await readPracticeSnapshot(page)
  expect(snapshot.records.find((record) => record.questionId === 'demo-ch01-002')).toMatchObject({
    inWrongBook: false,
    resolution: 'removed',
  })

  await page.reload()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await page.getByRole('button', { name: '错题本', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: '这个科目还没有错题' }),
  ).toBeVisible()
  await expect(page.locator('.wrong-card')).toHaveCount(0)
})

test('shuffles choice options for a new practice round and keeps that order after reload', async ({
  page,
}) => {
  await openHome(page)
  await importDemo(page)
  await openSetup(page)
  const shuffle = page.getByRole('checkbox', { name: '打乱选择题选项' })
  await expect(shuffle).not.toBeChecked()
  await shuffle.check()
  await expectNoHorizontalOverflow(page)
  await startAll(page)

  const optionIds = await page
    .locator('.answer-option input')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
  expect(optionIds.join('')).not.toBe('ABCD')
  expect([...optionIds].sort().join('')).toBe('ABCD')
  await expect(page.locator('.answer-option__key')).toHaveText(['A', 'B', 'C', 'D'])
  await page
    .getByRole('radio', { name: /是否按照需求正确地构建了产品/ })
    .check()
  await page.getByRole('button', { name: '提交答案', exact: true }).click()
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await page.locator('.saved-item').getByRole('button', { name: '继续练习' }).click()
  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  expect(
    await page
      .locator('.answer-option input')
      .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)),
  ).toEqual(optionIds)
  await expect(page.locator('.answer-option__key')).toHaveText(['A', 'B', 'C', 'D'])
  await expectNoHorizontalOverflow(page)
})
