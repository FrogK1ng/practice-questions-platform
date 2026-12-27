import { useEffect, useId, useRef, useState } from 'react'
import {
  QUESTION_TYPE_LABELS,
  isSelfAssessedQuestion,
  type Bank,
  type Question,
} from '../domain/bank'
import {
  SELF_ASSESSMENTS,
  gradeObjective,
  isObjectiveQuestion,
  type SelfAssessment,
  type UserResponse,
} from '../domain/practice'
import {
  ariaKeyShortcut,
  formatShortcut,
  type ChoiceOptionAction,
  type SelfAssessmentShortcutAction,
  type ShortcutBindings,
} from '../domain/keyboard'
import {
  optionForShortcutAction,
  selfAssessmentForShortcutAction,
  selfAssessmentShortcutAction,
} from '../domain/questionShortcuts'
import {
  correctChoiceDisplayMarks,
  optionDisplayLabel,
  optionDisplayMark,
  orderOptionsByIds,
} from '../domain/optionOrder'
import {
  assessPaperShortAnswer,
  getExamQuestionIds,
  getMissingExamQuestionIds,
  isExamResponseComplete,
  submitPaperExam,
  summarizePaperExam,
  type PaperExam,
  type PaperExamSection,
} from '../domain/paper'
import {
  savePaperExam,
  savePaperExamSelfAssessment,
  saveSubmittedPaperExam,
} from '../storage/paperRepository'
import { useQuestionShortcuts } from './useQuestionShortcuts'

interface PaperExamRunnerProps {
  bank: Bank
  exam: PaperExam
  onExit: () => void
  shortcuts: ShortcutBindings
  shortcutsEnabled: boolean
}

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

function scrollToTop(): void {
  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }
}

