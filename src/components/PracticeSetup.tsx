import { useEffect, useState, type FormEvent } from 'react'
import {
  QUESTION_TYPE_LABELS,
  type Bank,
  type Question,
  type QuestionType,
} from '../domain/bank'
import {
  PRACTICE_MODE_LABELS,
  getFilterCounts,
  getKnowledgePointGroups,
  getOrderedQuestions,
  summarizeSession,
  type PracticeFilters,
  type PracticeMode,
  type PracticeSession,
} from '../domain/practice'
import {
  doneQuestionIds,
  type QuestionMarkRecord,
} from '../domain/questionMarks'
import { listQuestionMarks } from '../storage/questionMarkRepository'
import { OptionShuffleToggle } from './OptionShuffleToggle'
import { PracticeFilterFields } from './PracticeFilterFields'

interface PracticeSetupProps {
  bank: Bank
  existingSession: PracticeSession | undefined
  onBack: () => void
  onResume: () => void
  onStart: (
    questionIds: string[],
    mode: PracticeMode,
    shuffleOptions: boolean,
  ) => Promise<void>
}

interface ModeOption {
  value: PracticeMode
  label: string
  description: string
}

const MODE_OPTIONS: ModeOption[] = [
  {
    value: 'sequential',
    label: '顺序刷题',
    description: '按章节与题目规范顺序',
  },
  {
    value: 'reverse',
    label: '倒序刷题',
    description: '把当前范围整体反转',
  },
  {
    value: 'random',
    label: '乱序刷题',
    description: '随机打乱，一轮内不重复',
  },
  {
    value: 'custom',
    label: '自定义刷题',
    description: '手动勾选题目并指定顺序',
  },
]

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

