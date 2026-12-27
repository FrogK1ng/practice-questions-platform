import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const demoBankPath = fileURLToPath(
  new URL('../../docs/examples/demo-bank.json', import.meta.url),
)
const demoBankV2Path = fileURLToPath(
  new URL('../../docs/examples/demo-bank-v2.json', import.meta.url),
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

async function startSequentialPractice(page: Page): Promise<void> {
  const savedCard = page
    .locator('.saved-item')
    .filter({ hasText: '软件测试基础（格式示例）' })
  await savedCard.getByRole('button', { name: '开始练习' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: '选择练习范围' }),
  ).toBeVisible()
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

async function recordShortcut(
  page: Page,
  label: string,
  keys: string,
): Promise<void> {
  const dialog = page.getByRole('dialog', { name: '设置' })
  await dialog.getByRole('button', { name: `录入「${label}」快捷键` }).click()
  await expect(dialog.getByText(/请按下想设置的按键/)).toBeVisible()
  await page.keyboard.press(keys)
  await expect(
    dialog.getByRole('button', { name: `更改「${label}」快捷键` }),
  ).toBeVisible()
}

test('settings disable snow, record Space as the next shortcut and persist both', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.locator('.snowfall')).toHaveCount(1)
  await importDemoBank(page)
  await startSequentialPractice(page)
  await expect(page.locator('.shortcut-key')).toHaveCount(0)

  await page
    .getByRole('radio', { name: /是否构建了用户真正需要的产品/ })
    .check()
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.shortcut-binding-row__unbound')).toHaveCount(11)
  await dialog.getByRole('checkbox', { name: /显示淡淡的雪花/ }).uncheck()
  await expect(page.locator('.snowfall')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  await dialog.getByRole('button', { name: '录入「下一题」快捷键' }).click()
  await expect(dialog.getByText(/请按下想设置的按键/)).toBeVisible()
  await page.keyboard.press('Space')
  await expect(dialog.locator('kbd.shortcut-key')).toHaveText('空格')
  await expectNoHorizontalOverflow(page)
  await dialog.getByRole('button', { name: '关闭设置' }).click()
  await expect(dialog).toHaveCount(0)

  // The draft selection survives the modal.
  await expect(
    page.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }),
  ).toBeChecked()
  await expect(page.locator('.question-nav__hint')).toContainText('下一题快捷键：空格')
  await page.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答错误。正确答案：A/)).toBeVisible()
  await page.locator('h2.question-stem').focus()
  await page.keyboard.press('Space')
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await expect(page.locator('.practice-progress__text')).toContainText('第 2 / 4 题')

  await page.reload()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()
  await expect(page.locator('.snowfall')).toHaveCount(0)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialogAfterReload = page.getByRole('dialog', { name: '设置' })
  await expect(dialogAfterReload.locator('kbd.shortcut-key')).toHaveText('空格')
  await expect(
    dialogAfterReload.getByRole('checkbox', { name: /显示淡淡的雪花/ }),
  ).not.toBeChecked()
  await dialogAfterReload.getByRole('button', { name: '清除「下一题」快捷键' }).click()
  await expect(dialogAfterReload.locator('.shortcut-binding-row__unbound')).toHaveCount(11)
  await dialogAfterReload.getByRole('button', { name: '关闭设置' }).click()
  await expect(page.getByRole('button', { name: '设置', exact: true })).toBeVisible()
})

