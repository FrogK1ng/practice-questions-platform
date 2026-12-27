import { useEffect, useState, type ChangeEvent } from 'react'
import {
  QUESTION_TYPE_LABELS,
  type Bank,
  type QuestionType,
} from '../domain/bank'
import {
  getFilterCounts,
  getKnowledgePointGroups,
  getOrderedQuestions,
  type LearningOutcome,
  type PracticeFilters,
  type PracticeMode,
  type PracticeSession,
} from '../domain/practice'
import type { StoredBank } from '../storage/bankRepository'
import {
  listLearningRecords,
  resolveWrongBookEntry,
  type LearningRecord,
  type WrongBookResolution,
} from '../storage/practiceRepository'
import { PracticeFilterFields } from './PracticeFilterFields'

interface WrongBookScreenProps {
  banks: StoredBank[]
  sessions: PracticeSession[]
  onBack: () => void
  onStartPractice: (
    subjectId: string,
    questionIds: string[],
    mode: PracticeMode,
  ) => Promise<void>
}

const OUTCOME_LABELS: Record<LearningOutcome, string> = {
  correct: '答对',
  incorrect: '答错',
  known: '会',
  fuzzy: '模糊',
  unknown: '不会',
}

function toggleValue<T>(values: Set<T>, value: T): Set<T> {
  const next = new Set(values)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== ''
    ? error.message
    : fallback
}

