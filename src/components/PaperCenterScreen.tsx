import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import {
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  type QuestionType,
} from '../domain/bank'
import {
  PAPER_BLUEPRINT_SCHEMA_VERSION,
  parsePaperBlueprintBytes,
  parsePaperBlueprintText,
  validatePaperBlueprint,
  validatePaperBlueprintReferences,
  type PaperBlueprint,
  type PaperSectionOrder,
} from '../domain/blueprint'
import type { ShortcutBindings } from '../domain/keyboard'
import {
  blueprintQuestionCount,
  blueprintTotalPoints,
  generatePaperExam,
  getExamQuestionIds,
  getMissingExamQuestionIds,
  summarizePaperExam,
  type PaperExam,
} from '../domain/paper'
import {
  getKnowledgePointGroups,
  getMatchingQuestions,
} from '../domain/practice'
import {
  doneQuestionIds,
  type QuestionMarkRecord,
} from '../domain/questionMarks'
import type { ValidationIssue } from '../domain/validateBank'
import type { StoredBank } from '../storage/bankRepository'
import {
  deletePaperBlueprint,
  listPaperBlueprints,
  listPaperExams,
  savePaperBlueprint,
  savePaperExam,
  type PaperBlueprintOrigin,
  type StoredPaperBlueprint,
} from '../storage/paperRepository'
import { listQuestionMarks } from '../storage/questionMarkRepository'
import { IssueList } from './IssueList'
import { OptionShuffleToggle } from './OptionShuffleToggle'
import { PaperExamRunner } from './PaperExamRunner'

interface PaperCenterScreenProps {
  banks: StoredBank[]
  onBack: () => void
  shortcuts: ShortcutBindings
  shortcutsEnabled: boolean
}

interface CenterData {
  blueprints: StoredPaperBlueprint[]
  exams: PaperExam[]
  marks: QuestionMarkRecord[]
}

interface QuickState {
  subjectId: string
  title: string
  type: QuestionType
  chapterIds: string[]
  knowledgePointIds: string[]
  count: string
  points: string
  order: PaperSectionOrder
  timeLimit: string
  shuffleOptions: boolean
}

interface PendingGenerate {
  blueprint: PaperBlueprint
  saveBlueprint: boolean
  origin: PaperBlueprintOrigin
  existingExamId: string
}

const ORDER_LABELS: Record<PaperSectionOrder, string> = {
  sequential: '顺序',
  reverse: '倒序',
  random: '乱序',
}

function initialQuickState(bank: StoredBank | undefined): QuickState {
  return {
    subjectId: bank?.subjectId ?? '',
    title: '随机小测',
    type: 'single_choice',
    chapterIds: [],
    knowledgePointIds: [],
    count: '1',
    points: '1',
    order: 'random',
    timeLimit: '',
    shuffleOptions: false,
  }
}

function toggleArray(values: readonly string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value]
}