test('question bank auto/manual marks and paper generation exclusion with an ignore override', async ({
  page,
}) => {
  await importDemoBank(page)
  await startSequentialPractice(page)
  await page.getByRole('radio', { name: /是否构建了用户真正需要的产品/ }).check()
  await page.getByRole('button', { name: '提交答案' }).click()
  await expect(page.getByText(/回答错误。正确答案：A/)).toBeVisible()
  await page.getByRole('button', { name: /退出练习/ }).click()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()

  await page.getByRole('button', { name: '题库', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '题库浏览' })).toBeVisible()
  await expect(page.locator('.qbank-summary')).toContainText('已标记已做过 1 道')
  const firstCard = page.locator('li[data-question-id="demo-ch01-001"]')
  await expect(firstCard.getByRole('checkbox', { name: '已做过' })).toBeChecked()
  await firstCard.getByText('查看选项、答案与解析').click()
  await expect(firstCard.getByText('A. 是否按照需求正确地构建了产品')).toBeVisible()

  await firstCard.getByRole('checkbox', { name: '已做过' }).uncheck()
  await expect(page.locator('.qbank-summary')).toContainText('已标记已做过 0 道')
  await expect(firstCard.getByRole('checkbox', { name: '已做过' })).not.toBeChecked()
  await firstCard.getByRole('checkbox', { name: '已做过' }).check()
  await expect(page.locator('.qbank-summary')).toContainText('已标记已做过 1 道')
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: /返回本地题库/ }).click()
  await page.getByRole('button', { name: '组卷', exact: true }).click()
  await expect(page.locator('.paper-done-policy')).toContainText(
    '当前共有 1 道题被标记为已做过',
  )
  await expect(page.locator('.quick-availability')).toContainText('当前条件可用 0 道题')
  await expect(page.locator('.quick-availability')).toContainText(
    '已按默认规则排除 1 道已做过的题',
  )

  await page.getByRole('button', { name: '生成随机试卷' }).click()
  await expect(
    page.getByRole('heading', { level: 2, name: '整份试卷未生成' }),
  ).toBeVisible()
  await expect(page.getByText(/还缺 1 道/)).toBeVisible()
  await expect(page.locator('.current-exam-card')).toHaveCount(0)
  await expect(page.locator('.blueprint-card')).toHaveCount(0)

  await page.getByRole('checkbox', { name: /无视已做标记/ }).check()
  await expect(page.locator('.quick-availability')).toContainText('当前条件可用 1 道题')
  await expect(page.locator('.quick-availability')).toContainText(
    '已无视标记：包含 1 道已做过的题',
  )
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: '生成随机试卷' }).click()
  await expect(page.getByRole('heading', { level: 1, name: '随机小测' })).toBeVisible()
  await page.getByRole('button', { name: /保存并退出考试/ }).click()
  await page.getByRole('button', { name: /返回本地题库/ }).click()
  await page.getByRole('button', { name: '题库', exact: true }).click()
  await expect(
    page.locator('li[data-question-id="demo-ch01-001"]').getByRole('checkbox', {
      name: '已做过',
    }),
  ).toBeChecked()
})

test('exam next shortcut works after a pointer-selected answer', async ({ page }) => {
  await importDemoBank(page)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '设置' })
  await dialog.getByRole('button', { name: '录入「下一题」快捷键' }).click()
  await page.keyboard.press('Space')
  await expect(dialog.locator('kbd.shortcut-key')).toHaveText('空格')
  await dialog.getByRole('button', { name: '关闭设置' }).click()

  await page.getByRole('button', { name: '组卷', exact: true }).click()
  await page
    .getByLabel('蓝图 JSON 文件', { exact: true })
    .setInputFiles(demoPaperPath)
  await page.getByRole('button', { name: '校验并保存蓝图文件' }).click()
  const blueprintCard = page
    .locator('.blueprint-card')
    .filter({ hasText: '软件测试基础·示例小测' })
  await blueprintCard.getByRole('button', { name: '生成试卷' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: '软件测试基础·示例小测' }),
  ).toBeVisible()
  await page
    .getByRole('radio', { name: /是否构建了用户真正需要的产品/ })
    .check()
  await page.keyboard.press('Space')
  await expect(page.locator('h2.question-stem')).toContainText('下列哪些属于黑盒测试技术')
  await expect(page.locator('.question-meta')).toContainText('第 2 / 4 题')
})