export function WrongBookScreen({
  banks,
  sessions,
  onBack,
  onStartPractice,
}: WrongBookScreenProps) {
  const [records, setRecords] = useState<LearningRecord[] | null>(null)
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null)
  const [selectedTypes, setSelectedTypes] = useState<Set<QuestionType>>(new Set())
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(new Set())
  const [selectedKnowledgePoints, setSelectedKnowledgePoints] = useState<Set<string>>(
    new Set(),
  )
  const [starting, setStarting] = useState(false)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadRecords() {
      try {
        const allRecords = await listLearningRecords()
        if (!active) return
        setRecords(allRecords)
        setLoadError(null)
        const firstWithWrong = banks.find((bank) =>
          allRecords.some(
            (record) =>
              record.subjectId === bank.subjectId &&
              record.inWrongBook &&
              bank.bank.questions.some((question) => question.id === record.questionId),
          ),
        )
        setSelectedSubjectId(firstWithWrong?.subjectId ?? banks[0]?.subjectId ?? null)
      } catch (error) {
        if (!active) return
        setRecords([])
        setLoadError(
          `读取错题记录失败：${errorText(error, '请刷新页面后重试。')}`,
        )
      }
    }

    void loadRecords()
    return () => {
      active = false
    }
  }, [banks])

  const actionBusy = starting || resolvingId !== null
  const selectedBank =
    banks.find((bank) => bank.subjectId === (selectedSubjectId ?? banks[0]?.subjectId)) ??
    banks[0]
  const bank: Bank | undefined = selectedBank?.bank
  const subjectRecords =
    records === null || bank === undefined
      ? []
      : records.filter(
          (record) => record.subjectId === bank.subject.id && record.inWrongBook,
        )
  const questionIdsInBank = new Set(bank?.questions.map((question) => question.id) ?? [])
  const activeRecords = subjectRecords.filter((record) =>
    questionIdsInBank.has(record.questionId),
  )
  const activeRecordByQuestionId = new Map(
    activeRecords.map((record) => [record.questionId, record]),
  )
  const wrongQuestionIds = new Set(activeRecords.map((record) => record.questionId))
  const wrongBank: Bank | undefined =
    bank === undefined
      ? undefined
      : {
          ...bank,
          questions: bank.questions.filter((question) => wrongQuestionIds.has(question.id)),
        }
  const filters: PracticeFilters = {
    types: [...selectedTypes],
    chapterIds: [...selectedChapters],
    knowledgePointIds: [...selectedKnowledgePoints],
  }
  const counts = wrongBank === undefined ? undefined : getFilterCounts(wrongBank, filters)
  const orderedQuestions =
    wrongBank === undefined ? [] : getOrderedQuestions(wrongBank, filters)
  const wrongItems = orderedQuestions.flatMap((question) => {
    const record = activeRecordByQuestionId.get(question.id)
    return record === undefined ? [] : [{ question, record }]
  })
  const knowledgePointGroups =
    bank === undefined ? [] : getKnowledgePointGroups(bank, filters.chapterIds)
  const activeSession =
    bank === undefined
      ? undefined
      : sessions.find(
          (session) =>
            session.subjectId === bank.subject.id && session.completedAt === undefined,
        )
  const filtersActive =
    selectedTypes.size > 0 ||
    selectedChapters.size > 0 ||
    selectedKnowledgePoints.size > 0

  function clearFilters() {
    setSelectedTypes(new Set())
    setSelectedChapters(new Set())
    setSelectedKnowledgePoints(new Set())
    setActionError(null)
  }

  function handleSubjectChange(event: ChangeEvent<HTMLSelectElement>) {
    setSelectedSubjectId(event.target.value)
    setSelectedTypes(new Set())
    setSelectedChapters(new Set())
    setSelectedKnowledgePoints(new Set())
    setActionError(null)
    setNotice(null)
  }

  function toggleChapter(chapterId: string) {
    const nextChapters = toggleValue(selectedChapters, chapterId)
    setSelectedChapters(nextChapters)
    setActionError(null)

    if (bank !== undefined && nextChapters.size > 0) {
      const allowed = new Set(
        bank.knowledgePoints
          .filter((knowledgePoint) => nextChapters.has(knowledgePoint.chapterId))
          .map((knowledgePoint) => knowledgePoint.id),
      )
      const kept = new Set(
        [...selectedKnowledgePoints].filter((id) => allowed.has(id)),
      )
      if (kept.size !== selectedKnowledgePoints.size) {
        setSelectedKnowledgePoints(kept)
      }
    }
  }

  async function startWrongPractice(questionIds: string[]) {
    if (
      bank === undefined ||
      questionIds.length === 0 ||
      starting ||
      resolvingId !== null
    ) {
      return
    }
    setStarting(true)
    setActionError(null)
    setNotice(null)
    try {
      await onStartPractice(bank.subject.id, questionIds, 'sequential')
    } catch (error) {
      setActionError(
        `开始错题练习失败：${errorText(error, '请稍后重试。')} 错题记录没有变化。`,
      )
      setStarting(false)
    }
  }

  async function handleResolve(
    questionId: string,
    resolution: WrongBookResolution,
  ) {
    if (bank === undefined || starting || resolvingId !== null) return
    setResolvingId(questionId)
    setActionError(null)
    setNotice(null)
    try {
      const updated = await resolveWrongBookEntry(
        bank.subject.id,
        questionId,
        resolution,
      )
      setRecords((previous) =>
        previous === null
          ? previous
          : previous.map((record) =>
              record.subjectId === updated.subjectId &&
              record.questionId === updated.questionId
                ? updated
                : record,
            ),
      )
      setNotice(
        resolution === 'mastered'
          ? '已标记为“已掌握”，并从错题本移出。'
          : '已从错题本移出。',
      )
    } catch (error) {
      setActionError(
        `更新错题记录失败：${errorText(error, '请稍后重试。')}`,
      )
    } finally {
      setResolvingId(null)
    }
  }

  return (
    <main className="shell practice-main wrongbook-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button type="button" className="text-button" onClick={onBack}>
          ← 返回本地题库
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">WRONG BOOK / 错题回炉</p>
        <h1>错题本</h1>
        <p className="screen-lede">
          答错或自评“模糊 / 不会”的题会自动留在这里；答对不会自动移出，请手动标记已掌握或移出。
        </p>
      </header>

      {notice ? (
        <p className="notice-banner" role="status">
          {notice}
        </p>
      ) : null}
      {actionError ? (
        <p className="alert-banner" role="alert">
          {actionError}
        </p>
      ) : null}
      {loadError ? (
        <p className="alert-banner" role="alert">
          {loadError}
        </p>
      ) : null}

      {records === null ? (
        <p className="loading-line" role="status">
          正在读取本地错题记录…
        </p>
      ) : banks.length === 0 || selectedBank === undefined || bank === undefined ? (
        <section className="panel wrongbook-empty">
          <h2>还没有本地题库</h2>
          <p className="result-lede">
            先导入一个题库并完成练习；需要复习的题会自动出现在错题本里。
          </p>
          <div className="action-row">
            <button type="button" className="primary-button" onClick={onBack}>
              返回本地题库
            </button>
          </div>
        </section>
      ) : (
        <>
          <section className="panel wrongbook-toolbar" aria-label="错题本科目">
            <label className="wrongbook-subject-label" htmlFor="wrongbook-subject">
              科目
            </label>
            <select
              id="wrongbook-subject"
              className="wrongbook-subject"
              value={selectedBank.subjectId}
              onChange={handleSubjectChange}
              disabled={actionBusy}
            >
              {banks.map((record) => (
                <option key={record.subjectId} value={record.subjectId}>
                  {record.bank.subject.name}
                </option>
              ))}
            </select>
            <p className="wrongbook-count">
              本科目错题 <strong>{activeRecords.length}</strong> 道
            </p>
          </section>

          {activeRecords.length === 0 ? (
            <section className="panel wrongbook-empty" aria-labelledby="wrongbook-empty-title">
              <p className="kicker">NO WRONG ANSWERS YET</p>
              <h2 id="wrongbook-empty-title">这个科目还没有错题</h2>
              <p className="result-lede">
                 练习中答错客观题，或简答题、填空题自评“模糊 / 不会”后，会在这里自动留档。
              </p>
              <div className="action-row">
                <button type="button" className="primary-button" onClick={onBack}>
                  返回本地题库
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className="panel setup-panel wrongbook-filter-panel" aria-label="筛选错题">
                <PracticeFilterFields
                  bank={bank}
                  filters={filters}
                  counts={counts!}
                  knowledgePointGroups={knowledgePointGroups}
                  onToggleType={(type) => {
                    setSelectedTypes((previous) => toggleValue(previous, type))
                    setActionError(null)
                  }}
                  onToggleChapter={toggleChapter}
                  onToggleKnowledgePoint={(id) => {
                    setSelectedKnowledgePoints((previous) => toggleValue(previous, id))
                    setActionError(null)
                  }}
                />
              </section>

              <div
                className={`setup-match wrongbook-match${orderedQuestions.length === 0 ? ' setup-match--empty' : ''}`}
                aria-live="polite"
              >
                <p className="setup-match__count">
                  <strong>{orderedQuestions.length}</strong> 道错题符合当前筛选
                </p>
                {orderedQuestions.length === 0 ? (
                  <p className="setup-match__detail setup-match__empty">
                    当前筛选没有错题，请清除筛选或换一个条件。
                  </p>
                ) : (
                  <p className="setup-match__detail">
                    按规范顺序列出，只做当前筛选结果。开始练习会按顺序模式创建新的一轮。
                  </p>
                )}
              </div>

              {activeSession ? (
                <p className="wrongbook-warning">
                  当前科目还有一轮未完成的练习。开始错题练习会替换它，但错题记录不会丢失。
                </p>
              ) : null}

              <div className="action-row wrongbook-actions">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() =>
                    void startWrongPractice(
                      orderedQuestions.map((question) => question.id),
                    )
                  }
                  disabled={orderedQuestions.length === 0 || actionBusy}
                >
                  {starting
                    ? '正在开始…'
                    : activeSession
                      ? `开始错题练习并替换进度（${orderedQuestions.length} 道）`
                      : `开始错题练习（${orderedQuestions.length} 道）`}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={clearFilters}
                  disabled={!filtersActive || actionBusy}
                >
                  清除筛选
                </button>
              </div>

              {wrongItems.length === 0 ? (
                <p className="wrongbook-filter-empty">
                  没有可练习的错题。清除筛选后再试。
                </p>
              ) : (
                <>
                  <div className="wrongbook-list-head">
                    <h2>错题列表</h2>
                    <p>
                      共 {wrongItems.length} 道 · 按章节与题目顺序排列
                    </p>
                  </div>
                  <ol className="wrong-list" aria-label="错题列表">
                    {wrongItems.map(({ question, record }) => (
                      <li className="wrong-card" key={question.id}>
                        <div className="wrong-card__body">
                          <div className="question-meta wrong-card__meta">
                            <span className="question-type-badge">
                              {QUESTION_TYPE_LABELS[question.type]}
                            </span>
                            <span>
                              {bank.chapters.find(
                                (chapter) => chapter.id === question.chapterId,
                              )?.name ?? question.chapterId}
                            </span>
                            {question.tags && question.tags.length > 0 ? (
                              <span>标签：{question.tags.slice(0, 2).join('、')}</span>
                            ) : null}
                          </div>
                          <h3 className="wrong-card__stem">{question.stem}</h3>
                          <p className="wrong-card__last">
                            上次结果：{OUTCOME_LABELS[record.lastOutcome]} · 累计需复习{' '}
                            {record.wrongCount} 次
                          </p>
                        </div>
                        <div className="wrong-card__actions">
                          <button
                            type="button"
                            className="small-button small-button--primary"
                            disabled={actionBusy}
                            onClick={() => void startWrongPractice([question.id])}
                          >
                            重做这道题
                          </button>
                          <button
                            type="button"
                            className="small-button"
                            disabled={actionBusy}
                            onClick={() => void handleResolve(question.id, 'mastered')}
                          >
                            标记已掌握
                          </button>
                          <button
                            type="button"
                            className="text-button wrong-card__remove"
                            disabled={actionBusy}
                            onClick={() => void handleResolve(question.id, 'removed')}
                          >
                            移出错题本
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <p className="library-note wrongbook-note">
                 错题记录只保存在当前设备；“重做这道题”或开始错题练习不会清除记录，答对也不会自动移出。
              </p>
            </>
          )}
        </>
      )}
    </main>
  )
}
