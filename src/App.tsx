import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { BankSummaryCard } from './components/BankSummaryCard'
import { ChangelogScreen } from './components/ChangelogScreen'
import { ImportGuideDialog } from './components/ImportGuideDialog'
import { IssueList } from './components/IssueList'
import { PaperCenterScreen } from './components/PaperCenterScreen'
import { PracticeRunner } from './components/PracticeRunner'
import { PracticeSetup } from './components/PracticeSetup'
import { QuestionBankScreen } from './components/QuestionBankScreen'
import { SettingsDialog } from './components/SettingsDialog'
import { Snowfall } from './components/Snowfall'
import { UpdatePreview } from './components/UpdatePreview'
import { WrongBookScreen } from './components/WrongBookScreen'
import { CURRENT_RELEASE } from './data/releases'
import { parseBankBytes } from './domain/parseBank'
import { buildChoiceOptionOrders } from './domain/optionOrder'
import { diffBanks, type BankDiff } from './domain/bankDiff'
import type { Bank } from './domain/bank'
import {
  arrangePracticeQuestionIds,
  createPracticeSession,
  getOrderedQuestions,
  practiceModeLabel,
  reconcileSessionWithBank,
  summarizeSession,
  type PracticeMode,
  type PracticeSession,
} from './domain/practice'
import type { ValidationIssue } from './domain/validateBank'
import {
  listStoredBanks,
  saveBank,
  type StoredBank,
} from './storage/bankRepository'
import {
  deletePracticeSession,
  listPracticeSessions,
  savePracticeSession,
} from './storage/practiceRepository'
import {
  loadSettings,
  saveSettings,
  type AppSettings,
} from './storage/settingsRepository'

type ImportOutcome =
  | {
      kind: 'success'
      fileName: string
      record: StoredBank
      replaced: boolean
    }
  | {
      kind: 'invalid'
      fileName: string
      errors: ValidationIssue[]
    }

interface PendingUpdate {
  fileName: string
  nextBank: Bank
  existingRecord: StoredBank
  diff: BankDiff
}

type View =
  | { name: 'home' }
  | { name: 'changelog' }
  | { name: 'wrongbook' }
  | { name: 'papers' }
  | { name: 'questions'; subjectId: string }
  | { name: 'setup'; subjectId: string }
  | { name: 'practice'; subjectId: string }

function sortByRecent(records: StoredBank[]): StoredBank[] {
  return [...records].sort(
    (left, right) =>
      right.importedAt.localeCompare(left.importedAt) ||
      left.subjectId.localeCompare(right.subjectId),
  )
}

function replaceInList(
  records: StoredBank[],
  incoming: StoredBank,
): StoredBank[] {
  return [
    incoming,
    ...records.filter((record) => record.subjectId !== incoming.subjectId),
  ]
}

function replaceSessionInList(
  records: PracticeSession[],
  incoming: PracticeSession,
): PracticeSession[] {
  return [
    incoming,
    ...records.filter((record) => record.subjectId !== incoming.subjectId),
  ]
}

function newSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `session-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function scrollToTop(): void {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== ''
    ? error.message
    : fallback
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const FILE_READ_ERROR: ValidationIssue = {
  code: 'FILE_READ_ERROR',
  path: '$',
  message: '无法读取所选文件；请确认文件仍然存在且可读，然后重试。',
}

export default function App() {
  const [banks, setBanks] = useState<StoredBank[]>([])
  const [sessions, setSessions] = useState<PracticeSession[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<View>({ name: 'home' })
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null)
  const [pendingUpdate, setPendingUpdate] = useState<PendingUpdate | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [importGuideOpen, setImportGuideOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true

    async function loadLocalData() {
      try {
        const [bankRecords, sessionRecords] = await Promise.all([
          listStoredBanks(),
          listPracticeSessions(),
        ])
        const sortedBanks = sortByRecent(bankRecords)
        const bankById = new Map(
          sortedBanks.map((record) => [record.subjectId, record.bank]),
        )
        const reconciledSessions: PracticeSession[] = []

        for (const session of sessionRecords) {
          const bank = bankById.get(session.subjectId)
          if (bank === undefined) continue
          const reconciled = reconcileSessionWithBank(session, bank)
          if (reconciled === null) {
            await deletePracticeSession(session.subjectId)
            continue
          }
          if (reconciled !== session) {
            await savePracticeSession(reconciled)
          }
          reconciledSessions.push(reconciled)
        }

        if (!active) return
        setBanks(sortedBanks)
        setSessions(reconciledSessions)
      } catch (error) {
        if (!active) return
        setStorageError(
          `读取本地学习数据失败：${errorMessage(error, '请刷新页面后重试。')}`,
        )
      } finally {
        if (active) setIsLoading(false)
      }
    }

    void loadLocalData()

    return () => {
      active = false
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedFile || busy || isLoading) return

    const file = selectedFile
    setBusy(true)
    setOutcome(null)
    setPendingUpdate(null)
    setNotice(null)
    setStorageError(null)

    try {
      let bytes: Uint8Array
      try {
        bytes = new Uint8Array(await file.arrayBuffer())
      } catch {
        setOutcome({
          kind: 'invalid',
          fileName: file.name,
          errors: [FILE_READ_ERROR],
        })
        return
      }

      const result = parseBankBytes(bytes)
      if (!result.ok) {
        setOutcome({
          kind: 'invalid',
          fileName: file.name,
          errors: result.errors,
        })
        return
      }

      const existingRecord = banks.find(
        (record) => record.subjectId === result.value.subject.id,
      )
      if (existingRecord !== undefined) {
        setPendingUpdate({
          fileName: file.name,
          nextBank: result.value,
          existingRecord,
          diff: diffBanks(existingRecord.bank, result.value),
        })
        return
      }

      const record = await saveBank(result.value, file.name)
      setBanks((previous) => replaceInList(previous, record))
      setOutcome({
        kind: 'success',
        fileName: file.name,
        record,
        replaced: false,
      })
    } catch (error) {
      setOutcome({
        kind: 'invalid',
        fileName: file.name,
        errors: [
          {
            code: 'IMPORT_FAILED',
            path: '$',
            message: `导入未完成：${errorMessage(error, '请稍后重试。')} 本次文件没有写入本地题库。`,
          },
        ],
      })
    } finally {
      setBusy(false)
      setSelectedFile(null)
      if (fileInputRef.current !== null) {
        fileInputRef.current.value = ''
      }
    }
  }

  async function handleConfirmUpdate() {
    if (pendingUpdate === null || busy) return

    const { nextBank, fileName } = pendingUpdate
    setBusy(true)
    setStorageError(null)

    try {
      const record = await saveBank(nextBank, fileName)
      setBanks((previous) => replaceInList(previous, record))
      setOutcome({
        kind: 'success',
        fileName,
        record,
        replaced: true,
      })
      setPendingUpdate(null)
      setNotice(null)
      try {
        await reconcileSessionAfterBankUpdate(record)
      } catch (syncError) {
        setStorageError(
          `题库已更新，但整理本地练习进度时出错：${errorMessage(syncError, '请刷新页面后重试。')}`,
        )
      }
    } catch (error) {
      setStorageError(
        `替换题库失败：${errorMessage(error, '请稍后重试。')} 现有题库未被替换。`,
      )
    } finally {
      setBusy(false)
    }
  }

  async function reconcileSessionAfterBankUpdate(record: StoredBank): Promise<void> {
    const storedSessions = await listPracticeSessions()
    const existingSession = storedSessions.find(
      (session) => session.subjectId === record.subjectId,
    )
    if (existingSession === undefined) return

    const reconciled = reconcileSessionWithBank(existingSession, record.bank)
    if (reconciled === null) {
      await deletePracticeSession(record.subjectId)
      setSessions((previous) =>
        previous.filter((session) => session.subjectId !== record.subjectId),
      )
      return
    }
    if (reconciled !== existingSession) {
      await savePracticeSession(reconciled)
    }
    setSessions((previous) => replaceSessionInList(previous, reconciled))
  }

  function handleCancelUpdate() {
    if (busy) return
    setPendingUpdate(null)
    setNotice('已取消更新，本地题库保持不变。')
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    setSelectedFile(event.target.files?.[0] ?? null)
    setOutcome(null)
    setPendingUpdate(null)
    setNotice(null)
  }

  function resetImportTransientState() {
    setOutcome(null)
    setPendingUpdate(null)
    setNotice(null)
    setStorageError(null)
  }

  function handleOpenSetup(subjectId: string) {
    resetImportTransientState()
    setView({ name: 'setup', subjectId })
    scrollToTop()
  }

  function handleOpenPractice(subjectId: string) {
    resetImportTransientState()
    setView({ name: 'practice', subjectId })
    scrollToTop()
  }

  function handleOpenWrongBook() {
    resetImportTransientState()
    setView({ name: 'wrongbook' })
    scrollToTop()
  }

  function handleOpenPapers() {
    resetImportTransientState()
    setView({ name: 'papers' })
    scrollToTop()
  }

  function handleOpenQuestions(subjectId?: string) {
    const target =
      banks.find((record) => record.subjectId === subjectId) ?? banks[0]
    if (target === undefined) return
    resetImportTransientState()
    setView({ name: 'questions', subjectId: target.subjectId })
    scrollToTop()
  }

  function handleOpenSettings() {
    setSettingsError(null)
    setSettingsOpen(true)
  }

  function handleOpenChangelog() {
    resetImportTransientState()
    setView({ name: 'changelog' })
    scrollToTop()
  }
  function handleCloseSettings() {
    setSettingsOpen(false)
    setSettingsError(null)
  }

  function handleSettingsChange(next: AppSettings) {
    setSettings(next)
    try {
      saveSettings(next)
      setSettingsError(null)
    } catch (error) {
      setSettingsError(
        `设置未能保存到本机浏览器：${errorMessage(error, '请稍后重试。')} 本次更改只在当前页面有效。`,
      )
    }
  }

  function handleGoHome() {
    setView({ name: 'home' })
    scrollToTop()
  }

  function handleSessionChange(updated: PracticeSession) {
    setSessions((previous) => replaceSessionInList(previous, updated))
  }

  async function handleStartPractice(
    subjectId: string,
    questionIds: string[],
    mode: PracticeMode,
    shuffleOptions = false,
  ): Promise<void> {
    const record = banks.find((item) => item.subjectId === subjectId)
    if (record === undefined) {
      throw new Error('本地题库不存在，请返回本地题库后重试。')
    }
    const knownIds = new Set(record.bank.questions.map((question) => question.id))
    const requestedIds = new Set(questionIds)
    if (
      questionIds.length === 0 ||
      requestedIds.size !== questionIds.length ||
      questionIds.some((id) => !knownIds.has(id))
    ) {
      throw new Error('练习范围与当前题库不一致，请返回后重新选择。')
    }

    let orderedIds: string[]
    if (mode === 'custom') {
      orderedIds = [...questionIds]
    } else {
      const canonicalIds = getOrderedQuestions(record.bank, {
        types: [],
        chapterIds: [],
        knowledgePointIds: [],
      })
        .map((question) => question.id)
        .filter((id) => requestedIds.has(id))
      orderedIds = arrangePracticeQuestionIds(canonicalIds, mode)
    }

    const orderedQuestions = orderedIds.flatMap((id) => {
      const question = record.bank.questions.find((item) => item.id === id)
      return question === undefined ? [] : [question]
    })
    const optionOrders = shuffleOptions
      ? buildChoiceOptionOrders(orderedQuestions)
      : undefined

    const session = createPracticeSession({
      subjectId,
      questionIds: orderedIds,
      sessionId: newSessionId(),
      mode,
      ...(optionOrders === undefined ? {} : { optionOrders }),
      now: new Date().toISOString(),
    })
    await savePracticeSession(session)
    setSessions((previous) => replaceSessionInList(previous, session))
    resetImportTransientState()
    setView({ name: 'practice', subjectId })
    scrollToTop()
  }

  const activeRecord =
    view.name === 'setup' || view.name === 'practice'
      ? banks.find((record) => record.subjectId === view.subjectId)
      : undefined
  const activeSession =
    view.name === 'practice' && activeRecord !== undefined
      ? sessions.find((session) => session.subjectId === view.subjectId)
      : undefined
  const currentScreen =
    view.name === 'changelog'
      ? 'changelog'
      : view.name === 'questions'
      ? 'questions'
      : view.name === 'wrongbook'
      ? 'wrongbook'
      : view.name === 'papers'
        ? 'papers'
      : view.name === 'setup' && activeRecord !== undefined
        ? 'setup'
        : view.name === 'practice' &&
            activeRecord !== undefined &&
            activeSession !== undefined
          ? 'practice'
          : 'home'
  const sessionBySubject = new Map(
    sessions.map((session) => [session.subjectId, session]),
  )

  return (
    <div className="page">
      <Snowfall enabled={settings.snowEnabled} />
      <header className="site-header">
        <div className="shell site-header__inner">
          <div className="brand" aria-label="刷题平台">
            <span className="brand__mark" aria-hidden="true">
              题
            </span>
            <span className="brand__text">
              <strong>刷题平台</strong>
              <span>本地题库</span>
            </span>
          </div>
          <div className="site-header__tools">
            <span className="slice-pill">
              {currentScreen === 'home'
                ? `${CURRENT_RELEASE.version} · 本地刷题`
                : currentScreen === 'changelog'
                  ? '版本更新 · 历次公告'
                  : currentScreen === 'questions'
                  ? '题库 · 已做标记'
                  : currentScreen === 'wrongbook'
                    ? '错题本 · 本地记录'
                    : currentScreen === 'papers'
                      ? '组卷 · 考试模式'
                      : currentScreen === 'setup'
                        ? '练习 · 选择范围'
                        : '练习 · 本地进度'}
            </span>
            <button
              type="button"
              className="settings-trigger"
              onClick={handleOpenSettings}
              aria-haspopup="dialog"
            >
              设置
            </button>
          </div>
        </div>
      </header>

      {currentScreen === 'changelog' ? (
        <ChangelogScreen onBack={handleGoHome} />
      ) : currentScreen === 'questions' ? (
        <QuestionBankScreen
          banks={banks}
          initialSubjectId={view.name === 'questions' ? view.subjectId : ''}
          onBack={handleGoHome}
        />
      ) : currentScreen === 'wrongbook' ? (
        <WrongBookScreen
          banks={banks}
          sessions={sessions}
          onBack={handleGoHome}
          onStartPractice={handleStartPractice}
        />
      ) : currentScreen === 'papers' ? (
        <PaperCenterScreen
          banks={banks}
          onBack={handleGoHome}
          shortcuts={settings.shortcuts}
          shortcutsEnabled={!settingsOpen}
        />
      ) : currentScreen === 'setup' && activeRecord !== undefined ? (
        <PracticeSetup
          key={activeRecord.subjectId}
          bank={activeRecord.bank}
          existingSession={sessionBySubject.get(activeRecord.subjectId)}
          onBack={handleGoHome}
          onResume={() => handleOpenPractice(activeRecord.subjectId)}
          onStart={(questionIds, mode, shuffleOptions) =>
            handleStartPractice(activeRecord.subjectId, questionIds, mode, shuffleOptions)
          }
        />
      ) : currentScreen === 'practice' &&
        activeRecord !== undefined &&
        activeSession !== undefined ? (
        <PracticeRunner
          bank={activeRecord.bank}
          session={activeSession}
          onSessionChange={handleSessionChange}
          onExit={handleGoHome}
          onRetry={(questionIds, mode) =>
            handleStartPractice(activeRecord.subjectId, questionIds, mode)
          }
          onOpenSetup={() => handleOpenSetup(activeRecord.subjectId)}
          shortcuts={settings.shortcuts}
          shortcutsEnabled={!settingsOpen}
        />
      ) : (
      <main className="shell">
        <section className="hero" aria-labelledby="page-title">
          <div className="hero__copy">
            <p className="eyebrow">LOCAL-FIRST STUDY WORKSPACE</p>
            <h1 id="page-title">
              把题库带进来，
              <br />
              <em>从自己的题开始。</em>
            </h1>
            <p className="hero__lede">
              按自己的题库复习，不从别人的题单开始。导入规范化题库 JSON，用四种模式练习、回炉错题；做过的题会自动记下，组卷时默认跳过，也能查看题库手动改标记。无需账号，也没有后端。
            </p>
          </div>

          <button
            type="button"
            className="hero-note hero-note--release"
            onClick={handleOpenChangelog}
          >
            <span className="hero-note__label">VERSION UPDATE / 版本更新公告</span>
            <span className="hero-release__meta">
              <span className="hero-release__version">{CURRENT_RELEASE.version}</span>
              <time dateTime={CURRENT_RELEASE.date}>{CURRENT_RELEASE.date}</time>
            </span>
            <span className="hero-release__title">{CURRENT_RELEASE.title}</span>
            <span className="hero-release__summary">{CURRENT_RELEASE.summary}</span>
            <span className="hero-release__more">查看历次更新 →</span>
          </button>
        </section>

        <div className="workspace">
          <section
            className="panel import-panel"
            aria-labelledby="import-title"
            aria-busy={busy}
          >
            <div className="panel-heading">
              <p className="kicker">STEP 01 / 导入</p>
              <h2 id="import-title">选择题库 JSON 文件</h2>
              <p>
                一个题库包对应一个科目。导入前会校验整份文件的字段、引用、答案与题型；有任何问题就整份拒绝。
              </p>
            </div>

            <form className="import-form" onSubmit={handleSubmit}>
              <label className="file-label" htmlFor="bank-file">
                题库 JSON 文件
              </label>
              <div className="file-row">
                <input
                  ref={fileInputRef}
                  id="bank-file"
                  className="file-input"
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileChange}
                  disabled={busy}
                  aria-describedby="file-hint"
                />
                <button
                  className="primary-button"
                  type="submit"
                  disabled={selectedFile === null || busy || isLoading}
                >
                  {busy ? '正在处理…' : '校验并导入'}
                </button>
              </div>
              <p id="file-hint" className="field-hint">
                UTF-8 编码 · 支持 schemaVersion 1 / 2 · 未知字段会报错
              </p>
              <div className="import-guide-entry">
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setImportGuideOpen(true)}
                >
                  查看 JSON 格式要求
                </button>
                <span>字段要求、五种题型说明与可下载的示例文件</span>
              </div>
              {selectedFile !== null ? (
                <p className="chosen-file" role="status">
                  已选择 <strong>{selectedFile.name}</strong> ·{' '}
                  {formatFileSize(selectedFile.size)}
                </p>
              ) : null}
            </form>

            <ul className="trust-list" aria-label="导入规则">
              <li>
                <span className="trust-list__icon" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <strong>整文件校验</strong>
                  <span>一题有错，整份不导入</span>
                </div>
              </li>
              <li>
                <span className="trust-list__icon" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <strong>只存本地</strong>
                  <span>副本留在当前浏览器，不上传</span>
                </div>
              </li>
              <li>
                <span className="trust-list__icon" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <strong>更新先确认</strong>
                  <span>同科目先看变化，再替换</span>
                </div>
              </li>
            </ul>
          </section>

          {storageError ? (
            <p className="alert-banner" role="alert">
              {storageError}
            </p>
          ) : null}
          {notice ? (
            <p className="notice-banner" role="status">
              {notice}
            </p>
          ) : null}

          {pendingUpdate !== null ? (
            <UpdatePreview
              fileName={pendingUpdate.fileName}
              nextBank={pendingUpdate.nextBank}
              existingRecord={pendingUpdate.existingRecord}
              diff={pendingUpdate.diff}
              busy={busy}
              onConfirm={handleConfirmUpdate}
              onCancel={handleCancelUpdate}
            />
          ) : null}

          {outcome?.kind === 'invalid' ? (
            <section
              className="result-panel result-panel--error"
              aria-labelledby="import-result-title"
            >
              <div className="result-head">
                <div>
                  <p className="kicker kicker--danger">
                    IMPORT REPORT / 校验未通过
                  </p>
                  <h2 id="import-result-title">整份未导入</h2>
                </div>
                <span className="file-chip">{outcome.fileName}</span>
              </div>
              <p className="result-lede" role="alert">
                共发现 {outcome.errors.length} 个问题；已有题库保持不变。请按下方位置修正后重新导入。
              </p>
              <IssueList issues={outcome.errors} />
            </section>
          ) : null}

          {outcome?.kind === 'success' ? (
            <section
              className="result-panel result-panel--success"
              aria-labelledby="import-result-title"
            >
              <div className="success-heading" role="status">
                <span className="success-heading__icon" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <p className="kicker">IMPORT REPORT / 导入完成</p>
                  <h2 id="import-result-title">
                    {outcome.replaced
                      ? '导入成功，已替换本地题库'
                      : '导入成功，题库已保存'}
                  </h2>
                  <p className="result-lede">
                    来自 <span className="file-inline">{outcome.fileName}</span>
                    。请核对以下统计，内容已保存在当前浏览器。
                  </p>
                </div>
              </div>
              <BankSummaryCard
                record={outcome.record}
                variant="detailed"
                badge={outcome.replaced ? '已更新' : '刚刚导入'}
              />
            </section>
          ) : null}

          <section className="panel library-panel" aria-labelledby="library-title">
            <div className="library-head">
              <div>
                <p className="kicker">LOCAL LIBRARY</p>
                <h2 id="library-title">本地题库</h2>
              </div>
              <div className="library-head__tools">
                <p className="library-count">
                  {isLoading
                    ? '正在读取本地记录…'
                    : `${banks.length} 个科目 · 仅保存在此浏览器`}
                </p>
                {!isLoading && banks.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="small-button"
                      onClick={() => handleOpenQuestions()}
                    >
                      题库
                    </button>
                    <button
                      type="button"
                      className="small-button"
                      onClick={handleOpenWrongBook}
                    >
                      错题本
                    </button>
                    <button
                      type="button"
                      className="small-button"
                      onClick={handleOpenPapers}
                    >
                      组卷
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            {isLoading ? (
              <p className="loading-line" role="status">
                正在读取本地题库…
              </p>
            ) : banks.length === 0 ? (
              <div className="empty-state">
                <span className="empty-state__mark" aria-hidden="true">
                  0
                </span>
                <p>
                  {storageError
                    ? '本地题库暂时无法读取，请先查看上方提示。'
                    : '还没有导入题库。选择上面的 JSON 文件开始。'}
                </p>
              </div>
            ) : (
              <ul className="saved-list" aria-label="已保存的本地题库">
                {banks.map((record) => {
                  const session = sessionBySubject.get(record.subjectId)
                  const sessionSummary =
                    session === undefined ? undefined : summarizeSession(session)
                  const completed = session?.completedAt !== undefined

                  return (
                    <li key={record.subjectId} className="saved-item">
                      <BankSummaryCard
                        record={record}
                        variant="compact"
                        badge="已保存"
                      />
                      <div className="saved-item__footer">
                        {session !== undefined && sessionSummary !== undefined ? (
                          <p className="saved-item__progress">
                            {completed
                              ? sessionSummary.needsReview > 0
                                ? `上一轮已完成 · 需复习 ${sessionSummary.needsReview} 道 · ${practiceModeLabel(session.mode)}`
                                : `上一轮已完成 · 没有需复习的题 · ${practiceModeLabel(session.mode)}`
                              : `练习进行中 · 已完成 ${sessionSummary.finalized} / ${sessionSummary.total} 题${
                                  sessionSummary.pendingSelfAssessment > 0
                                    ? ` · ${sessionSummary.pendingSelfAssessment} 道待自评`
                                    : ''
                                } · ${practiceModeLabel(session.mode)}`}
                          </p>
                        ) : null}
                        <div className="saved-item__actions">
                          {session !== undefined ? (
                            <>
                              <button
                                type="button"
                                className="small-button small-button--primary"
                                onClick={() => handleOpenPractice(record.subjectId)}
                              >
                                {completed ? '查看本轮结果' : '继续练习'}
                              </button>
                              <button
                                type="button"
                                className="small-button"
                                onClick={() => handleOpenSetup(record.subjectId)}
                              >
                                重新选择范围
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="small-button small-button--primary"
                              onClick={() => handleOpenSetup(record.subjectId)}
                            >
                              开始练习
                            </button>
                          )}
                          <button
                            type="button"
                            className="small-button"
                            onClick={() => handleOpenQuestions(record.subjectId)}
                          >
                            查看题库
                          </button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            <p className="library-note">
              题库、练习进度、错题记录、试卷蓝图与试卷只保存在当前浏览器，不会上传。清除站点数据会丢失它们；原始文件请自行保留。
            </p>
          </section>
        </div>
      </main>
      )}

      <footer className="site-footer shell">
        <span>刷题平台 {CURRENT_RELEASE.version}</span>
        <span>本地优先 · 无账号 · 无后端</span>
      </footer>
      {settingsOpen ? (
        <SettingsDialog
          settings={settings}
          error={settingsError}
          onChange={handleSettingsChange}
          onClose={handleCloseSettings}
        />
      ) : null}
      {importGuideOpen ? (
        <ImportGuideDialog onClose={() => setImportGuideOpen(false)} />
      ) : null}
    </div>
  )
}