test('submit, option A–D and true/false shortcuts drive a practice round', async ({
  page,
}) => {
  await importDemoBank(page)
  await startSequentialPractice(page)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible()
  await recordShortcut(page, '下一题', 'Space')
  await recordShortcut(page, '提交答案', 'Control+Enter')
  await recordShortcut(page, '选项 A', 'a')
  await recordShortcut(page, '选项 B', 'b')
  await recordShortcut(page, '选项 C', 'c')
  await recordShortcut(page, '选项 D', 'd')
  await recordShortcut(page, '选择“正确”', 't')
  await recordShortcut(page, '选择“错误”', 'f')
  await recordShortcut(page, '自评“会”', 'j')
  await recordShortcut(page, '自评“模糊”', 'k')
  await recordShortcut(page, '自评“不会”', 'l')
  await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '关闭设置' }).click()
  await expect(page.getByRole('dialog', { name: '设置' })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)

  await page.locator('h2.question-stem').focus()
  await page.keyboard.press('a')
  await expect(
    page.getByRole('radio', { name: /是否按照需求正确地构建了产品/ }),
  ).toBeChecked()
  await page.keyboard.press('Control+Enter')
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.keyboard.press('Space')

  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await page.keyboard.press('f')
  await expect(page.getByRole('radio', { name: '错误', exact: true })).toBeChecked()
  await page.keyboard.press('Control+Enter')
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.keyboard.press('Space')

  await expect(page.locator('h2.question-stem')).toContainText('下列哪些属于黑盒测试技术')
  await page.keyboard.press('c')
  await expect(page.getByRole('checkbox', { name: /判定覆盖/ })).toBeChecked()
  await page.keyboard.press('c')
  await expect(page.getByRole('checkbox', { name: /判定覆盖/ })).not.toBeChecked()
  await page.keyboard.press('a')
  await page.keyboard.press('b')
  await page.keyboard.press('d')
  await expect(page.getByRole('checkbox', { name: /等价类划分/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /边界值分析/ })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: /因果图法/ })).toBeChecked()
  await page.keyboard.press('Control+Enter')
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  await page.keyboard.press('Space')

  await expect(page.locator('h2.question-stem')).toContainText('简述等价类划分的基本思路')
  const textarea = page.getByLabel('你的答案', { exact: true })
  await textarea.fill('先划分有效等价类和无效等价类，再分别覆盖。')
  await textarea.focus()
  await page.keyboard.press('Control+Enter')
  await expect(
    page.getByRole('heading', { level: 3, name: '对照参考答案', exact: true }),
  ).toBeVisible()
  await expect(page.getByLabel('你的作答（已提交）', { exact: true })).toBeDisabled()
  await page.locator('h2.question-stem').focus()
  await page.keyboard.press('k')
  await expect(page.getByText(/已自评：模糊/)).toBeVisible()
  await expect(page.getByRole('button', { name: '会', exact: true })).toBeEnabled()
  await page.keyboard.press('j')
  await expect(page.getByText(/已自评：会/)).toBeVisible()
  await expect(page.getByRole('button', { name: '会', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '模糊', exact: true }).click()
  await expect(page.getByText(/已自评：模糊/)).toBeVisible()
  await expect(page.getByRole('button', { name: '会', exact: true })).toBeEnabled()
  await expectNoHorizontalOverflow(page)
})

test('context-exclusive actions can share a shortcut key', async ({ page }) => {
  await importDemoBank(page)
  await startSequentialPractice(page)
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible()
  await recordShortcut(page, '下一题', 'Space')
  await recordShortcut(page, '提交答案', 'Space')
  await recordShortcut(page, '选项 A', '1')
  await recordShortcut(page, '选择“正确”', '1')
  await expect(page.getByRole('dialog', { name: '设置' })).toContainText(
    '不会同时启用',
  )
  await page.getByRole('dialog', { name: '设置' }).getByRole('button', { name: '关闭设置' }).click()

  await page.locator('h2.question-stem').focus()
  await page.keyboard.press('1')
  await expect(
    page.getByRole('radio', { name: /是否按照需求正确地构建了产品/ }),
  ).toBeChecked()
  // 下一题与提交答案共用空格：未提交时只有提交可用。
  await page.keyboard.press('Space')
  await expect(page.getByText('回答正确', { exact: true })).toBeVisible()
  // 提交后只有下一题可用。
  await page.keyboard.press('Space')
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  // 选择题选项与判断题共用 1：当前是判断题，只触发“正确”。
  await page.keyboard.press('1')
  await expect(page.getByRole('radio', { name: '正确', exact: true })).toBeChecked()
  await page.keyboard.press('Space')
  await expect(page.getByText(/回答错误。正确答案：错误/)).toBeVisible()
})