function newExamId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `exam-${crypto.randomUUID()}`
  }
  return `exam-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function scrollToTop(): void {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== ''
    ? error.message
    : fallback
}

function replaceExam(exams: PaperExam[], incoming: PaperExam): PaperExam[] {
  return [incoming, ...exams.filter((exam) => exam.subjectId !== incoming.subjectId)]
}

function parsePointCount(value: string): number | null {
  if (value.trim() === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return null
  if (Math.abs(number * 100 - Math.round(number * 100)) > 1e-7) return null
  return number
}

function parsePositiveInteger(value: string): number | null {
  if (value.trim() === '') return null
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

export function PaperCenterScreen({
  banks,
  onBack,
  shortcuts,
  shortcutsEnabled,
}: PaperCenterScreenProps) {
  const [data, setData] = useState<CenterData | null>(null)
  const [refreshToken, setRefreshToken] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [exam, setExam] = useState<PaperExam | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [generationIssues, setGenerationIssues] = useState<ValidationIssue[]>([])
  const [generating, setGenerating] = useState(false)
  const [pendingGenerate, setPendingGenerate] = useState<PendingGenerate | null>(null)
  const [quickError, setQuickError] = useState<string | null>(null)
  const [quick, setQuick] = useState<QuickState>(() => initialQuickState(banks[0]))
  const [importText, setImportText] = useState('')
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importIssues, setImportIssues] = useState<ValidationIssue[] | null>(null)
  const [importBusy, setImportBusy] = useState(false)
  const [ignoreDoneMark, setIgnoreDoneMark] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    Promise.all([listPaperBlueprints(), listPaperExams(), listQuestionMarks()])
      .then(([blueprints, exams, marks]) => {
        if (!active) return
        setData({ blueprints, exams, marks })
        setLoadError(null)
      })
      .catch((error: unknown) => {
        if (!active) return
        setData(null)
        setLoadError(
          `读取组卷数据失败：${errorText(error, '请刷新页面后重试。')}`,
        )
      })
    return () => {
      active = false
    }
  }, [refreshToken])

  const quickBankRecord =
    banks.find((bank) => bank.subjectId === quick.subjectId) ?? banks[0]
  const quickBank = quickBankRecord?.bank
  const quickKnowledgePointGroups =
    quickBank === undefined ? [] : getKnowledgePointGroups(quickBank, quick.chapterIds)
  const quickFilters = {
    types: [quick.type],
    chapterIds: quick.chapterIds,
    knowledgePointIds: quick.knowledgePointIds,
  }
  const quickMatched =
    quickBank === undefined ? [] : getMatchingQuestions(quickBank, quickFilters)
  const quickDoneIds = doneQuestionIds(
    data?.marks ?? [],
    quickBankRecord?.subjectId ?? '',
  )
  const quickDoneMatched = quickMatched.filter((question) =>
    quickDoneIds.has(question.id),
  ).length
  const quickAvailable = ignoreDoneMark
    ? quickMatched.length
    : quickMatched.length - quickDoneMatched
  const markedDoneTotal =
    data === null
      ? 0
      : banks.reduce((total, bankRecord) => {
          const done = doneQuestionIds(data.marks, bankRecord.subjectId)
          return (
            total +
            bankRecord.bank.questions.filter((question) => done.has(question.id))
              .length
          )
        }, 0)
  const quickCountPreview = parsePositiveInteger(quick.count) ?? 0
  const pendingExam =
    pendingGenerate === null
      ? undefined
      : data?.exams.find((candidate) => candidate.examId === pendingGenerate.existingExamId)

  function patchQuick(patch: Partial<QuickState>) {
    setQuick((previous) => ({ ...previous, ...patch }))
    setQuickError(null)
    setPendingGenerate(null)
  }

  function changeQuickSubject(subjectId: string) {
    const record = banks.find((candidate) => candidate.subjectId === subjectId)
    setQuick(initialQuickState(record ?? banks[0]))
    setQuickError(null)
    setGenerationIssues([])
    setPendingGenerate(null)
  }

  function toggleQuickChapter(chapterId: string) {
    setQuick((previous) => {
      const chapterIds = toggleArray(previous.chapterIds, chapterId)
      const bank = banks.find((candidate) => candidate.subjectId === previous.subjectId)?.bank
      const allowed = new Set(
        bank?.knowledgePoints
          .filter((knowledgePoint) => chapterIds.includes(knowledgePoint.chapterId))
          .map((knowledgePoint) => knowledgePoint.id) ?? [],
      )
      return {
        ...previous,
        chapterIds,
        knowledgePointIds:
          chapterIds.length === 0
            ? previous.knowledgePointIds
            : previous.knowledgePointIds.filter((id) => allowed.has(id)),
      }
    })
    setQuickError(null)
    setPendingGenerate(null)
  }

  function handleIgnoreDoneChange(checked: boolean) {
    setIgnoreDoneMark(checked)
    setGenerationIssues([])
    setPendingGenerate(null)
    setQuickError(null)
  }

  function handleExamExit() {
    setExam(null)
    setRefreshToken((value) => value + 1)
    scrollToTop()
  }

  if (exam !== null) {
    const bankRecord = banks.find((candidate) => candidate.subjectId === exam.subjectId)
    if (bankRecord === undefined) {
      return (
        <main className="shell practice-main papers-main">
          <nav className="screen-nav" aria-label="页面导航">
            <button type="button" className="text-button" onClick={handleExamExit}>
              ← 返回组卷中心
            </button>
          </nav>
          <section className="panel result-panel result-panel--error">
            <p className="kicker kicker--danger">EXAM / 无法继续</p>
            <h1>找不到这份试卷对应的题库</h1>
            <p className="result-lede">
              试卷来源题库不在当前本地题库中，请导入对应题库后重试，或在组卷中心重新生成。
            </p>
          </section>
        </main>
      )
    }
    return (
      <PaperExamRunner
        key={exam.examId}
        bank={bankRecord.bank}
        exam={exam}
        onExit={handleExamExit}
        shortcuts={shortcuts}
        shortcutsEnabled={shortcutsEnabled}
      />
    )
  }

  async function acceptImportedResult(
    result: ReturnType<typeof parsePaperBlueprintText>,
  ): Promise<void> {
    if (!result.ok) {
      setImportIssues(result.errors)
      setNotice(null)
      return
    }
    const blueprint = result.value
    const bankRecord = banks.find((candidate) => candidate.subjectId === blueprint.bankId)
    if (bankRecord === undefined) {
      setImportIssues([
        {
          code: 'BANK_NOT_FOUND',
          path: '$.bankId',
          message: `蓝图指向的题库 "${blueprint.bankId}" 尚未导入；请先在本地题库导入对应题库。`,
        },
      ])
      return
    }
    const referenceErrors = validatePaperBlueprintReferences(blueprint, bankRecord.bank)
    if (referenceErrors.length > 0) {
      setImportIssues(referenceErrors)
      return
    }
    try {
      const saved = await savePaperBlueprint(blueprint, 'import')
      setData((previous) =>
        previous === null
          ? previous
          : { ...previous, blueprints: [saved, ...previous.blueprints] },
      )
      setImportIssues(null)
      setNotice(`蓝图「${blueprint.title}」已保存，可在“已保存的蓝图”中生成试卷。`)
      setImportText('')
      setImportFile(null)
      if (fileInputRef.current !== null) fileInputRef.current.value = ''
    } catch (error) {
      setImportIssues([
        {
          code: 'SAVE_FAILED',
          path: '$',
          message: `保存蓝图失败：${errorText(error, '请稍后重试。')}`,
        },
      ])
    }
  }

  async function handleImportText(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (importBusy || generating) return
    if (importText.trim() === '') {
      setImportIssues([
        { code: 'EMPTY_VALUE', path: '$', message: '请先粘贴蓝图 JSON。' },
      ])
      return
    }
    setImportBusy(true)
    setImportIssues(null)
    setNotice(null)
    setActionError(null)
    try {
      await acceptImportedResult(parsePaperBlueprintText(importText))
    } finally {
      setImportBusy(false)
    }
  }

  async function handleImportFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (importBusy || generating) return
    if (importFile === null) {
      setImportIssues([
        { code: 'REQUIRED', path: '$', message: '请先选择一个蓝图 JSON 文件。' },
      ])
      return
    }
    setImportBusy(true)
    setImportIssues(null)
    setNotice(null)
    setActionError(null)
    try {
      let bytes: Uint8Array
      try {
        bytes = new Uint8Array(await importFile.arrayBuffer())
      } catch {
        setImportIssues([
          {
            code: 'FILE_READ_ERROR',
            path: '$',
            message: '无法读取所选蓝图文件；请确认文件仍然存在且可读，然后重试。',
          },
        ])
        return
      }
      await acceptImportedResult(parsePaperBlueprintBytes(bytes))
    } finally {
      setImportBusy(false)
    }
  }

  function requestGenerate(
    originalBlueprint: PaperBlueprint,
    options: { saveBlueprint: boolean; origin: PaperBlueprintOrigin },
  ): void {
    setActionError(null)
    setNotice(null)
    setGenerationIssues([])
    setPendingGenerate(null)
    const validated = validatePaperBlueprint(originalBlueprint)
    if (!validated.ok) {
      setGenerationIssues(validated.errors)
      return
    }
    const blueprint = validated.value
    const bankRecord = banks.find((candidate) => candidate.subjectId === blueprint.bankId)
    if (bankRecord === undefined) {
      setGenerationIssues([
        {
          code: 'BANK_NOT_FOUND',
          path: '$.bankId',
          message: `蓝图指向的题库 "${blueprint.bankId}" 尚未导入；请先导入题库。`,
        },
      ])
      return
    }
    const referenceErrors = validatePaperBlueprintReferences(blueprint, bankRecord.bank)
    if (referenceErrors.length > 0) {
      setGenerationIssues(referenceErrors)
      return
    }
    const existingExam = data?.exams.find(
      (candidate) => candidate.subjectId === blueprint.bankId,
    )
    if (existingExam !== undefined) {
      setPendingGenerate({
        blueprint,
        saveBlueprint: options.saveBlueprint,
        origin: options.origin,
        existingExamId: existingExam.examId,
      })
      return
    }
    void generateNow(blueprint, options)
  }

  async function generateNow(
    blueprint: PaperBlueprint,
    options: { saveBlueprint: boolean; origin: PaperBlueprintOrigin },
  ): Promise<void> {
    if (generating) return
    const bankRecord = banks.find((candidate) => candidate.subjectId === blueprint.bankId)
    if (bankRecord === undefined) {
      setGenerationIssues([
        {
          code: 'BANK_NOT_FOUND',
          path: '$.bankId',
          message: `蓝图指向的题库 "${blueprint.bankId}" 尚未导入；请先导入题库。`,
        },
      ])
      return
    }
    setGenerating(true)
    setActionError(null)
    setGenerationIssues([])
    setPendingGenerate(null)
    try {
      const excludedQuestionIds = ignoreDoneMark
        ? undefined
        : [...doneQuestionIds(data?.marks ?? [], blueprint.bankId)]
      const generated = generatePaperExam(blueprint, bankRecord.bank, {
        examId: newExamId(),
        ...(excludedQuestionIds === undefined
          ? {}
          : { excludedQuestionIds }),
      })
      if (!generated.ok) {
        setGenerationIssues(generated.errors)
        return
      }
      if (options.saveBlueprint) {
        const saved = await savePaperBlueprint(blueprint, options.origin)
        setData((previous) =>
          previous === null
            ? previous
            : { ...previous, blueprints: [saved, ...previous.blueprints] },
        )
      }
      await savePaperExam(generated.value)
      setData((previous) =>
        previous === null
          ? previous
          : { ...previous, exams: replaceExam(previous.exams, generated.value) },
      )
      setQuickError(null)
      setExam(generated.value)
      scrollToTop()
    } catch (error) {
      setActionError(
        `生成或保存试卷失败：${errorText(error, '请稍后重试。')}`,
      )
    } finally {
      setGenerating(false)
    }
  }

  async function handleConfirmGenerate() {
    if (pendingGenerate === null || generating) return
    const pending = pendingGenerate
    await generateNow(pending.blueprint, {
      saveBlueprint: pending.saveBlueprint,
      origin: pending.origin,
    })
  }

  async function handleQuickSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (generating || pendingGenerate !== null) return
    if (quickBankRecord === undefined) {
      setQuickError('请先选择一个本地题库。')
      return
    }
    const title = quick.title.trim()
    if (title === '') {
      setQuickError('请填写试卷标题。')
      return
    }
    const count = parsePositiveInteger(quick.count)
    if (count === null) {
      setQuickError('题目数量必须是正整数。')
      return
    }
    const points = parsePointCount(quick.points)
    if (points === null) {
      setQuickError('每题分值必须是正数，最多保留两位小数。')
      return
    }
    let timeLimitMinutes: number | undefined
    if (quick.timeLimit.trim() !== '') {
      const parsed = parsePositiveInteger(quick.timeLimit)
      if (parsed === null) {
        setQuickError('建议时长必须是正整数分钟，或留空表示不限时。')
        return
      }
      timeLimitMinutes = parsed
    }
    const blueprint: PaperBlueprint = {
      schemaVersion: PAPER_BLUEPRINT_SCHEMA_VERSION,
      title,
      bankId: quickBankRecord.subjectId,
      ...(timeLimitMinutes === undefined ? {} : { timeLimitMinutes }),
      ...(quick.shuffleOptions ? { shuffleOptions: true } : {}),
      sections: [
        {
          id: 'quick-1',
          name: `一、${QUESTION_TYPE_LABELS[quick.type]}`,
          type: quick.type,
          filters: {
            ...(quick.chapterIds.length === 0
              ? {}
              : { chapterIds: [...quick.chapterIds] }),
            ...(quick.knowledgePointIds.length === 0
              ? {}
              : { knowledgePointIds: [...quick.knowledgePointIds] }),
          },
          count,
          pointsPerQuestion: points,
          order: quick.order,
        },
      ],
    }
    const validated = validatePaperBlueprint(blueprint)
    if (!validated.ok) {
      setGenerationIssues(validated.errors)
      setQuickError('随机组卷条件未通过校验，请检查后重试。')
      return
    }
    setQuickError(null)
    setPendingGenerate(null)
    setActionError(null)
    setNotice(null)
    setGenerationIssues([])
    const existingExam = data?.exams.find(
      (candidate) => candidate.subjectId === quickBankRecord.subjectId,
    )
    if (existingExam !== undefined) {
      setPendingGenerate({
        blueprint: validated.value,
        saveBlueprint: true,
        origin: 'quick',
        existingExamId: existingExam.examId,
      })
      return
    }
    await generateNow(validated.value, { saveBlueprint: true, origin: 'quick' })
  }

  async function handleDeleteBlueprint(localId: string, title: string) {
    if (generating || importBusy) return
    setActionError(null)
    setNotice(null)
    try {
      await deletePaperBlueprint(localId)
      setData((previous) =>
        previous === null
          ? previous
          : {
              ...previous,
              blueprints: previous.blueprints.filter(
                (record) => record.localId !== localId,
              ),
            },
      )
      setPendingGenerate(null)
      setNotice(`已删除蓝图「${title}」。`)
    } catch (error) {
      setActionError(`删除蓝图失败：${errorText(error, '请稍后重试。')}`)
    }
  }

  function openExam(record: PaperExam) {
    const bankRecord = banks.find((candidate) => candidate.subjectId === record.subjectId)
    if (bankRecord === undefined) {
      setActionError('这份试卷对应的题库不在本地，无法继续。')
      return
    }
    setActionError(null)
    setNotice(null)
    setExam(record)
    scrollToTop()
  }

  return (
    <main className="shell practice-main papers-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button type="button" className="text-button" onClick={onBack}>
          ← 返回本地题库
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">PAPER LAB / 组卷与考试</p>
        <h1>组卷</h1>
        <p className="screen-lede">
          按条件随机抽题，或导入并保存试卷蓝图。试卷采用考试模式：交卷前不显示答案，交卷后统一判分与逐题复盘；题量不足时整卷不生成并报告缺口。
        </p>
      </header>

      {notice ? (
        <p className="notice-banner paper-notice" role="status">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="alert-banner paper-notice" role="alert">
          {actionError}
        </p>
      ) : null}
      {loadError ? (
        <section className="panel result-panel result-panel--error">
          <p className="kicker kicker--danger">PAPER LAB / 读取失败</p>
          <h2>无法读取组卷数据</h2>
          <p className="result-lede">{loadError}</p>
          <div className="action-row">
            <button
              type="button"
              className="primary-button"
              onClick={() => setRefreshToken((value) => value + 1)}
            >
              重试
            </button>
          </div>
        </section>
      ) : null}

      {generationIssues.length > 0 ? (
        <section
          className="result-panel result-panel--error paper-generation-error"
          aria-labelledby="paper-generation-error-title"
        >
          <div className="result-head">
            <div>
              <p className="kicker kicker--danger">PAPER REPORT / 组卷未完成</p>
              <h2 id="paper-generation-error-title">整份试卷未生成</h2>
            </div>
          </div>
          <p className="result-lede">
            共有 {generationIssues.length} 个问题。没有保存半份试卷，当前已有试卷与进度保持不变。
          </p>
          <IssueList issues={generationIssues} />
          {!ignoreDoneMark && markedDoneTotal > 0 ? (
            <p className="field-hint">
              如果题量不足是因为排除了已做标记，可勾选下方“无视已做标记”后重新生成。
            </p>
          ) : null}
        </section>
      ) : null}

      {data === null ? (
        loadError === null ? (
          <p className="loading-line" role="status">
            正在读取已保存的蓝图、试卷与已做标记…
          </p>
        ) : null
      ) : banks.length === 0 ? (
        <section className="panel paper-empty">
          <h2>还没有本地题库</h2>
          <p className="result-lede">先导入一个题库，才能生成试卷和保存蓝图。</p>
          <div className="action-row">
            <button type="button" className="primary-button" onClick={onBack}>
              返回本地题库
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="panel paper-section paper-done-policy" aria-labelledby="paper-done-policy-title">
            <div className="paper-done-policy__body">
              <div>
                <p className="kicker">QUESTION MARKS / 抽题范围</p>
                <h2 id="paper-done-policy-title">已做题目与组卷</h2>
                <p className="paper-section__hint">
                  {markedDoneTotal === 0
                    ? '当前题库还没有已做标记。在题库中手动标记或作答提交后，题目会自动记为已做过；组卷默认不抽已做过的题。'
                    : ignoreDoneMark
                      ? `当前无视已做标记：本次组卷会把已标记的 ${markedDoneTotal} 道已做题目也纳入抽题。`
                      : `当前共有 ${markedDoneTotal} 道题被标记为已做过；随机组卷和已保存蓝图都会默认排除它们。`}
                </p>
              </div>
              <label className="paper-ignore-toggle">
                <input
                  type="checkbox"
                  checked={ignoreDoneMark}
                  disabled={generating}
                  onChange={(event) => handleIgnoreDoneChange(event.target.checked)}
                />
                <span>
                  <strong>无视已做标记</strong>
                  <small>让已做过的题也参与抽题；只影响本次组卷，不会修改标记。</small>
                </span>
              </label>
            </div>
          </section>

          {data.exams.length > 0 ? (
            <section className="panel paper-section" aria-labelledby="current-exams-title">
              <div className="paper-section__head">
                <div>
                  <p className="kicker">CURRENT EXAM</p>
                  <h2 id="current-exams-title">当前试卷</h2>
                </div>
                <p className="paper-section__hint">
                  每个科目保留最近一份试卷；生成同科新卷会先确认替换。
                </p>
              </div>
              <ul className="current-exam-list" aria-label="当前试卷列表">
                {data.exams.map((record) => {
                  const bankRecord = banks.find(
                    (candidate) => candidate.subjectId === record.subjectId,
                  )
                  const missing =
                    bankRecord === undefined
                      ? []
                      : getMissingExamQuestionIds(record, bankRecord.bank)
                  const usable = bankRecord !== undefined && missing.length === 0
                  const summary =
                    usable && bankRecord !== undefined
                      ? summarizePaperExam(record, bankRecord.bank)
                      : undefined
                  const totalQuestions = getExamQuestionIds(record).length
                  let statusText: string
                  if (bankRecord === undefined) {
                    statusText = '来源题库未导入，无法继续'
                  } else if (!usable) {
                    statusText = '题库已更新，部分题目已不存在；请重新组卷'
                  } else if (record.submittedAt !== undefined && summary !== undefined) {
                    statusText = `已交卷 · 得分 ${summary.score} / ${summary.totalPoints} 分${
                      summary.pendingSelfAssessment > 0
                        ? ` · ${summary.pendingSelfAssessment} 道题待自评`
                        : ''
                    }`
                  } else if (summary !== undefined) {
                    statusText = `进行中 · 已答 ${summary.answered} / ${summary.totalQuestions} 题`
                  } else {
                    statusText = ''
                  }
                  const actionLabel =
                    record.submittedAt === undefined
                      ? '继续考试'
                      : summary !== undefined && summary.pendingSelfAssessment > 0
                        ? '查看结果并自评'
                        : '查看结果'
                  return (
                    <li className="current-exam-card" key={record.examId}>
                      <div>
                        <div className="question-meta current-exam-card__meta">
                          <span className="question-type-badge">
                            {record.submittedAt === undefined ? '进行中' : '已交卷'}
                          </span>
                          <span>{bankRecord?.bank.subject.name ?? record.subjectId}</span>
                          <span>
                            {totalQuestions} 道题 · 满分 {record.totalPoints} 分
                          </span>
                        </div>
                        <h3>{record.title}</h3>
                        <p className="current-exam-card__status">{statusText}</p>
                      </div>
                      <button
                        type="button"
                        className="small-button small-button--primary"
                        disabled={!usable}
                        onClick={() => openExam(record)}
                      >
                        {usable ? actionLabel : '无法继续'}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ) : null}

          {pendingGenerate !== null && pendingExam !== undefined ? (
            <section
              className="panel result-panel result-panel--confirm paper-confirm"
              role="region"
              aria-label="确认替换当前试卷"
            >
              <p className="kicker">REPLACE CONFIRM / 替换确认</p>
              <h2>替换当前试卷？</h2>
              <p className="result-lede">
                当前科目已有「{pendingExam.title}」。
                {pendingExam.submittedAt === undefined
                  ? '它已有的作答进度'
                  : '它已交卷的答案与成绩'}
                会被新试卷替换且无法恢复；已保存的蓝图和错题记录不受影响。
              </p>
              <div className="action-row">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void handleConfirmGenerate()}
                  disabled={generating}
                >
                  {generating ? '正在生成…' : '确认生成并替换'}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setPendingGenerate(null)}
                  disabled={generating}
                >
                  取消
                </button>
              </div>
            </section>
          ) : null}

          <section className="panel paper-section" aria-labelledby="quick-builder-title">
            <div className="paper-section__head">
              <div>
                <p className="kicker">QUICK RANDOM PAPER</p>
                <h2 id="quick-builder-title">按条件随机组卷</h2>
              </div>
              <p className="paper-section__hint">
                选好范围与题量，由程序抽题；不依赖 AI，题干与答案都来自当前题库。
              </p>
            </div>
            <form className="paper-form" onSubmit={handleQuickSubmit} aria-label="按条件随机组卷表单">
              <div className="paper-form-grid">
                <label className="paper-field">
                  <span>组卷科目</span>
                  <select
                    value={quick.subjectId}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      changeQuickSubject(event.target.value)
                    }
                    disabled={generating}
                  >
                    {banks.map((bank) => (
                      <option key={bank.subjectId} value={bank.subjectId}>
                        {bank.bank.subject.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="paper-field">
                  <span>试卷标题</span>
                  <input
                    type="text"
                    value={quick.title}
                    onChange={(event) => patchQuick({ title: event.target.value })}
                    disabled={generating}
                  />
                </label>
                <label className="paper-field">
                  <span>题型</span>
                  <select
                    value={quick.type}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      patchQuick({ type: event.target.value as QuestionType })
                    }
                    disabled={generating}
                  >
                    {QUESTION_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {QUESTION_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="paper-field">
                  <span>题目数量</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={quick.count}
                    onChange={(event) => patchQuick({ count: event.target.value })}
                    disabled={generating}
                  />
                </label>
                <label className="paper-field">
                  <span>每题分值</span>
                  <input
                    type="number"
                    min={0.01}
                    step={0.01}
                    value={quick.points}
                    onChange={(event) => patchQuick({ points: event.target.value })}
                    disabled={generating}
                  />
                </label>
                <label className="paper-field">
                  <span>出题顺序</span>
                  <select
                    value={quick.order}
                    onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                      patchQuick({ order: event.target.value as PaperSectionOrder })
                    }
                    disabled={generating}
                  >
                    <option value="random">乱序</option>
                    <option value="sequential">顺序</option>
                    <option value="reverse">倒序</option>
                  </select>
                </label>
                <label className="paper-field">
                  <span>建议时长（分钟，可选）</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={quick.timeLimit}
                    onChange={(event) => patchQuick({ timeLimit: event.target.value })}
                    placeholder="不限时留空"
                    disabled={generating}
                  />
                </label>
              </div>

              <div className="option-shuffle-row">
                <OptionShuffleToggle
                  checked={quick.shuffleOptions}
                  disabled={generating}
                  onChange={(checked) => patchQuick({ shuffleOptions: checked })}
                />
              </div>

              <fieldset className="paper-filter-group">
                <legend>
                  <span>章节</span>
                  <small>可多选 · 不选为不限</small>
                </legend>
                <div className="choice-grid choice-grid--two">
                  {quickBank?.chapters.map((chapter) => (
                    <label className="filter-option" key={chapter.id}>
                      <input
                        type="checkbox"
                        checked={quick.chapterIds.includes(chapter.id)}
                        onChange={() => toggleQuickChapter(chapter.id)}
                        disabled={generating}
                      />
                      <span className="filter-option__label">{chapter.name}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className="paper-filter-group">
                <legend>
                  <span>知识点</span>
                  <small>可多选 · 不选为不限</small>
                </legend>
                {quickKnowledgePointGroups.length === 0 ? (
                  <p className="field-hint filter-empty">
                    {quickBank?.knowledgePoints.length === 0
                      ? '本题库暂无知识点数据；仍可按题型和章节抽题。'
                      : '当前章节下没有可选知识点。'}
                  </p>
                ) : (
                  <div className="kp-groups">
                    {quickKnowledgePointGroups.map((group) => (
                      <div className="kp-group" key={group.chapterId}>
                        <p className="kp-group__title">{group.chapterName}</p>
                        <div className="choice-grid choice-grid--two">
                          {group.knowledgePoints.map((knowledgePoint) => (
                            <label className="filter-option" key={knowledgePoint.id}>
                              <input
                                type="checkbox"
                                checked={quick.knowledgePointIds.includes(knowledgePoint.id)}
                                onChange={() =>
                                  patchQuick({
                                    knowledgePointIds: toggleArray(
                                      quick.knowledgePointIds,
                                      knowledgePoint.id,
                                    ),
                                  })
                                }
                                disabled={generating}
                              />
                              <span className="filter-option__label">
                                {knowledgePoint.name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </fieldset>

              <p className="quick-availability" aria-live="polite">
                当前条件可用 <strong>{quickAvailable}</strong> 道题；本次需要{' '}
                <strong>{quickCountPreview}</strong> 道。
                {quickDoneMatched > 0
                  ? ignoreDoneMark
                    ? ` 已无视标记：包含 ${quickDoneMatched} 道已做过的题。`
                    : ` 已按默认规则排除 ${quickDoneMatched} 道已做过的题。`
                  : ''}
                {quickCountPreview > quickAvailable
                  ? ' 题量不足时整卷不会生成，并会报告缺口。'
                  : quickAvailable > 0
                    ? ' 抽题不重复；总分由系统按题量与分值计算。'
                    : ' 请调整题型、章节或知识点。'}
              </p>

              {quickError ? (
                <p className="alert-banner paper-inline-error" role="alert">
                  {quickError}
                </p>
              ) : null}

              <div className="action-row paper-form-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={generating || pendingGenerate !== null}
                >
                  {generating ? '正在生成…' : '生成随机试卷'}
                </button>
              </div>
              <p className="field-hint">
                生成成功时会同时把这份条件保存为可复用蓝图；若抽题失败或取消替换，不会留下半份试卷。
              </p>
            </form>
          </section>

          <section className="panel paper-section" aria-labelledby="import-blueprint-title">
            <div className="paper-section__head">
              <div>
                <p className="kicker">IMPORT BLUEPRINT</p>
                <h2 id="import-blueprint-title">导入自定义蓝图</h2>
              </div>
              <p className="paper-section__hint">
                只接收 practice-paper 蓝图 JSON；蓝图只描述抽题规则，不包含题目正文、答案或总分。
              </p>
            </div>
            <div className="paper-import-grid">
              <form className="paper-import-form" onSubmit={handleImportFile}>
                <label className="paper-field" htmlFor="paper-blueprint-file">
                  <span>蓝图 JSON 文件</span>
                  <input
                    ref={fileInputRef}
                    id="paper-blueprint-file"
                    type="file"
                    accept=".json,application/json"
                    onChange={(event) => {
                      setImportFile(event.target.files?.[0] ?? null)
                      setImportIssues(null)
                    }}
                    disabled={importBusy || generating}
                  />
                </label>
                {importFile ? (
                  <p className="field-hint">已选择 {importFile.name}</p>
                ) : null}
                <button
                  type="submit"
                  className="secondary-button"
                  disabled={importBusy || generating || importFile === null}
                >
                  {importBusy ? '正在校验…' : '校验并保存蓝图文件'}
                </button>
              </form>

              <form className="paper-import-form" onSubmit={handleImportText}>
                <label className="paper-field" htmlFor="paper-blueprint-text">
                  <span>粘贴蓝图 JSON</span>
                  <textarea
                    id="paper-blueprint-text"
                    rows={8}
                    value={importText}
                    onChange={(event) => {
                      setImportText(event.target.value)
                      setImportIssues(null)
                    }}
                    placeholder='在这里粘贴完整的试卷蓝图 JSON；也可以选择左侧的 .json 文件。'
                    disabled={importBusy || generating}
                  />
                </label>
                <button
                  type="submit"
                  className="secondary-button"
                  disabled={
                    importBusy || generating || importText.trim() === ''
                  }
                >
                  {importBusy ? '正在校验…' : '校验并保存粘贴的蓝图'}
                </button>
              </form>
            </div>
            {importIssues !== null ? (
              <div className="paper-import-errors" role="alert">
                <p className="result-lede">
                  蓝图校验未通过，共 {importIssues.length} 个问题；未保存，现有蓝图和试卷保持不变。
                </p>
                <IssueList issues={importIssues} />
              </div>
            ) : null}
          </section>

          <section className="panel paper-section" aria-labelledby="saved-blueprints-title">
            <div className="paper-section__head">
              <div>
                <p className="kicker">SAVED BLUEPRINTS</p>
                <h2 id="saved-blueprints-title">已保存的蓝图</h2>
              </div>
              <p className="paper-section__hint">
                共 {data.blueprints.length} 份蓝图；再次生成会按既定规则和种子抽题。
              </p>
            </div>
            {data.blueprints.length === 0 ? (
              <p className="paper-empty-line">
                还没有保存的蓝图。可以先用上方的“按条件随机组卷”生成一份，再导入自己的蓝图 JSON。
              </p>
            ) : (
              <ul className="blueprint-list" aria-label="已保存的蓝图列表">
                {data.blueprints.map((record) => {
                  const blueprint = record.blueprint
                  const bankRecord = banks.find(
                    (candidate) => candidate.subjectId === blueprint.bankId,
                  )
                  const bankName = bankRecord?.bank.subject.name ?? `${blueprint.bankId}（未导入）`
                  const bankDoneIds =
                    bankRecord === undefined
                      ? new Set<string>()
                      : doneQuestionIds(data.marks, bankRecord.subjectId)
                  const doneInBank =
                    bankRecord === undefined
                      ? 0
                      : bankRecord.bank.questions.filter((question) =>
                          bankDoneIds.has(question.id),
                        ).length
                  return (
                    <li className="blueprint-card" key={record.localId}>
                      <div className="blueprint-card__body">
                        <div className="question-meta blueprint-card__meta">
                          <span className="question-type-badge">
                            {record.origin === 'quick' ? '随机组卷' : '导入蓝图'}
                          </span>
                          <span>{bankName}</span>
                          <span>
                            {blueprint.sections.length} 个大题 · {blueprintQuestionCount(blueprint)} 道题 ·{' '}
                            {blueprintTotalPoints(blueprint)} 分
                          </span>
                          {blueprint.timeLimitMinutes !== undefined ? (
                            <span>建议 {blueprint.timeLimitMinutes} 分钟</span>
                          ) : null}
                          {blueprint.shuffleOptions === true ? (
                            <span>选择题选项乱序</span>
                          ) : null}
                          {doneInBank > 0 ? (
                            <span>
                              {ignoreDoneMark
                                ? `已做 ${doneInBank} 道 · 当前无视标记`
                                : `已做 ${doneInBank} 道 · 默认排除`}
                            </span>
                          ) : null}
                        </div>
                        <h3>{blueprint.title}</h3>
                        <ol className="blueprint-section-list">
                          {blueprint.sections.map((section) => (
                            <li key={section.id}>
                              <strong>{section.name}</strong> ·{' '}
                              {QUESTION_TYPE_LABELS[section.type]} · {section.count} 道 ×{' '}
                              {section.pointsPerQuestion} 分 · {ORDER_LABELS[section.order]}
                            </li>
                          ))}
                        </ol>
                        {blueprint.seed !== undefined ? (
                          <p className="blueprint-card__seed">随机种子：{blueprint.seed}</p>
                        ) : null}
                      </div>
                      <div className="blueprint-card__actions">
                        <button
                          type="button"
                          className="small-button small-button--primary"
                          disabled={generating || bankRecord === undefined}
                          onClick={() =>
                            requestGenerate(blueprint, {
                              saveBlueprint: false,
                              origin: record.origin,
                            })
                          }
                        >
                          生成试卷
                        </button>
                        {bankRecord === undefined ? (
                          <p className="blueprint-card__unavailable">来源题库未导入</p>
                        ) : null}
                        <button
                          type="button"
                          className="small-button blueprint-card__delete"
                          disabled={generating || importBusy}
                          onClick={() =>
                            void handleDeleteBlueprint(record.localId, blueprint.title)
                          }
                        >
                          删除蓝图
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <p className="library-note">
            蓝图与试卷保存在当前浏览器。每科保留最近一份试卷；交卷后答案不能再改。题库更新导致题目缺失时旧试卷无法继续，需要重新组卷。
          </p>
        </>
      )}
    </main>
  )
}
