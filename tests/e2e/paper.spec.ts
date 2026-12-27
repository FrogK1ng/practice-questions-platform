import { expect, test, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const demoBankPath = fileURLToPath(
  new URL('../../docs/examples/demo-bank.json', import.meta.url),
)
const demoPaperPath = fileURLToPath(
  new URL('../../docs/examples/demo-paper.json', import.meta.url),
)

async function importDemoBank(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByLabel('题库 JSON 文件', { exact: true }).setInputFiles(demoBankPath)
  await page.getByRole('button', { name: '校验并导入' }).click()
  await expect(
    page.getByRole('region', { name: '导入成功，题库已保存' }),
  ).toBeVisible()
}

async function openPaperCenter(page: Page): Promise<void> {
  await page.getByRole('button', { name: '组卷', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '组卷' })).toBeVisible()
  await expect(
    page.getByRole('heading', { level: 2, name: '按条件随机组卷' }),
  ).toBeVisible()
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth)
}

async function readStats(scope: Locator, label: string): Promise<Record<string, string>> {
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

test('imports a blueprint, runs an exam across reload, submits with self-assessment and records wrong questions', async ({
  page,
}) => {
  await importDemoBank(page)
  await openPaperCenter(page)

  await page
    .getByLabel('蓝图 JSON 文件', { exact: true })
    .setInputFiles(demoPaperPath)
  await page.getByRole('button', { name: '校验并保存蓝图文件' }).click()
  await expect(page.getByText(/蓝图「软件测试基础·示例小测」已保存/)).toBeVisible()
  const blueprintList = page.getByRole('list', { name: '已保存的蓝图列表' })
  const blueprintCard = blueprintList
    .locator('.blueprint-card')
    .filter({ hasText: '软件测试基础·示例小测' })
  await expect(blueprintCard).toContainText('4 个大题')
  await expect(blueprintCard).toContainText('12 分')
  await expect(blueprintCard).not.toContainText('验证关注')
  await blueprintCard.getByRole('button', { name: '生成试卷' }).click()

  await expect(
    page.getByRole('heading', { level: 1, name: '软件测试基础·示例小测' }),
  ).toBeVisible()
  await expect(page.getByText(/考试模式 · 交卷前不显示答案/)).toBeVisible()
  await expect(page.getByText(/回答错误|回答正确/)).toHaveCount(0)
  await expect(page.getByText('正确答案', { exact: true })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await page
    .getByRole('radio', { name: /是否构建了用户真正需要的产品/ })
    .check()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('下列哪些属于黑盒测试技术')

  // Exam progress, including the current question, survives a reload.
  await page.reload()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await openPaperCenter(page)
  const currentExamList = page.getByRole('list', { name: '当前试卷列表' })
  const currentExam = currentExamList.locator('.current-exam-card').filter({
    hasText: '软件测试基础·示例小测',
  })
  await expect(currentExam).toContainText('进行中 · 已答 1 / 4 题')
  await currentExam.getByRole('button', { name: '继续考试' }).click()
  await expect(page.locator('h2.question-stem')).toContainText('下列哪些属于黑盒测试技术')
  await expect(page.locator('.question-meta')).toContainText('第 2 / 4 题')

  await page.getByRole('checkbox', { name: /等价类划分/ }).check()
  await page.getByRole('checkbox', { name: /边界值分析/ }).check()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await page.getByRole('radio', { name: '错误', exact: true }).check()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('简述等价类划分的基本思路')
  await expect(page.getByRole('heading', { name: '对照参考答案', exact: true })).toHaveCount(0)
  await page.getByLabel('你的答案（交卷前可修改）').fill(
    '先划分有效等价类和无效等价类，再设计用例覆盖每个等价类。',
  )
  await expect(page.getByText('正确答案', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: '交卷', exact: true }).click()
  const confirm = page.getByRole('region', { name: '确认交卷' })
  await expect(confirm).toContainText('所有题目均已作答')
  await confirm.getByRole('button', { name: '确认交卷并查看结果' }).click()

  const scorePanel = page.getByRole('region', { name: '考试成绩' })
  await expect(scorePanel).toBeVisible()
  expect(await readStats(scorePanel, '试卷成绩统计')).toEqual({
    客观题答对: '1',
    客观题答错: '2',
    未作答: '0',
    '参考自评 · 会': '0',
    '参考自评 · 模糊': '0',
    '参考自评 · 不会': '0',
    待自评题数: '1',
  })
  await expect(page.locator('.exam-score')).toContainText('当前得分')
  await expect(page.locator('.exam-score')).toContainText('2 / 12 分')
  await expectNoHorizontalOverflow(page)

  await expect(page.locator('h2.question-stem')).toContainText('验证（Verification）')
  await expect(page.getByText(/回答错误。正确答案：A/)).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('下列哪些属于黑盒测试技术')
  await expect(page.getByText(/回答错误。正确答案：A、B、D/)).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /下一题/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('简述等价类划分的基本思路')
  await expect(page.getByRole('heading', { name: '对照参考答案', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '模糊', exact: true }).click()
  await expect(page.getByText(/已自评：模糊/)).toBeVisible()
  await expect(page.locator('.exam-score')).toContainText('最终得分')
  await expect(page.locator('.exam-score')).toContainText('2 / 12 分')
  expect(await readStats(scorePanel, '试卷成绩统计')).toMatchObject({
    '参考自评 · 模糊': '1',
    待自评题数: '0',
  })
  await expect(page.getByRole('button', { name: '会', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: '会', exact: true }).click()
  await expect(page.getByText(/已自评：会/)).toBeVisible()
  expect(await readStats(scorePanel, '试卷成绩统计')).toMatchObject({
    '参考自评 · 会': '1',
    '参考自评 · 模糊': '0',
  })
  await page.getByRole('button', { name: '模糊', exact: true }).click()
  await expect(page.getByText(/已自评：模糊/)).toBeVisible()
  expect(await readStats(scorePanel, '试卷成绩统计')).toMatchObject({
    '参考自评 · 会': '0',
    '参考自评 · 模糊': '1',
  })

  await page.getByRole('button', { name: /返回组卷中心/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: '组卷' })).toBeVisible()
  const finishedExam = page
    .getByRole('list', { name: '当前试卷列表' })
    .locator('.current-exam-card')
    .filter({ hasText: '软件测试基础·示例小测' })
  await expect(finishedExam).toContainText('已交卷 · 得分 2 / 12 分')
  await finishedExam.getByRole('button', { name: '查看结果' }).click()
  await expect(page.getByRole('region', { name: '考试成绩' })).toBeVisible()
  await expect(page.locator('.exam-score')).toContainText('最终得分')
  await page.getByRole('button', { name: /返回组卷中心/ }).click()
  await page.getByRole('button', { name: /返回本地题库/ }).click()

  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await page.getByRole('button', { name: '错题本', exact: true }).click()
  await expect(page.locator('.wrong-card')).toHaveCount(3)
  await expectNoHorizontalOverflow(page)
})

test('quick random grouping reports a shortage atomically and then creates a reusable paper', async ({
  page,
}) => {
  await importDemoBank(page)
  await openPaperCenter(page)

  const titleInput = page.getByLabel('试卷标题', { exact: true })
  const countInput = page.getByLabel('题目数量', { exact: true })
  await titleInput.fill('缺口卷')
  await countInput.fill('2')
  await page.getByRole('button', { name: '生成随机试卷' }).click()
  await expect(
    page.getByRole('heading', { level: 2, name: '整份试卷未生成' }),
  ).toBeVisible()
  await expect(page.getByText(/还缺 1 道/)).toBeVisible()
  await expect(page.locator('.current-exam-card')).toHaveCount(0)
  await expect(page.locator('.blueprint-card')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  await titleInput.fill('随机小测卷')
  await countInput.fill('1')
  await page.getByRole('checkbox', { name: '打乱选择题选项' }).check()
  await page.getByRole('button', { name: '生成随机试卷' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '随机小测卷' })).toBeVisible()
  const optionIds = await page
    .locator('.answer-option input')
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value))
  expect(optionIds.join('')).not.toBe('ABCD')
  expect([...optionIds].sort().join('')).toBe('ABCD')
  await expect(page.locator('.answer-option__key')).toHaveText(['A', 'B', 'C', 'D'])
  await page.getByRole('button', { name: /保存并退出考试/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: '组卷' })).toBeVisible()
  await expect(page.locator('.current-exam-card')).toContainText('进行中 · 已答 0 / 1 题')
  const blueprintList = page.getByRole('list', { name: '已保存的蓝图列表' })
  const blueprintCard = blueprintList
    .locator('.blueprint-card')
    .filter({ hasText: '随机小测卷' })
  await expect(blueprintCard).toHaveCount(1)
  await expect(blueprintCard).toContainText('随机组卷')
  await expect(blueprintCard).toContainText('1 个大题')
  await expect(blueprintCard).toContainText('选择题选项乱序')
  await expectNoHorizontalOverflow(page)

  await page.reload()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await openPaperCenter(page)
  const currentExam = page
    .locator('.current-exam-card')
    .filter({ hasText: '随机小测卷' })
  await currentExam.getByRole('button', { name: '继续考试' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '随机小测卷' })).toBeVisible()
  expect(
    await page
      .locator('.answer-option input')
      .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)),
  ).toEqual(optionIds)
  await expect(page.locator('.answer-option__key')).toHaveText(['A', 'B', 'C', 'D'])
})
