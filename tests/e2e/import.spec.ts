import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

interface DemoQuestion {
  id: string
  type: string
  answer: unknown
  explanation?: string
  [key: string]: unknown
}

interface DemoBank {
  subject: { id: string; name: string; [key: string]: unknown }
  questions: DemoQuestion[]
  [key: string]: unknown
}

const demoBankPath = fileURLToPath(
  new URL('../../docs/examples/demo-bank.json', import.meta.url),
)
const demoBank = JSON.parse(readFileSync(demoBankPath, 'utf8')) as DemoBank

function cloneDemoBank(): DemoBank {
  return structuredClone(demoBank)
}

async function uploadDemo(page: Page): Promise<void> {
  await page.getByLabel('题库 JSON 文件', { exact: true }).setInputFiles(demoBankPath)
  await page.getByRole('button', { name: '校验并导入' }).click()
}

async function uploadJson(
  page: Page,
  name: string,
  value: unknown,
): Promise<void> {
  await page.getByLabel('题库 JSON 文件', { exact: true }).setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(value), 'utf8'),
  })
  await page.getByRole('button', { name: '校验并导入' }).click()
}

async function uploadRaw(
  page: Page,
  name: string,
  text: string,
): Promise<void> {
  await page.getByLabel('题库 JSON 文件', { exact: true }).setInputFiles({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(text, 'utf8'),
  })
  await page.getByRole('button', { name: '校验并导入' }).click()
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

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth)
}

interface StoredSnapshot {
  subjectName: string
  questionCount: number
  firstAnswer: unknown
}

async function readStoredSnapshot(
  page: Page,
  subjectId: string,
): Promise<StoredSnapshot | null> {
  return page.evaluate(async (id) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('practice-questions-platform')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    try {
      const request = database
        .transaction('banks', 'readonly')
        .objectStore('banks')
        .get(id)
      const record = await new Promise<
        | {
            bank: {
              subject: { name: string }
              questions: Array<{ answer: unknown }>
            }
          }
        | undefined
      >((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      if (!record) return null
      return {
        subjectName: record.bank.subject.name,
        questionCount: record.bank.questions.length,
        firstAnswer: record.bank.questions[0]?.answer,
      }
    } finally {
      database.close()
    }
  }, subjectId)
}

const DEMO_NAME = '软件测试基础（格式示例）'
const DEMO_ID = 'demo-software-testing'

test('imports the demo bank, shows counts and persists after reload', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '把题库带进来',
  )
  await expect(
    page.getByText('还没有导入题库。选择上面的 JSON 文件开始。'),
  ).toBeVisible()

  // The header settings trigger, the homepage release announcement card and
  // the file input are the first focusable controls and must all have a
  // visible keyboard focus indicator (not just the default browser ring).
  await page.keyboard.press('Tab')
  const focusDetails = () => page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null
    if (!element) return null
    const style = getComputedStyle(element)
    return {
      tag: element.tagName,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
    }
  })
  const settingsFocus = await focusDetails()
  expect(settingsFocus?.tag).toBe('BUTTON')
  expect(settingsFocus?.outlineStyle).not.toBe('none')
  expect(settingsFocus?.outlineWidth).not.toBe('0px')

  await page.keyboard.press('Tab')
  const announcementFocus = await focusDetails()
  expect(announcementFocus?.tag).toBe('BUTTON')
  expect(announcementFocus?.outlineStyle).not.toBe('none')
  expect(announcementFocus?.outlineWidth).not.toBe('0px')

  await page.keyboard.press('Tab')
  const focus = await focusDetails()
  expect(focus).not.toBeNull()
  expect(focus?.tag).toBe('INPUT')
  expect(focus?.outlineStyle).not.toBe('none')
  expect(focus?.outlineWidth).not.toBe('0px')

  await uploadDemo(page)

  const result = page.getByRole('region', { name: '导入成功，题库已保存' })
  await expect(result).toBeVisible()
  await expect(result).toContainText(DEMO_NAME)
  await expect(result).toContainText(DEMO_ID)
  expect(await readStats(result, '题库统计')).toEqual({
    章节: '2',
    知识点: '3',
    题目: '4',
  })
  expect(await readStats(result, '各题型题量')).toEqual({
    单选题: '1道',
    多选题: '1道',
    判断题: '1道',
    填空题: '0道',
    简答题: '1道',
  })
  await expectNoHorizontalOverflow(page)

  await page.reload()
  const library = page.getByRole('region', { name: '本地题库' })
  const savedCard = library.getByRole('article', { name: DEMO_NAME })
  await expect(savedCard).toBeVisible()
  await expect(
    page.getByRole('region', { name: '导入成功，题库已保存' }),
  ).toHaveCount(0)
  expect(await readStats(savedCard, '各题型题量')).toEqual({
    单选题: '1道',
    多选题: '1道',
    判断题: '1道',
    填空题: '0道',
    简答题: '1道',
  })
  await expectNoHorizontalOverflow(page)
})

