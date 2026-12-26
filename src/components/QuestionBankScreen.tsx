import { useEffect, useState } from 'react'
import {
  QUESTION_TYPE_LABELS,
  isSelfAssessedQuestion,
  type Question,
  type QuestionType,
} from '../domain/bank'
import {
  getFilterCounts,
  getKnowledgePointGroups,
  getOrderedQuestions,
  type PracticeFilters,
} from '../domain/practice'
import {
  doneQuestionIds,
  type QuestionMarkRecord,
} from '../domain/questionMarks'
import type { StoredBank } from '../storage/bankRepository'
import {
  listQuestionMarks,
  setQuestionMark,
} from '../storage/questionMarkRepository'
import { PracticeFilterFields } from './PracticeFilterFields'

interface QuestionBankScreenProps {
  banks: StoredBank[]
  initialSubjectId: string
  onBack: () => void
}

type DoneFilter = 'all' | 'done' | 'undone'

interface DisplayOption {
  id: string
  text: string
  mark: string
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== ''
    ? error.message
    : fallback
}

function toggleValue<T>(values: Set<T>, value: T): Set<T> {
  const next = new Set(values)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

function displayOptions(question: Question): DisplayOption[] {
  if (question.type === 'single_choice' || question.type === 'multiple_choice') {
    return question.options.map((option) => ({
      id: option.id,
      text: option.text,
      mark: option.id,
    }))
  }
  if (question.type === 'true_false') {
    return [
      { id: 'true', text: '正确', mark: '✓' },
      { id: 'false', text: '错误', mark: '✗' },
    ]
  }
  return []
}

function correctOptionIds(question: Question): string[] {
  if (question.type === 'single_choice') return [question.answer]
  if (question.type === 'multiple_choice') return question.answer
  if (question.type === 'true_false') return [question.answer ? 'true' : 'false']
  return []
}

function detailedCorrectAnswer(question: Question): string {
  if (question.type === 'single_choice') {
    const option = question.options.find((item) => item.id === question.answer)
    return option ? `${option.id}. ${option.text}` : question.answer
  }
  if (question.type === 'multiple_choice') {
    return question.answer
      .map((answer) => {
        const option = question.options.find((item) => item.id === answer)
        return option ? `${option.id}. ${option.text}` : answer
      })
      .join('；')
  }
  if (question.type === 'true_false') return question.answer ? '正确' : '错误'
  return question.answer
}

export function QuestionBankScreen({
  banks,
  initialSubjectId,
  onBack,
}: QuestionBankScreenProps) {
  const initialRecord =
    banks.find((record) => record.subjectId === initialSubjectId) ?? banks[0]
  const [subjectId, setSubjectId] = useState(initialRecord?.subjectId ?? '')
  const [marks, setMarks] = useState<QuestionMarkRecord[] | null>(null)
  const [marksError, setMarksError] = useState<string | null>(null)
  const [marksReload, setMarksReload] = useState(0)
  const [selectedTypes, setSelectedTypes] = useState<Set<QuestionType>>(new Set())
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(new Set())
  const [selectedKnowledgePoints, setSelectedKnowledgePoints] = useState<Set<string>>(
    new Set(),
  )
  const [doneFilter, setDoneFilter] = useState<DoneFilter>('all')
  const [query, setQuery] = useState('')
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [toggleError, setToggleError] = useState<string | null>(null)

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

  const bankRecord =
    banks.find((record) => record.subjectId === subjectId) ?? banks[0]

  if (bankRecord === undefined) {
    return (
      <main className="shell practice-main qbank-main">
        <nav className="screen-nav" aria-label="页面导航">
          <button type="button" className="text-button" onClick={onBack}>
            ← 返回本地题库
          </button>
        </nav>
        <section className="panel result-panel result-panel--error">
          <h1>还没有可浏览的题库</h1>
          <p className="result-lede">请先在本地题库导入一个题库 JSON 文件。</p>
        </section>
      </main>
    )
  }

  const bank = bankRecord.bank
  const filters: PracticeFilters = {
    types: [...selectedTypes],
    chapterIds: bank.chapters
      .filter((chapter) => selectedChapters.has(chapter.id))
      .map((chapter) => chapter.id),
    knowledgePointIds: [...selectedKnowledgePoints],
  }
  const counts = getFilterCounts(bank, filters)
  const knowledgePointGroups = getKnowledgePointGroups(bank, filters.chapterIds)
  const doneSet = doneQuestionIds(marks ?? [], bankRecord.subjectId)
  const orderedQuestions = getOrderedQuestions(bank, filters)
  const normalizedQuery = query.trim().toLowerCase()
  const queryFiltered = orderedQuestions.filter((question) => {
    if (normalizedQuery === '') return true
    return (
      question.stem.toLowerCase().includes(normalizedQuery) ||
      question.id.toLowerCase().includes(normalizedQuery) ||
      (question.source?.toLowerCase().includes(normalizedQuery) ?? false)
    )
  })
  const filteredQuestions = queryFiltered.filter((question) => {
    if (doneFilter === 'all') return true
    const done = doneSet.has(question.id)
    return doneFilter === 'done' ? done : !done
  })
  const totalDone = [...doneSet].filter((id) =>
    bank.questions.some((question) => question.id === id),
  ).length
  const totalQuestionCount = bank.questions.length
  const chapterName = new Map(bank.chapters.map((chapter) => [chapter.id, chapter.name]))
  const knowledgePointName = new Map(
    bank.knowledgePoints.map((knowledgePoint) => [
      knowledgePoint.id,
      knowledgePoint.name,
    ]),
  )

  function clearFilters() {
    setSelectedTypes(new Set())
    setSelectedChapters(new Set())
    setSelectedKnowledgePoints(new Set())
    setDoneFilter('all')
    setQuery('')
    setToggleError(null)
  }

  function changeSubject(nextSubjectId: string) {
    setSubjectId(nextSubjectId)
    clearFilters()
  }

  function toggleChapter(chapterId: string) {
    const next = toggleValue(selectedChapters, chapterId)
    setSelectedChapters(next)
    if (next.size > 0) {
      const allowed = new Set(
        bank.knowledgePoints
          .filter((knowledgePoint) => next.has(knowledgePoint.chapterId))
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

  async function toggleDone(questionId: string) {
    if (togglingId !== null) return
    const nextDone = !doneSet.has(questionId)
    const previousMarks = marks ?? []
    const optimistic: QuestionMarkRecord = {
      storageVersion: 1,
      subjectId: bankRecord.subjectId,
      questionId,
      done: nextDone,
      source: 'manual',
      updatedAt: new Date().toISOString(),
    }
    setTogglingId(questionId)
    setToggleError(null)
    setMarks((previous) => [
      ...(previous ?? []).filter(
        (mark) =>
          !(mark.subjectId === optimistic.subjectId && mark.questionId === questionId),
      ),
      optimistic,
    ])
    try {
      const record = await setQuestionMark(
        bankRecord.subjectId,
        questionId,
        nextDone,
      )
      setMarks((previous) => [
        ...(previous ?? []).filter(
          (mark) =>
            !(mark.subjectId === record.subjectId && mark.questionId === record.questionId),
        ),
        record,
      ])
    } catch (error) {
      setMarks(previousMarks)
      setToggleError(
        `保存已做标记失败：${errorText(error, '请稍后重试。')} 这道题的状态没有改变。`,
      )
    } finally {
      setTogglingId(null)
    }
  }

  const marksUnavailable = marks === null

  return (
    <main className="shell practice-main qbank-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button type="button" className="text-button" onClick={onBack}>
          ← 返回本地题库
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">QUESTION BANK / 本地题库</p>
        <h1>题库浏览</h1>
        <p className="screen-lede">
          查看导入后的题目，并自行标记或取消“已做过”。作答提交会自动记为已做过；组卷默认排除已做过标记，可在组卷页关闭该限制。
        </p>
      </header>

      <section className="panel paper-section qbank-filter-panel" aria-labelledby="qbank-filter-title">
        <div className="paper-section__head">
          <div>
            <p className="kicker">BROWSE & MARK</p>
            <h2 id="qbank-filter-title">筛选题目</h2>
          </div>
          <p className="qbank-summary" role="status">
            {marks === null
              ? '正在读取已做标记…'
              : `本题库共 ${totalQuestionCount} 道题 · 已标记已做过 ${totalDone} 道`}
          </p>
        </div>

        <div className="qbank-toolbar">
          <label className="paper-field">
            <span>题库科目</span>
            <select
              value={bankRecord.subjectId}
              onChange={(event) => changeSubject(event.target.value)}
            >
              {banks.map((record) => (
                <option key={record.subjectId} value={record.subjectId}>
                  {record.bank.subject.name}
                </option>
              ))}
            </select>
          </label>
          <label className="paper-field qbank-search-field">
            <span>搜索题目</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="按题干、题目 id 或来源搜索"
            />
          </label>
          <label className="paper-field">
            <span>完成状态</span>
            <select
              value={doneFilter}
              onChange={(event) => setDoneFilter(event.target.value as DoneFilter)}
            >
              <option value="all">全部状态</option>
              <option value="undone">只看未做过</option>
              <option value="done">只看已做过</option>
            </select>
          </label>
          <button type="button" className="small-button qbank-reset" onClick={clearFilters}>
            清除筛选
          </button>
        </div>

        <PracticeFilterFields
          bank={bank}
          filters={filters}
          counts={counts}
          knowledgePointGroups={knowledgePointGroups}
          onToggleType={(type) => setSelectedTypes((previous) => toggleValue(previous, type))}
          onToggleChapter={toggleChapter}
          onToggleKnowledgePoint={(id) =>
            setSelectedKnowledgePoints((previous) => toggleValue(previous, id))
          }
        />
      </section>

      {toggleError ? (
        <p className="alert-banner qbank-toggle-error" role="alert">
          {toggleError}
        </p>
      ) : null}

      <section className="panel paper-section qbank-list-panel" aria-labelledby="question-bank-list-title">
        <div className="paper-section__head">
          <div>
            <p className="kicker">QUESTIONS / 题目列表</p>
            <h2 id="question-bank-list-title">题目列表</h2>
          </div>
          <p className="qbank-result-summary" role="status">
            {marks === null
              ? '正在读取已做标记…'
              : `显示 ${filteredQuestions.length} / ${totalQuestionCount} 道` +
                (normalizedQuery === '' ? '' : ` · 搜索命中 ${queryFiltered.length} 道`)}
          </p>
        </div>

        {marksError !== null ? (
          <div className="result-panel result-panel--error qbank-marks-error" role="alert">
            <p>{marksError}</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                setMarks(null)
                setMarksReload((value) => value + 1)
              }}
            >
              重新读取
            </button>
          </div>
        ) : marksUnavailable ? (
          <p className="loading-line" role="status">
            正在读取已做标记…
          </p>
        ) : filteredQuestions.length === 0 ? (
          <div className="qbank-empty" role="status">
            <p>
              {queryFiltered.length === 0
                ? '当前筛选没有匹配的题目。'
                : doneFilter === 'done'
                  ? '当前筛选下还没有已做过的题。'
                  : '当前筛选下所有题都已经做过了。'}
            </p>
            <button type="button" className="small-button" onClick={clearFilters}>
              清除筛选查看全部
            </button>
          </div>
        ) : (
          <>
            <p className="qbank-list-hint">
              每张卡片右上角可切换“已做过”。展开“查看选项、答案与解析”可核对题目内容。
            </p>
            <ol className="question-bank-list" aria-label="题目列表">
              {filteredQuestions.map((question) => {
                const done = doneSet.has(question.id)
                const options = displayOptions(question)
                const correctIds = correctOptionIds(question)
                const knowledgePoints = (question.knowledgePointIds ?? [])
                  .map((id) => knowledgePointName.get(id))
                  .filter((name): name is string => name !== undefined)
                return (
                  <li
                    key={question.id}
                    className={`question-bank-card${done ? ' is-done' : ''}`}
                    data-question-id={question.id}
                  >
                    <div className="question-bank-card__head">
                      <div className="question-meta">
                        <span className="question-type-badge">
                          {QUESTION_TYPE_LABELS[question.type]}
                        </span>
                        <span>{chapterName.get(question.chapterId) ?? question.chapterId}</span>
                        {knowledgePoints.length > 0 ? (
                          <span>知识点：{knowledgePoints.slice(0, 3).join('、')}</span>
                        ) : null}
                        {question.tags && question.tags.length > 0 ? (
                          <span>标签：{question.tags.slice(0, 3).join('、')}</span>
                        ) : null}
                      </div>
                      <label className="qbank-mark-toggle">
                        <input
                          type="checkbox"
                          checked={done}
                          disabled={togglingId !== null}
                          aria-label="已做过"
                          onChange={() => void toggleDone(question.id)}
                        />
                        <span>{done ? '已做过' : '标记已做过'}</span>
                      </label>
                    </div>

                    <h3 className="question-bank-stem">{question.stem}</h3>

                    <details className="qbank-details">
                      <summary>查看选项、答案与解析</summary>
                      <div className="qbank-details__body">
                        {options.length > 0 ? (
                          <ul className="qbank-option-list" aria-label="选项">
                            {options.map((option) => (
                              <li
                                key={option.id}
                                className={correctIds.includes(option.id) ? 'is-correct' : ''}
                              >
                                <span className="qbank-option-mark">{option.mark}</span>
                                <span>{option.text}</span>
                                {correctIds.includes(option.id) ? (
                                  <span className="qbank-option-tag">正确答案</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : null}

                        <div className="qbank-answer-block">
                          <h4>
                            {isSelfAssessedQuestion(question) ? '参考答案' : '正确答案'}
                          </h4>
                          <p className="content-text">{detailedCorrectAnswer(question)}</p>
                        </div>

                        <div className="explanation-block">
                          <h4>解析</h4>
                          {question.explanation ? (
                            <p className="content-text">{question.explanation}</p>
                          ) : (
                            <p className="explanation-empty">本题暂无解析。</p>
                          )}
                        </div>
                      </div>
                    </details>
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </section>

      <p className="library-note">
        “已做过”标记与错题记录相互独立：标记不会清除错题，答对也不会自动解除错题。已做标记只影响组卷抽题，不会自动缩小普通练习的范围。
      </p>
    </main>
  )
}