export function PracticeSetup({
  bank,
  existingSession,
  onBack,
  onResume,
  onStart,
}: PracticeSetupProps) {
  const [selectedTypes, setSelectedTypes] = useState<Set<QuestionType>>(new Set())
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(new Set())
  const [selectedKnowledgePoints, setSelectedKnowledgePoints] = useState<Set<string>>(
    new Set(),
  )
  const [mode, setMode] = useState<PracticeMode>(
    existingSession?.mode ?? 'sequential',
  )
  const [shuffleOptions, setShuffleOptions] = useState(false)
  const [customQuestionIds, setCustomQuestionIds] = useState<string[]>(() => {
    if (existingSession?.mode !== 'custom') return []
    const knownIds = new Set(bank.questions.map((question) => question.id))
    return existingSession.questionIds.filter((id) => knownIds.has(id))
  })
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState<string | null>(null)
  const [marks, setMarks] = useState<QuestionMarkRecord[] | null>(null)
  const [marksError, setMarksError] = useState<string | null>(null)
  const [marksReload, setMarksReload] = useState(0)
  const [ignoreDoneMark, setIgnoreDoneMark] = useState(false)

  useEffect(() => {
    let active = true
    setMarksError(null)
    listQuestionMarks()
      .then((records) => {
        if (active) setMarks(records)
      })
      .catch((error: unknown) => {
        if (active) {
          setMarksError(
            `读取已做标记失败：${errorText(error, '请稍后重试。')}`,
          )
        }
      })
    return () => {
      active = false
    }
  }, [marksReload])

  const filters: PracticeFilters = {
    types: [...selectedTypes],
    chapterIds: bank.chapters
      .filter((chapter) => selectedChapters.has(chapter.id))
      .map((chapter) => chapter.id),
    knowledgePointIds: [...selectedKnowledgePoints],
  }
  const doneSet = doneQuestionIds(marks ?? [], bank.subject.id)
  const doneInBank = bank.questions.filter((question) => doneSet.has(question.id)).length
  const effectiveBank =
    ignoreDoneMark || marks === null
      ? bank
      : {
          ...bank,
          questions: bank.questions.filter((question) => !doneSet.has(question.id)),
        }
  const counts = getFilterCounts(effectiveBank, filters)
  const orderedQuestions = getOrderedQuestions(effectiveBank, filters)
  const orderedIds = orderedQuestions.map((question) => question.id)
  const knowledgePointGroups = getKnowledgePointGroups(bank, filters.chapterIds)
  const questionById = new Map(
    bank.questions.map((question) => [question.id, question]),
  )
  const chapterName = (question: Question): string =>
    bank.chapters.find((chapter) => chapter.id === question.chapterId)?.name ??
    question.chapterId
  const selectedCustomQuestions = customQuestionIds
    .map((id) => questionById.get(id))
    .filter((question): question is Question => question !== undefined)
  const customIds = selectedCustomQuestions.map((question) => question.id)
  const activeSession =
    existingSession !== undefined && existingSession.completedAt === undefined
      ? existingSession
      : undefined
  const activeSummary = activeSession ? summarizeSession(activeSession) : undefined
  const startIds = mode === 'custom' ? customIds : orderedIds
  const noStartIds = startIds.length === 0
  const emptyRange = counts.total === 0 && noStartIds
  const emptyByDone =
    emptyRange && marks !== null && !ignoreDoneMark && doneInBank > 0
  const doneIdsKey = [...doneSet].sort().join('\u0000')

  useEffect(() => {
    if (marks === null || ignoreDoneMark) return
    setCustomQuestionIds((previous) => {
      const next = previous.filter((id) => !doneSet.has(id))
      return next.length === previous.length ? previous : next
    })
  }, [doneIdsKey, ignoreDoneMark, marks])

  function toggleChapter(chapterId: string) {
    const nextChapters = toggleValue(selectedChapters, chapterId)
    setSelectedChapters(nextChapters)

    if (nextChapters.size > 0) {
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

  function toggleCustomQuestion(questionId: string) {
    setStartError(null)
    setCustomQuestionIds((previous) =>
      previous.includes(questionId)
        ? previous.filter((id) => id !== questionId)
        : [...previous, questionId],
    )
  }

  function moveCustomQuestion(index: number, delta: -1 | 1) {
    setStartError(null)
    setCustomQuestionIds((previous) => {
      const destination = index + delta
      if (destination < 0 || destination >= previous.length) return previous
      const next = [...previous]
      const current = next[index]
      next[index] = next[destination]
      next[destination] = current
      return next
    })
  }

  function removeCustomQuestion(questionId: string) {
    setStartError(null)
    setCustomQuestionIds((previous) => previous.filter((id) => id !== questionId))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (noStartIds || starting || marks === null) return

    setStarting(true)
    setStartError(null)
    try {
      await onStart(startIds, mode, shuffleOptions)
    } catch (error) {
      setStartError(
        `开始练习失败：${errorText(error, '请稍后重试。')} 当前没有覆盖已有练习进度。`,
      )
      setStarting(false)
    }
  }

  let matchDetail: string
  if (mode === 'custom') {
    matchDetail =
      counts.total === 0
        ? `当前筛选没有候选题目；已选的 ${customIds.length} 道题仍可开始。`
        : customIds.length === 0
          ? '请从下方候选题中逐道加入；加入顺序就是作答顺序，可在右侧调整。'
          : `当前筛选匹配 ${counts.total} 道；已选 ${customIds.length} 道，将按你指定的顺序作答。`
  } else if (mode === 'reverse') {
    matchDetail = '将把当前范围整体反转后作答：后面的章节和题目先出现，一轮内不重复。'
  } else if (mode === 'random') {
    matchDetail = '开始时会随机打乱当前范围；每题只出现一次，退出再进入不会重新打乱。'
  } else {
    matchDetail =
      '同一维度内多选表示“任一”，不同维度需要同时满足。将按章节顺序、章节内题目顺序作答，一轮内不重复。'
  }

  return (
    <main className="shell practice-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button type="button" className="text-button" onClick={onBack}>
          ← 返回本地题库
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">PRACTICE SETUP / 选择范围与模式</p>
        <h1>选择练习范围</h1>
        <p className="screen-lede">
          当前题库：<strong>{bank.subject.name}</strong> · {bank.questions.length} 道题
        </p>
      </header>

      {activeSession && activeSummary ? (
        <div className="resume-banner">
          <div>
            <p className="resume-banner__title">
              你有一轮尚未完成的{PRACTICE_MODE_LABELS[activeSession.mode]}练习
            </p>
            <p className="resume-banner__detail">
              已完成 {activeSummary.finalized} / {activeSummary.total} 题
              {activeSummary.pendingSelfAssessment > 0
                ? ` · ${activeSummary.pendingSelfAssessment} 道题待自评`
                : ''}
              {Object.keys(activeSession.optionOrders ?? {}).length > 0
                ? ' · 选项乱序'
                : ''}
            </p>
          </div>
          <button type="button" className="secondary-button" onClick={onResume}>
            继续未完成练习
          </button>
        </div>
      ) : null}

      <form className="panel setup-panel" onSubmit={handleSubmit}>
        {marksError !== null ? (
          <div className="alert-banner practice-marks-error" role="alert">
            <span>{marksError}</span>
            <button
              type="button"
              className="small-button"
              onClick={() => {
                setMarks(null)
                setMarksReload((value) => value + 1)
              }}
            >
              重新读取
            </button>
          </div>
        ) : null}

        <div className="practice-done-policy">
          <div className="practice-done-policy__text">
            <p className="kicker">DONE QUESTIONS / 已做题目</p>
            <p aria-live="polite">
              {marks === null
                ? '正在读取已做标记…'
                : doneInBank === 0
                  ? '本题库还没有已做标记；新练习仍包含当前范围的全部题目。'
                  : ignoreDoneMark
                    ? `本题库已标记 ${doneInBank} 道已做过；当前无视标记，它们也会参与本次练习。`
                    : `本题库已标记 ${doneInBank} 道已做过；新练习默认不包含这些题。`}
            </p>
          </div>
          <label className="paper-ignore-toggle">
            <input
              type="checkbox"
              checked={ignoreDoneMark}
              disabled={marks === null || starting}
              onChange={(event) => {
                setStartError(null)
                setIgnoreDoneMark(event.target.checked)
              }}
            />
            <span>
              <strong>无视已做标记</strong>
              <small>让已做过的题也参与这次练习；不会修改标记。</small>
            </span>
          </label>
        </div>

        <PracticeFilterFields
          bank={bank}
          filters={filters}
          counts={counts}
          knowledgePointGroups={knowledgePointGroups}
          onToggleType={(type) =>
            setSelectedTypes((previous) => toggleValue(previous, type))
          }
          onToggleChapter={toggleChapter}
          onToggleKnowledgePoint={(id) =>
            setSelectedKnowledgePoints((previous) => toggleValue(previous, id))
          }
        />

        <fieldset className="filter-group mode-group">
          <legend>
            <span>练习模式</span>
            <small>单选 · 选一种作答顺序</small>
          </legend>
          <div className="mode-grid">
            {MODE_OPTIONS.map((option) => (
              <label className="mode-option" key={option.value}>
                <input
                  type="radio"
                  name="practice-mode"
                  value={option.value}
                  checked={mode === option.value}
                  onChange={() => {
                    setStartError(null)
                    setMode(option.value)
                  }}
                />
                <span className="mode-option__body">
                  <strong>{option.label}</strong>
                  <span>{option.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="option-shuffle-row">
          <OptionShuffleToggle
            checked={shuffleOptions}
            disabled={starting}
            onChange={(checked) => {
              setStartError(null)
              setShuffleOptions(checked)
            }}
          />
        </div>

        {mode === 'custom' ? (
          <fieldset className="filter-group custom-picker">
            <legend>
              <span>自定义题目与顺序</span>
              <small>从当前筛选候选中逐道加入</small>
            </legend>
            <div className="custom-picker__columns">
              <div className="custom-picker__column">
                <p className="custom-picker__column-title">
                  候选题 <small>{orderedQuestions.length} 道</small>
                </p>
                {orderedQuestions.length === 0 ? (
                  <p className="field-hint filter-empty">
                    当前筛选没有候选题目。可以调整题型、章节或知识点后再加入。
                  </p>
                ) : (
                  <ul className="custom-candidates" aria-label="自定义候选题目">
                    {orderedQuestions.map((question) => {
                      const position = customIds.indexOf(question.id)
                      const selected = position !== -1
                      return (
                        <li
                          className={`custom-candidate${selected ? ' is-selected' : ''}`}
                          key={question.id}
                        >
                          <div className="custom-candidate__meta">
                            <span className="question-type-badge">
                              {QUESTION_TYPE_LABELS[question.type]}
                            </span>
                            <span>{chapterName(question)}</span>
                            {selected ? (
                              <span className="custom-candidate__position">
                                已选第 {position + 1} 位
                              </span>
                            ) : null}
                          </div>
                          <p className="custom-candidate__stem">{question.stem}</p>
                          <button
                            type="button"
                            className={
                              selected
                                ? 'small-button'
                                : 'small-button small-button--primary'
                            }
                            aria-label={`${selected ? '从自定义列表移除' : '加入自定义列表'}：${question.stem}`}
                            aria-pressed={selected}
                            disabled={starting}
                            onClick={() => toggleCustomQuestion(question.id)}
                          >
                            {selected ? '已加入' : '加入自定义'}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

              <div className="custom-picker__column">
                <p className="custom-picker__column-title">
                  已选顺序 <small>{selectedCustomQuestions.length} 道</small>
                </p>
                {selectedCustomQuestions.length === 0 ? (
                  <p className="field-hint custom-selected-empty">
                    还没有选择题目。在左侧按想要的作答顺序加入。
                  </p>
                ) : (
                  <ol className="custom-selected" aria-label="已选自定义题目顺序">
                    {selectedCustomQuestions.map((question, index) => (
                      <li className="custom-selected__item" key={question.id}>
                        <span className="custom-selected__index" aria-hidden="true">
                          {index + 1}
                        </span>
                        <div className="custom-selected__body">
                          <p>{question.stem}</p>
                          <span>
                            {QUESTION_TYPE_LABELS[question.type]} · {chapterName(question)}
                          </span>
                        </div>
                        <div className="custom-selected__controls">
                          <button
                            type="button"
                            className="mini-button"
                            aria-label={`上移第 ${index + 1} 位：${question.stem}`}
                            disabled={index === 0 || starting}
                            onClick={() => moveCustomQuestion(index, -1)}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className="mini-button"
                            aria-label={`下移第 ${index + 1} 位：${question.stem}`}
                            disabled={index === selectedCustomQuestions.length - 1 || starting}
                            onClick={() => moveCustomQuestion(index, 1)}
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            className="mini-button"
                            aria-label={`移除自定义题目：${question.stem}`}
                            disabled={starting}
                            onClick={() => removeCustomQuestion(question.id)}
                          >
                            移除
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          </fieldset>
        ) : null}

        <div
          className={`setup-match${emptyRange ? ' setup-match--empty' : ''}`}
          aria-live="polite"
        >
          <p className="setup-match__count">
            <strong>{counts.total}</strong> 道题匹配当前范围
          </p>
          {emptyRange ? (
            <p className="setup-match__detail setup-match__empty">
              {emptyByDone
                ? '当前范围没有可练习的题目：符合条件的题都已标记为已做过。可以勾选上方“无视已做标记”或调整筛选条件。'
                : '当前范围没有匹配题目，请调整筛选条件。'}
            </p>
          ) : (
            <p className="setup-match__detail">{matchDetail}</p>
          )}
        </div>

        {startError ? (
          <p className="alert-banner setup-error" role="alert">
            {startError}
          </p>
        ) : null}

        <div className="action-row setup-actions">
          <button
            type="submit"
            className="primary-button"
            disabled={noStartIds || starting || marks === null}
          >
            {starting
              ? '正在开始…'
              : activeSession
                ? `重新开始并替换进度（${startIds.length} 道）`
                : `开始${PRACTICE_MODE_LABELS[mode]}练习（${startIds.length} 道）`}
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={onBack}
            disabled={starting}
          >
            取消
          </button>
        </div>
        {activeSession ? (
          <p className="field-hint">
            开始新一轮会替换当前未完成的练习进度；已记录的错题不会清空。
          </p>
        ) : (
          <p className="field-hint">开始后会逐题作答；可以随时退出，进度保留在这台设备。</p>
        )}
      </form>
    </main>
  )
}