test('fill-in-the-blank questions can be filtered and practiced separately', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByLabel('题库 JSON 文件', { exact: true }).setInputFiles(demoBankV2Path)
  await page.getByRole('button', { name: '校验并导入' }).click()
  const imported = page.getByRole('region', { name: '导入成功，题库已保存' })
  await expect(imported).toBeVisible()
  await expect(imported.locator('[data-type="fill_blank"]')).toContainText('1道')

  const savedCard = page
    .locator('.saved-item')
    .filter({ hasText: '软件测试基础（格式示例）' })
  await savedCard.getByRole('button', { name: '开始练习' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: '选择练习范围' }),
  ).toBeVisible()
  const fillFilter = page.getByRole('checkbox', { name: /填空题\s*1 道/ })
  await fillFilter.check()
  await expect(page.locator('.setup-match__count')).toContainText('1 道题匹配当前范围')
  await expect(
    page.getByRole('checkbox', { name: /简答题\s*1 道/ }),
  ).not.toBeChecked()
  await expectNoHorizontalOverflow(page)

  await page.getByRole('button', { name: /开始顺序练习（1 道）/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('按照等价类划分')
  await expect(page.locator('.question-meta')).toContainText('填空题')
  await page.getByLabel('你的答案', { exact: true }).fill('等价类')
  await page.getByRole('button', { name: '提交并查看参考答案' }).click()
  await expect(
    page.getByRole('heading', { level: 3, name: '对照参考答案', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('group', { name: '填空题自评' })).toBeVisible()
  await page.getByRole('button', { name: '会', exact: true }).click()
  await expect(page.getByText(/已自评：会/)).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('practice setup excludes done questions by default and supports ignoring marks', async ({
  page,
}) => {
  await importDemoBank(page)
  await page.getByRole('button', { name: '题库', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '题库浏览' })).toBeVisible()
  const firstCard = page.locator('li[data-question-id="demo-ch01-001"]')
  const doneBox = firstCard.getByRole('checkbox', { name: '已做过' })
  await doneBox.check()
  await expect(doneBox).toBeChecked()
  await expect(doneBox).toBeEnabled()
  await page.getByRole('button', { name: /返回本地题库/ }).click()
  await expect(page.getByRole('region', { name: '本地题库' })).toBeVisible()

  const savedCard = page
    .locator('.saved-item')
    .filter({ hasText: '软件测试基础（格式示例）' })
  await savedCard.getByRole('button', { name: '开始练习', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: '选择练习范围' })).toBeVisible()
  await expect(page.locator('.practice-done-policy')).toContainText(
    '新练习默认不包含这些题',
  )
  await expect(page.locator('.setup-match__count')).toContainText('3 道题匹配当前范围')
  await expect(
    page.getByRole('button', { name: /开始顺序练习（3 道）/ }),
  ).toBeVisible()
  await expectNoHorizontalOverflow(page)

  const ignore = page.getByRole('checkbox', { name: /无视已做标记/ })
  await ignore.check()
  await expect(page.locator('.setup-match__count')).toContainText('4 道题匹配当前范围')
  await expect(page.locator('.practice-done-policy')).toContainText('当前无视标记')
  await expect(
    page.getByRole('button', { name: /开始顺序练习（4 道）/ }),
  ).toBeVisible()
  await ignore.uncheck()
  await expect(page.locator('.setup-match__count')).toContainText('3 道题匹配当前范围')

  await page.getByRole('button', { name: /开始顺序练习（3 道）/ }).click()
  await expect(page.locator('h2.question-stem')).toContainText('语句覆盖率达到')
  await expect(page.locator('.practice-progress__text')).toContainText('第 1 / 3 题')
})

test('homepage announcement opens the version history with dates, versions, features and fixes', async ({
  page,
}) => {
  await page.goto('/')
  const announcement = page.getByRole('button', { name: /版本更新公告/ })
  await expect(announcement).toBeVisible()
  await expect(announcement).toContainText('v0.1.9')
  await announcement.click()
  await expect(
    page.getByRole('heading', { level: 1, name: '版本更新公告' }),
  ).toBeVisible()
  const releases = page.locator('.release-note')
  await expect(releases).toHaveCount(10)
  await expect(releases.first()).toContainText('v0.1.9')
  await expect(releases.first()).toContainText('2026-12-27')
  await expect(releases.last()).toContainText('v0.1.0')
  await expect(releases.last()).toContainText('2026-12-25')
  await expect(page.getByRole('heading', { level: 3, name: '新增功能' })).toHaveCount(10)
  await expect(page.getByRole('heading', { level: 3, name: '修复' })).toHaveCount(10)
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: /返回首页/ }).click()
  await expect(page.getByRole('button', { name: /版本更新公告/ })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('homepage import guide explains JSON requirements and offers the demo file', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await page.getByRole('button', { name: '查看 JSON 格式要求' }).click()
  const dialog = page.getByRole('dialog', { name: '题库 JSON 格式要求' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('practice-questions-bank')
  await expect(dialog).toContainText('true_false')
  await expect(dialog).toContainText('fill_blank')
  await expect(dialog).toContainText('未知字段都会报错')
  await expect(dialog.getByRole('link', { name: '下载示例题库 JSON' })).toHaveAttribute(
    'download',
    'demo-bank-v2.json',
  )
  await dialog.getByText('查看示例 JSON').click()
  await expect(dialog.locator('.import-guide-code')).toContainText(
    '"format": "practice-questions-bank"',
  )
  await dialog.getByRole('button', { name: '复制格式要求（给 AI）' }).click()
  await expect(dialog.getByRole('status')).toContainText('已复制格式要求与示例')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('只输出 JSON 对象本身')
  expect(copied).toContain('schemaVersion 为整数 2')
  expect(copied).toContain('fill_blank')
  expect(copied).toContain('"id": "demo-ch02-003"')
  await expectNoHorizontalOverflow(page)
  await dialog.getByRole('button', { name: '关闭说明' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: '查看 JSON 格式要求' })).toBeVisible()
})