function displayOptions(
  question: Question,
  optionOrder?: readonly string[],
): DisplayOption[] {
  if (question.type === 'single_choice' || question.type === 'multiple_choice') {
    return orderOptionsByIds(question.options, optionOrder).map((option, index) => ({
      id: option.id,
      text: option.text,
      mark: optionOrder === undefined ? option.id : optionDisplayLabel(index),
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

function isOptionChecked(
  question: Question,
  response: UserResponse | undefined,
  optionId: string,
): boolean {
  if (question.type === 'multiple_choice') {
    return Array.isArray(response) && response.includes(optionId)
  }
  if (question.type === 'true_false') {
    return response === (optionId === 'true')
  }
  return response === optionId
}

function selectedOptionIds(question: Question, response: UserResponse): string[] {
  if (question.type === 'true_false') {
    return typeof response === 'boolean' ? [response ? 'true' : 'false'] : []
  }
  if (Array.isArray(response)) return response
  return typeof response === 'string' ? [response] : []
}

function correctOptionIds(question: Question): string[] {
  if (question.type === 'single_choice') return [question.answer]
  if (question.type === 'multiple_choice') return question.answer
  if (question.type === 'true_false') return [question.answer ? 'true' : 'false']
  return []
}

function shortCorrectAnswer(
  question: Question,
  optionOrder?: readonly string[],
): string {
  if (question.type === 'single_choice' || question.type === 'multiple_choice') {
    return correctChoiceDisplayMarks(question, optionOrder).join('、')
  }
  if (question.type === 'true_false') return question.answer ? '正确' : '错误'
  return ''
}

function detailedCorrectAnswer(
  question: Question,
  optionOrder?: readonly string[],
): string {
  if (question.type === 'single_choice') {
    const option = question.options.find((item) => item.id === question.answer)
    return option
      ? `${optionDisplayMark(question, question.answer, optionOrder)}. ${option.text}`
      : question.answer
  }
  if (question.type === 'multiple_choice') {
    if (optionOrder !== undefined) {
      const correct = new Set(question.answer)
      return orderOptionsByIds(question.options, optionOrder)
        .flatMap((option, index) =>
          correct.has(option.id)
            ? [`${optionDisplayLabel(index)}. ${option.text}`]
            : [],
        )
        .join('；')
    }
    return question.answer
      .map((answer) => {
        const option = question.options.find((item) => item.id === answer)
        return option ? `${option.id}. ${option.text}` : answer
      })
      .join('；')
  }
  if (question.type === 'true_false') return question.answer ? '正确' : '错误'
  return ''
}

function selfAssessmentLabel(value: SelfAssessment): string {
  return SELF_ASSESSMENTS.find((item) => item.value === value)?.label ?? value
}

function examQuestionPoints(exam: PaperExam): Map<string, number> {
  const points = new Map<string, number>()
  for (const section of exam.sections) {
    for (const questionId of section.questionIds) {
      points.set(questionId, section.pointsPerQuestion)
    }
  }
  return points
}

function questionSection(exam: PaperExam, questionId: string): PaperExamSection | undefined {
  return exam.sections.find((section) => section.questionIds.includes(questionId))
}

function examTip(question: Question): string {
  if (isSelfAssessedQuestion(question)) {
    return '先写下你的答案；交卷后才会显示参考答案并完成自评。作答会实时保存在本机。'
  }
  return '先选你的答案；考试模式下交卷前不会显示对错或解析，交卷后统一反馈。'
}

export function PaperExamRunner({
  bank,
  exam: initialExam,
  onExit,
  shortcuts,
  shortcutsEnabled,
}: PaperExamRunnerProps) {
  const [exam, setExam] = useState(initialExam)
  const examRef = useRef(initialExam)
  examRef.current = exam
  const [error, setError] = useState<string | null>(null)
  const [confirmingSubmit, setConfirmingSubmit] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [reviewIndex, setReviewIndex] = useState(0)
  const [savingAssessmentId, setSavingAssessmentId] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const pointerOptionRef = useRef<string | null>(null)
  const stemId = useId()
  const shortAnswerId = useId()

  const questionIds = getExamQuestionIds(exam)
  const missingIds = getMissingExamQuestionIds(exam, bank)
  const submitted = exam.submittedAt !== undefined
  const total = questionIds.length
  const displayedIndex = submitted
    ? Math.min(reviewIndex, Math.max(total - 1, 0))
    : Math.min(Math.max(exam.currentIndex, 0), Math.max(total - 1, 0))
  const displayedQuestionId = questionIds[displayedIndex]
  const displayedQuestionType =
    displayedQuestionId === undefined
      ? undefined
      : bank.questions.find((question) => question.id === displayedQuestionId)?.type
  const nextShortcut = shortcuts.nextQuestion
  const nextShortcutLabel =
    nextShortcut === null ? null : formatShortcut(nextShortcut)

  useEffect(() => {
    if (missingIds.length > 0) return
    const heading = headingRef.current
    if (heading !== null) {
      if (typeof heading.scrollIntoView === 'function') {
        heading.scrollIntoView({ block: 'start' })
      }
      heading.focus({ preventScroll: true })
    }
  }, [displayedQuestionId, submitted, missingIds.length])

  const shortcutsReady =
    shortcutsEnabled && missingIds.length === 0 && displayedQuestionId !== undefined
  const canChooseInExam =
    shortcutsReady &&
    displayedQuestionType !== undefined &&
    !submitted &&
    !confirmingSubmit &&
    !submitting
  const canChooseChoiceInExam =
    canChooseInExam &&
    (displayedQuestionType === 'single_choice' ||
      displayedQuestionType === 'multiple_choice')
  const displayedAnswer =
    displayedQuestionId === undefined ? undefined : exam.answers[displayedQuestionId]
  const canSelfAssessInExam =
    shortcutsReady &&
    submitted &&
    savingAssessmentId === null &&
    (displayedQuestionType === 'fill_blank' ||
      displayedQuestionType === 'short_answer') &&
    displayedAnswer !== undefined &&
    typeof displayedAnswer.response === 'string' &&
    displayedAnswer.response.trim() !== ''
  useQuestionShortcuts(shortcuts, {
    nextQuestion: {
      enabled:
        shortcutsReady &&
        displayedIndex < total - 1 &&
        !confirmingSubmit &&
        !submitting &&
        savingAssessmentId === null,
      run: () => {
        if (submitted) goToReviewIndex(displayedIndex + 1)
        else goToExamIndex(displayedIndex + 1)
      },
    },
    optionA: {
      enabled: canChooseChoiceInExam,
      run: () => handleAnswerShortcut('optionA'),
    },
    optionB: {
      enabled: canChooseChoiceInExam,
      run: () => handleAnswerShortcut('optionB'),
    },
    optionC: {
      enabled: canChooseChoiceInExam,
      run: () => handleAnswerShortcut('optionC'),
    },
    optionD: {
      enabled: canChooseChoiceInExam,
      run: () => handleAnswerShortcut('optionD'),
    },
    trueAnswer: {
      enabled: canChooseInExam && displayedQuestionType === 'true_false',
      run: () => handleAnswerShortcut('trueAnswer'),
    },
    falseAnswer: {
      enabled: canChooseInExam && displayedQuestionType === 'true_false',
      run: () => handleAnswerShortcut('falseAnswer'),
    },
    selfKnown: {
      enabled: canSelfAssessInExam,
      run: () => handleSelfAssessmentShortcut('selfKnown'),
    },
    selfFuzzy: {
      enabled: canSelfAssessInExam,
      run: () => handleSelfAssessmentShortcut('selfFuzzy'),
    },
    selfUnknown: {
      enabled: canSelfAssessInExam,
      run: () => handleSelfAssessmentShortcut('selfUnknown'),
    },
  })

  if (missingIds.length > 0) {
    return (
      <main className="shell practice-main exam-main">
        <nav className="screen-nav" aria-label="页面导航">
          <button type="button" className="text-button" onClick={onExit}>
            ← 返回组卷中心
          </button>
        </nav>
        <section className="panel result-panel result-panel--error">
          <p className="kicker kicker--danger">EXAM / 无法继续</p>
          <h1>试卷与当前题库不一致</h1>
          <p className="result-lede">
            题库已经更新，这份试卷中有 {missingIds.length} 道题在当前题库中不存在。请返回组卷中心重新生成试卷。
          </p>
          <div className="action-row">
            <button type="button" className="primary-button" onClick={onExit}>
              返回组卷中心
            </button>
          </div>
        </section>
      </main>
    )
  }

  const questionById = new Map(bank.questions.map((question) => [question.id, question]))
  const pointsByQuestion = examQuestionPoints(exam)
  const currentQuestion =
    displayedQuestionId === undefined ? undefined : questionById.get(displayedQuestionId)
  const currentSection =
    displayedQuestionId === undefined
      ? undefined
      : questionSection(exam, displayedQuestionId)
  const currentAnswer =
    displayedQuestionId === undefined ? undefined : exam.answers[displayedQuestionId]

  if (displayedQuestionId === undefined || currentQuestion === undefined) {
    return (
      <main className="shell practice-main exam-main">
        <nav className="screen-nav" aria-label="页面导航">
          <button type="button" className="text-button" onClick={onExit}>
            ← 返回组卷中心
          </button>
        </nav>
        <section className="panel result-panel result-panel--error">
          <p className="kicker kicker--danger">EXAM / 无法继续</p>
          <h1>试卷没有可显示的题目</h1>
          <p className="result-lede">请返回组卷中心重新生成试卷。</p>
        </section>
      </main>
    )
  }

  const answeredCount = questionIds.filter((questionId) => {
    const question = questionById.get(questionId)
    if (question === undefined) return false
    return isExamResponseComplete(question, exam.answers[questionId]?.response ?? '')
  }).length

  function commitExam(next: PaperExam, persist = true) {
    examRef.current = next
    setExam(next)
    if (!persist) return
    void savePaperExam(next).catch((cause: unknown) => {
      setError(
        `保存考试进度失败：${errorText(cause, '请稍后重试。')} 刚刚的修改尚未写入本地。`,
      )
    })
  }

  function saveResponse(questionId: string, response: UserResponse) {
    const current = examRef.current
    if (current.submittedAt !== undefined) return
    const now = new Date().toISOString()
    const existing = current.answers[questionId]
    const next: PaperExam = {
      ...current,
      updatedAt: now,
      answers: {
        ...current.answers,
        [questionId]: { ...existing, response, savedAt: now },
      },
    }
    setError(null)
    commitExam(next)
  }

  function chooseExamOption(optionId: string) {
    if (currentQuestion === undefined) return
    const current = examRef.current
    if (current.submittedAt !== undefined) return
    const response = current.answers[displayedQuestionId]?.response
    if (currentQuestion.type === 'multiple_choice') {
      const selected = Array.isArray(response) ? response : []
      const nextSelected = selected.includes(optionId)
        ? selected.filter((id) => id !== optionId)
        : [...selected, optionId]
      saveResponse(displayedQuestionId, nextSelected)
    } else if (currentQuestion.type === 'true_false') {
      saveResponse(displayedQuestionId, optionId === 'true')
    } else {
      saveResponse(displayedQuestionId, optionId)
    }
  }

  function handleAnswerShortcut(
    action: ChoiceOptionAction | 'trueAnswer' | 'falseAnswer',
  ) {
    if (currentQuestion === undefined) return
    if (examRef.current.submittedAt !== undefined) return
    if (action === 'trueAnswer' || action === 'falseAnswer') {
      if (currentQuestion.type !== 'true_false') return
      saveResponse(displayedQuestionId, action === 'trueAnswer')
      return
    }
    const optionId = optionForShortcutAction(
      currentQuestion,
      action,
      examRef.current.optionOrders?.[displayedQuestionId],
    )
    if (optionId !== undefined) chooseExamOption(optionId)
  }

  function handleSelfAssessmentShortcut(action: SelfAssessmentShortcutAction) {
    if (displayedQuestionId === undefined) return
    void handleSelfAssessment(
      displayedQuestionId,
      selfAssessmentForShortcutAction(action),
    )
  }

  function goToExamIndex(index: number) {
    if (index < 0 || index >= total || submitting) return
    setConfirmingSubmit(false)
    const current = examRef.current
    if (index === current.currentIndex) return
    commitExam({
      ...current,
      currentIndex: index,
      updatedAt: new Date().toISOString(),
    })
  }

  function goToReviewIndex(index: number) {
    if (index < 0 || index >= total) return
    setReviewIndex(index)
  }

  async function handleConfirmSubmit() {
    if (submitting) return
    const current = examRef.current
    if (current.submittedAt !== undefined) return
    setSubmitting(true)
    setError(null)
    try {
      const prepared = submitPaperExam(current, bank, new Date().toISOString())
      await saveSubmittedPaperExam(prepared.exam, prepared.outcomes)
      examRef.current = prepared.exam
      setExam(prepared.exam)
      setConfirmingSubmit(false)
      setReviewIndex(0)
      scrollToTop()
    } catch (cause) {
      setError(
        `交卷失败：${errorText(cause, '请稍后重试。')} 试卷仍保留，已作答内容没有被清除。`,
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function handleSelfAssessment(questionId: string, value: SelfAssessment) {
    if (savingAssessmentId !== null || submitting) return
    if (examRef.current.answers[questionId]?.selfAssessment === value) return
    setSavingAssessmentId(questionId)
    setError(null)
    try {
      const assessed = assessPaperShortAnswer(
        examRef.current,
        bank,
        questionId,
        value,
        new Date().toISOString(),
      )
      await savePaperExamSelfAssessment(assessed.exam, assessed.outcome)
      examRef.current = assessed.exam
      setExam(assessed.exam)
    } catch (cause) {
      setError(
        `保存参考答案自评失败：${errorText(cause, '请稍后重试。')} 自评尚未保存，请重试。`,
      )
    } finally {
      setSavingAssessmentId(null)
    }
  }

  if (!submitted) {
    const selectedResponse = currentAnswer?.response
    const isMultiple = currentQuestion.type === 'multiple_choice'
    const unansweredInExam = total - answeredCount
    return (
      <main className="shell practice-main exam-main">
        <div className="exam-topbar">
          <button
            type="button"
            className="text-button"
            onClick={onExit}
            disabled={submitting}
          >
            ← 保存并退出考试
          </button>
          <span className="exam-mode-pill">考试模式 · 交卷前不显示答案</span>
        </div>

        <header className="exam-header">
          <div>
            <p className="kicker">EXAM / 考试模式</p>
            <h1>{exam.title}</h1>
            <p className="screen-lede">
              {bank.subject.name} · {total} 道题 · 满分 {exam.totalPoints} 分
              {exam.timeLimitMinutes !== undefined
                ? ` · 建议时长 ${exam.timeLimitMinutes} 分钟`
                : ''}
            </p>
          </div>
          <div className="exam-header__side">
            <p className="exam-answered">
              已答 <strong>{answeredCount}</strong> / {total}
            </p>
            <button
              type="button"
              className="primary-button"
              onClick={() => setConfirmingSubmit(true)}
              disabled={submitting || confirmingSubmit}
            >
              交卷
            </button>
          </div>
        </header>

        {exam.timeLimitMinutes !== undefined ? (
          <p className="exam-timer-note">
            建议在 {exam.timeLimitMinutes} 分钟内完成；当前版本不强制到点交卷，退出或刷新后会保留作答进度。
          </p>
        ) : null}

        {confirmingSubmit ? (
          <section
            className="panel exam-confirm-panel"
            role="region"
            aria-label="确认交卷"
          >
            <h2>确认交卷？</h2>
            <p>
              已答 {answeredCount} / {total} 题。
              {unansweredInExam > 0
                ? `还有 ${unansweredInExam} 道未作答，未作答题按 0 分计。`
                : '所有题目均已作答。'}
              交卷后会锁定答案并统一显示判分与解析；如有简答题或填空题，还需要在结果页对照参考答案完成自评。
            </p>
            <div className="action-row">
              <button
                type="button"
                className="primary-button"
                onClick={() => void handleConfirmSubmit()}
                disabled={submitting}
              >
                {submitting ? '正在交卷…' : '确认交卷并查看结果'}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setConfirmingSubmit(false)}
                disabled={submitting}
              >
                继续作答
              </button>
            </div>
          </section>
        ) : null}

        {error ? (
          <p className="alert-banner exam-error" role="alert">
            {error}
          </p>
        ) : null}

        <section className="panel question-panel exam-question-panel" aria-labelledby={stemId}>
          <div className="question-meta">
            <span className="question-type-badge">
              {QUESTION_TYPE_LABELS[currentQuestion.type]}
            </span>
            <span>{currentSection?.name ?? '试卷题目'}</span>
            <span>本题 {pointsByQuestion.get(displayedQuestionId) ?? 0} 分</span>
            <span>
              第 {displayedIndex + 1} / {total} 题
            </span>
          </div>

          <h2
            id={stemId}
            ref={headingRef}
            tabIndex={-1}
            className="question-stem"
          >
            {currentQuestion.stem}
          </h2>
          <p className="question-tip">{examTip(currentQuestion)}</p>
          {exam.optionOrders?.[displayedQuestionId] !== undefined &&
          (currentQuestion.type === 'single_choice' ||
            currentQuestion.type === 'multiple_choice') ? (
            <p className="option-shuffle-note">
              本题选项已乱序显示：选项字母按当前顺序排列，判分仍对应原选项内容；原解析中的字母可能按题库原顺序。
            </p>
          ) : null}

          {isSelfAssessedQuestion(currentQuestion) ? (
            <div className="short-answer-field">
              <label className="short-answer-label" htmlFor={shortAnswerId}>
                你的答案（交卷前可修改）
              </label>
              <textarea
                id={shortAnswerId}
                className="short-answer-input"
                rows={8}
                value={typeof selectedResponse === 'string' ? selectedResponse : ''}
                onChange={(event) => saveResponse(displayedQuestionId, event.target.value)}
                placeholder="在此时写下你的答案；交卷后才会显示参考答案。"
              />
            </div>
          ) : (
            <fieldset className="answer-options">
              <legend className="sr-only">
                {isMultiple ? '选择所有符合题意的选项' : '选择一个选项'}
              </legend>
              {displayOptions(currentQuestion, exam.optionOrders?.[displayedQuestionId]).map((option) => (
                <label
                  className="answer-option"
                  key={option.id}
                  onPointerDown={() => {
                    pointerOptionRef.current = option.id
                  }}
                >
                  <input
                    type={isMultiple ? 'checkbox' : 'radio'}
                    name={`exam-answer-${displayedQuestionId}`}
                    value={option.id}
                    checked={isOptionChecked(currentQuestion, selectedResponse, option.id)}
                    onChange={(event) => {
                      chooseExamOption(option.id)
                      if (pointerOptionRef.current === option.id) {
                        pointerOptionRef.current = null
                        // Let mouse/touch users immediately use a Space next
                        // shortcut without losing their selected answer.
                        event.currentTarget.blur()
                      }
                    }}
                  />
                  <span className="answer-option__key" aria-hidden="true">
                    {option.mark}
                  </span>
                  <span className="answer-option__text">{option.text}</span>
                </label>
              ))}
            </fieldset>
          )}
        </section>

        <nav className="question-nav" aria-label="考试题目导航">
          <button
            type="button"
            className="secondary-button"
            onClick={() => goToExamIndex(displayedIndex - 1)}
            disabled={
              displayedIndex === 0 || submitting || confirmingSubmit
            }
          >
            ← 上一题
          </button>
          <p className="question-nav__hint">
            考试模式：可以跳过或回头修改；交卷前不显示正确答案。
            {nextShortcutLabel !== null ? (
              <>
                {' '}
                · 下一题快捷键：<kbd className="shortcut-key">{nextShortcutLabel}</kbd>
              </>
            ) : null}
          </p>
          <button
            type="button"
            className="primary-button"
            onClick={() => goToExamIndex(displayedIndex + 1)}
            disabled={
              displayedIndex === total - 1 || submitting || confirmingSubmit
            }
            aria-keyshortcuts={
              nextShortcut === null
                ? undefined
                : ariaKeyShortcut(nextShortcut)
            }
          >
            {displayedIndex === total - 1 ? '已到最后一题' : '下一题 →'}
          </button>
        </nav>
      </main>
    )
  }

  const summary = summarizePaperExam(exam, bank)
  const isObjective = isObjectiveQuestion(currentQuestion)
  const answerComplete =
    currentAnswer !== undefined &&
    isExamResponseComplete(currentQuestion, currentAnswer.response)
  const objectiveCorrect =
    isObjective && answerComplete
      ? gradeObjective(currentQuestion, currentAnswer.response)
      : false
  const correctIds = isObjective ? correctOptionIds(currentQuestion) : []
  const selectedIds =
    isObjective && currentAnswer !== undefined
      ? selectedOptionIds(currentQuestion, currentAnswer.response)
      : []
  const points = pointsByQuestion.get(displayedQuestionId) ?? 0
  const shortAssessment = currentAnswer?.selfAssessment
  const savingThisAssessment = savingAssessmentId === displayedQuestionId

  return (
    <main className="shell practice-main exam-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button
          type="button"
          className="text-button"
          onClick={onExit}
          disabled={submitting || savingAssessmentId !== null}
        >
          ← 返回组卷中心
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">EXAM RESULT / 交卷结果</p>
        <h1>{exam.title}</h1>
        <p className="screen-lede">
          {bank.subject.name} · 已交卷 · 共 {total} 题
        </p>
      </header>

      {error ? (
        <p className="alert-banner exam-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="panel exam-score-panel" aria-labelledby="exam-score-title">
        <div className="summary-heading">
          <div>
            <h2 id="exam-score-title">考试成绩</h2>
            <p className="summary-total">
              客观题自动判分；简答题、填空题自评“会”得满分，“模糊 / 不会”得 0 分。
            </p>
          </div>
          <span className="summary-stamp">
            {summary.final ? '成绩完整' : '待自评'}
          </span>
        </div>

        <p className="exam-score" role="status">
          <span>{summary.final ? '最终得分' : '当前得分'}</span>{' '}
          <strong>{summary.score}</strong> / {summary.totalPoints} 分
        </p>
        <p className="exam-score-note">
          {summary.pendingSelfAssessment > 0
            ? `还有 ${summary.pendingSelfAssessment} 道题待自评；全部自评后显示最终得分。`
            : '成绩已完整。'}
          {summary.unanswered > 0
            ? ` 未作答 ${summary.unanswered} 题，按 0 分计。`
            : ''}
        </p>

        <dl className="summary-grid" aria-label="试卷成绩统计">
          <div>
            <dt>客观题答对</dt>
            <dd>{summary.objectiveCorrect}</dd>
          </div>
          <div>
            <dt>客观题答错</dt>
            <dd>{summary.objectiveIncorrect}</dd>
          </div>
          <div>
            <dt>未作答</dt>
            <dd>{summary.unanswered}</dd>
          </div>
          <div>
            <dt>参考自评 · 会</dt>
            <dd>{summary.selfKnown}</dd>
          </div>
          <div>
            <dt>参考自评 · 模糊</dt>
            <dd>{summary.selfFuzzy}</dd>
          </div>
          <div>
            <dt>参考自评 · 不会</dt>
            <dd>{summary.selfUnknown}</dd>
          </div>
          <div className={summary.pendingSelfAssessment > 0 ? 'summary-grid__review' : ''}>
            <dt>待自评题数</dt>
            <dd>{summary.pendingSelfAssessment}</dd>
          </div>
        </dl>
      </section>

      <section
        className="panel question-panel exam-review-panel"
        aria-labelledby={stemId}
      >
        <div className="question-meta">
          <span className="question-type-badge">
            {QUESTION_TYPE_LABELS[currentQuestion.type]}
          </span>
          <span>{currentSection?.name ?? '试卷题目'}</span>
          <span>本题 {points} 分</span>
          <span>
            复盘第 {displayedIndex + 1} / {total} 题
          </span>
        </div>

        <h2
          id={stemId}
          ref={headingRef}
          tabIndex={-1}
          className="question-stem"
        >
          {currentQuestion.stem}
        </h2>

        {exam.optionOrders?.[displayedQuestionId] !== undefined &&
        (currentQuestion.type === 'single_choice' ||
          currentQuestion.type === 'multiple_choice') ? (
          <p className="option-shuffle-note">
            本题选项已乱序显示：选项字母按当前顺序排列，判分仍对应原选项内容；原解析中的字母可能按题库原顺序。
          </p>
        ) : null}

        {isObjective ? (
          <>
            <fieldset className="answer-options">
              <legend className="sr-only">
                {currentQuestion.type === 'multiple_choice'
                  ? '选择所有符合题意的选项'
                  : '选择一个选项'}
              </legend>
              {displayOptions(currentQuestion, exam.optionOrders?.[displayedQuestionId]).map((option) => {
                const isCorrect = correctIds.includes(option.id)
                const isSelected =
                  answerComplete && selectedIds.includes(option.id)
                const isWrong = isSelected && !isCorrect
                return (
                  <label
                    key={option.id}
                    className={[
                      'answer-option',
                      isCorrect ? 'is-correct' : '',
                      isWrong ? 'is-wrong' : '',
                      isSelected ? 'is-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <input
                      type={currentQuestion.type === 'multiple_choice' ? 'checkbox' : 'radio'}
                      name={`exam-review-${displayedQuestionId}`}
                      value={option.id}
                      checked={isOptionChecked(
                        currentQuestion,
                        currentAnswer?.response,
                        option.id,
                      )}
                      disabled
                      readOnly
                    />
                    <span className="answer-option__key" aria-hidden="true">
                      {option.mark}
                    </span>
                    <span className="answer-option__text">{option.text}</span>
                    {answerComplete && (isCorrect || isSelected) ? (
                      <span className="answer-option__tags">
                        {isCorrect ? (
                          <span className="answer-option__tag">正确答案</span>
                        ) : null}
                        {isSelected ? (
                          <span className="answer-option__tag answer-option__tag--picked">
                            你的选择
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </label>
                )
              })}
            </fieldset>

            <div
              className={`feedback ${
                answerComplete && objectiveCorrect
                  ? 'feedback--correct'
                  : 'feedback--wrong'
              }`}
            >
              <p className="feedback__summary" role="status">
                <span className="feedback__mark" aria-hidden="true">
                  {answerComplete && objectiveCorrect ? '✓' : '×'}
                </span>
                <span>
                  {!answerComplete
                    ? `未作答。正确答案：${shortCorrectAnswer(currentQuestion, exam.optionOrders?.[displayedQuestionId])}`
                    : objectiveCorrect
                      ? '回答正确'
                      : `回答错误。正确答案：${shortCorrectAnswer(currentQuestion, exam.optionOrders?.[displayedQuestionId])}`}
                </span>
              </p>

              {!answerComplete || !objectiveCorrect ? (
                <div className="correct-answer">
                  <h3>正确答案</h3>
                  <p className="content-text">
                    {detailedCorrectAnswer(currentQuestion, exam.optionOrders?.[displayedQuestionId])}
                  </p>
                </div>
              ) : null}

              {!answerComplete || !objectiveCorrect ? (
                <div className="explanation-block">
                  <h3>解析</h3>
                  {currentQuestion.explanation ? (
                    <p className="content-text">{currentQuestion.explanation}</p>
                  ) : (
                    <p className="explanation-empty">本题暂无解析。</p>
                  )}
                </div>
              ) : currentQuestion.explanation ? (
                <details className="explanation-details">
                  <summary>查看解析</summary>
                  <p className="content-text">{currentQuestion.explanation}</p>
                </details>
              ) : (
                <p className="explanation-empty">本题暂无解析。</p>
              )}
            </div>
          </>
        ) : (
          <section className="short-feedback exam-short-review" aria-label="参考答案与自评">
            <div className="short-answer-field">
              <label className="short-answer-label" htmlFor={shortAnswerId}>
                你的作答（已提交）
              </label>
              <textarea
                id={shortAnswerId}
                className="short-answer-input"
                rows={5}
                value={
                  typeof currentAnswer?.response === 'string'
                    ? currentAnswer.response
                    : ''
                }
                disabled
              />
            </div>

            {!answerComplete ? (
              <p className="review-short-status">本题未作答，按 0 分计，不参与自评。</p>
            ) : shortAssessment !== undefined ? (
              <p className="review-short-status review-short-status--done" role="status">
                已自评：{selfAssessmentLabel(shortAssessment)}。本题得{' '}
                {shortAssessment === 'known' ? points : 0} 分。
              </p>
            ) : (
              <p className="review-short-status">
                已提交，请对照参考答案完成自评。本题满分 {points} 分。
              </p>
            )}

            <div className="reference-panel">
              <p className="kicker">REFERENCE / 参考答案</p>
              <h3>对照参考答案</h3>
              <div className="reference-block">
                <p className="content-text">{currentQuestion.answer}</p>
              </div>
            </div>

            <div className="rubric-block">
              <h3>评分要点 / 解析</h3>
              {currentQuestion.explanation ? (
                <p className="content-text">{currentQuestion.explanation}</p>
              ) : (
                <p className="explanation-empty">本题暂无解析。</p>
              )}
            </div>

            {answerComplete ? (
              <div className="self-assessment">
                <h3>对照参考答案，这项内容你掌握了吗？</h3>
                <div
                  className="self-assessment__buttons"
                  role="group"
                  aria-label={`${QUESTION_TYPE_LABELS[currentQuestion.type]}自评`}
                >
                  {SELF_ASSESSMENTS.map((item) => {
                    const shortcut = shortcuts[selfAssessmentShortcutAction(item.value)]
                    return (
                      <button
                        key={item.value}
                        type="button"
                        className="self-assessment__button"
                        aria-pressed={shortAssessment === item.value}
                        aria-keyshortcuts={
                          shortcut === null ? undefined : ariaKeyShortcut(shortcut)
                        }
                        disabled={savingThisAssessment}
                        onClick={() =>
                          void handleSelfAssessment(displayedQuestionId, item.value)
                        }
                      >
                        {item.label}
                      </button>
                    )
                  })}
                </div>
                {savingThisAssessment ? (
                  <p className="self-assessment__status">正在保存自评…</p>
                ) : shortAssessment === undefined ? (
                  <p className="self-assessment__status">
                    选择后会保存结果并更新当前得分；选“模糊 / 不会”会记入错题本。
                  </p>
                ) : (
                  <p className="self-assessment__status">
                    可随时点选其他结果改评，当前得分与错题记录会同步更新。
                  </p>
                )}
              </div>
            ) : null}
          </section>
        )}
      </section>

      <nav className="question-nav" aria-label="复盘导航">
        <button
          type="button"
          className="secondary-button"
          onClick={() => goToReviewIndex(displayedIndex - 1)}
          disabled={displayedIndex === 0 || savingAssessmentId !== null}
        >
          ← 上一题
        </button>
        <p className="question-nav__hint">
          逐题复盘 · 参考答案自评会同步更新成绩与错题本记录。
          {nextShortcutLabel !== null ? (
            <>
              {' '}
              · 下一题快捷键：<kbd className="shortcut-key">{nextShortcutLabel}</kbd>
            </>
          ) : null}
        </p>
        <button
          type="button"
          className="primary-button"
          onClick={() => goToReviewIndex(displayedIndex + 1)}
          disabled={
            displayedIndex === total - 1 || savingAssessmentId !== null
          }
          aria-keyshortcuts={
            nextShortcut === null
              ? undefined
              : ariaKeyShortcut(nextShortcut)
          }
        >
          {displayedIndex === total - 1 ? '已看完全部题目' : '下一题 →'}
        </button>
      </nav>
    </main>
  )
}