test('rejects an invalid bank atomically, locates the field and keeps existing data', async ({
  page,
}) => {
  await page.goto('/')
  await uploadDemo(page)
  await expect(
    page.getByRole('region', { name: '导入成功，题库已保存' }),
  ).toBeVisible()

  const invalid = cloneDemoBank()
  invalid.questions[0].answer = 'E'
  await uploadJson(page, 'broken-bank.json', invalid)

  const error = page.getByRole('region', { name: '整份未导入' })
  await expect(error).toBeVisible()
  await expect(error).toContainText('$.questions[0].answer')
  await expect(error).toContainText('demo-ch01-001')
  await expect(error).toContainText('已有题库保持不变')
  await expect(error).toContainText('answer "E" 不是本题的选项 id')
  await expect(error).toContainText('broken-bank.json')

  expect(await readStoredSnapshot(page, DEMO_ID)).toEqual({
    subjectName: DEMO_NAME,
    questionCount: 4,
    firstAnswer: 'A',
  })
  await expect(
    page
      .getByRole('region', { name: '本地题库' })
      .getByRole('article', { name: DEMO_NAME }),
  ).toBeVisible()

  await page.reload()
  await expect(
    page
      .getByRole('region', { name: '本地题库' })
      .getByRole('article', { name: DEMO_NAME }),
  ).toBeVisible()
})

test('reports malformed JSON with a line and column', async ({ page }) => {
  await page.goto('/')
  await expect(
    page.getByText('还没有导入题库。选择上面的 JSON 文件开始。'),
  ).toBeVisible()

  await uploadRaw(
    page,
    'broken-syntax.json',
    '{\n  "format": "practice-questions-bank",\n}',
  )

  const error = page.getByRole('region', { name: '整份未导入' })
  await expect(error).toBeVisible()
  await expect(error).toContainText('不是有效的 JSON')
  await expect(error).toContainText('第 3 行')
  await expect(error).toContainText('$')
  await expect(error).toContainText('broken-syntax.json')
})

test('shows the update diff and replaces an existing subject only after confirmation', async ({
  page,
}) => {
  await page.goto('/')
  await uploadDemo(page)
  await expect(
    page.getByRole('region', { name: '导入成功，题库已保存' }),
  ).toBeVisible()

  const updated = cloneDemoBank()
  updated.subject.name = '软件测试基础（更新版）'
  updated.questions[0].explanation = '更新后的解析'
  updated.questions = updated.questions.filter(
    (question) => question.id !== 'demo-ch02-002',
  )

  await uploadJson(page, 'demo-bank-v2.json', updated)
  const pending = page.getByRole('region', {
    name: '本地已有「软件测试基础（格式示例）」',
  })
  await expect(pending).toBeVisible()
  await expect(pending).toContainText('软件测试基础（更新版）')
  await expect(pending).toContainText(
    '新增 0 道，删除 1 道，修改 1 道，未变 2 道',
  )
  await expect(pending).toContainText('简答题')
  expect(await readStoredSnapshot(page, DEMO_ID)).toEqual({
    subjectName: DEMO_NAME,
    questionCount: 4,
    firstAnswer: 'A',
  })

  await pending.getByRole('button', { name: '取消' }).click()
  await expect(
    page.getByText('已取消更新，本地题库保持不变。'),
  ).toBeVisible()
  await expect(pending).toHaveCount(0)
  expect(await readStoredSnapshot(page, DEMO_ID)).toEqual({
    subjectName: DEMO_NAME,
    questionCount: 4,
    firstAnswer: 'A',
  })

  await uploadJson(page, 'demo-bank-v2.json', updated)
  await expect(pending).toBeVisible()
  await pending.getByRole('button', { name: '确认替换题库' }).click()

  const success = page.getByRole('region', {
    name: '导入成功，已替换本地题库',
  })
  await expect(success).toBeVisible()
  await expect(success).toContainText('软件测试基础（更新版）')
  expect(await readStats(success, '题库统计')).toEqual({
    章节: '2',
    知识点: '3',
    题目: '3',
  })
  expect(await readStats(success, '各题型题量')).toEqual({
    单选题: '1道',
    多选题: '1道',
    判断题: '1道',
    填空题: '0道',
    简答题: '0道',
  })
  expect(await readStoredSnapshot(page, DEMO_ID)).toEqual({
    subjectName: '软件测试基础（更新版）',
    questionCount: 3,
    firstAnswer: 'A',
  })

  await page.reload()
  await expect(
    page
      .getByRole('region', { name: '本地题库' })
      .getByRole('article', { name: '软件测试基础（更新版）' }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: '本地题库' })
      .getByRole('article', { name: DEMO_NAME }),
  ).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
})
