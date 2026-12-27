import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  QUESTION_TYPE_LABELS,
  isSelfAssessedQuestion,
  type Bank,
  type Question,
} from '../domain/bank'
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
  PRACTICE_MODE_LABELS,
  SELF_ASSESSMENTS,
  assessShortAnswer,
  isAnswerComplete,
  isObjectiveQuestion,
  isSessionComplete,
  learningOutcomeFromAnswer,
  makeObjectiveAnswer,
  makeShortAnswerSubmission,
  summarizeSession,
  wrongQuestionIds,
  type PracticeMode,
  type PracticeSession,
  type SelfAssessment,
  type StoredAnswer,
  type UserResponse,
} from '../domain/practice'
import {
  savePracticeAnswer,
  savePracticeSession,
} from '../storage/practiceRepository'
import { useQuestionShortcuts } from './useQuestionShortcuts'

interface PracticeRunnerProps {
  bank: Bank
  session: PracticeSession
  onSessionChange: (session: PracticeSession) => void
  onExit: () => void
  onRetry: (questionIds: string[], mode: PracticeMode) => Promise<void>
  onOpenSetup: () => void
  shortcuts: ShortcutBindings
  shortcutsEnabled: boolean
}

interface DisplayOption {
  id: string
  text: string
  mark: string
}

type Draft = UserResponse | null

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim() !== ''
    ? error.message
    : fallback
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

function initialDraft(
  question: Question,
  recorded: StoredAnswer | undefined,
): Draft {
  if (recorded !== undefined) return recorded.response
  if (question.type === 'multiple_choice') return []
  if (question.type === 'true_false') return null
  return ''
}

function isDraftComplete(question: Question, draft: Draft): boolean {
  if (isSelfAssessedQuestion(question)) {
    return typeof draft === 'string' && draft.trim() !== ''
  }
  if (question.type === 'multiple_choice') {
    return Array.isArray(draft) && draft.length > 0
  }
  if (question.type === 'true_false') {
    return typeof draft === 'boolean'
  }
  return (
    typeof draft === 'string' &&
    question.options.some((option) => option.id === draft)
  )
}

function isOptionChecked(question: Question, draft: Draft, optionId: string): boolean {
  if (question.type === 'multiple_choice') {
    return Array.isArray(draft) && draft.includes(optionId)
  }
  if (question.type === 'true_false') {
    return draft === (optionId === 'true')
  }
  return draft === optionId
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

function questionTip(question: Question): string {
  if (question.type === 'multiple_choice') {
    return '可多选。第一版必须与正确答案集合完全一致才得分，答对部分选项不得分。'
  }
  if (question.type === 'short_answer') {
    return '先独立作答；提交后才会显示参考答案，再完成“会 / 模糊 / 不会”自评。'
  }
  if (question.type === 'fill_blank') {
    return '先填写你的答案；提交后才会显示参考答案，再完成“会 / 模糊 / 不会”自评。'
  }
  if (question.type === 'true_false') return '判断下列说法是否正确。'
  return '选择一个最符合题意的选项。'
}

function selfAssessmentLabel(value: SelfAssessment): string {
  return SELF_ASSESSMENTS.find((item) => item.value === value)?.label ?? value
}

export function PracticeRunner(props: PracticeRunnerProps) {
  const { session, bank, onExit } = props

  if (session.completedAt !== undefined) {
    return <PracticeSummary {...props} />
  }

  const currentIndex = Math.min(session.currentIndex, session.questionIds.length - 1)
  const currentQuestionId = session.questionIds[currentIndex]
  const currentQuestion =
    currentQuestionId === undefined
      ? undefined
      : bank.questions.find((question) => question.id === currentQuestionId)

  if (currentIndex < 0 || currentQuestion === undefined || currentQuestionId === undefined) {
    return (
      <main className="shell practice-main">
        <section className="panel result-panel result-panel--error">
          <p className="kicker kicker--danger">PRACTICE / 无法继续</p>
          <h1>无法继续这一轮练习</h1>
          <p className="result-lede">
            题库已更新，或当前练习记录引用了不存在的题目。请返回本地题库后重新选择范围。
          </p>
          <div className="action-row">
            <button type="button" className="primary-button" onClick={onExit}>
              返回本地题库
            </button>
          </div>
        </section>
      </main>
    )
  }

  return (
    <PracticeQuestionView
      key={`${session.sessionId}:${currentQuestionId}`}
      {...props}
      question={currentQuestion}
      questionId={currentQuestionId}
    />
  )
}

interface PracticeQuestionViewProps extends PracticeRunnerProps {
  question: Question
  questionId: string
}

function PracticeQuestionView({
  bank,
  session,
  question,
  questionId,
  onSessionChange,
  onExit,
  shortcuts,
  shortcutsEnabled,
}: PracticeQuestionViewProps) {
  const currentIndex = session.currentIndex
  const total = session.questionIds.length
  const recorded = session.answers[questionId]
  const [draft, setDraft] = useState<Draft>(() => initialDraft(question, recorded))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const stemId = useId()
  const shortAnswerId = useId()
  const summary = summarizeSession(session)
  const chapterName =
    bank.chapters.find((chapter) => chapter.id === question.chapterId)?.name ??
    question.chapterId
  const optionOrder = session.optionOrders?.[questionId]
  const options = displayOptions(question, optionOrder)
  const isMultiple = question.type === 'multiple_choice'
  const isAnswered = recorded !== undefined
  const answerComplete = isAnswerComplete(recorded)
  const draftComplete = isDraftComplete(question, draft)
  const objectiveRecord = recorded?.kind === 'objective' ? recorded : undefined
  const shortRecord = recorded?.kind === 'short_answer' ? recorded : undefined
  const correctIds = objectiveRecord ? correctOptionIds(question) : []
  const selectedIds = objectiveRecord
    ? selectedOptionIds(question, objectiveRecord.response)
    : []

  // PracticeRunner keys this component by session + question, so this effect
  // runs once per displayed question. Move keyboard/screen-reader focus to the
  // new stem after navigation (and on first entry).
  useEffect(() => {
    const heading = headingRef.current
    if (heading !== null) {
      if (typeof heading.scrollIntoView === 'function') {
        heading.scrollIntoView({ block: 'start' })
      }
      heading.focus({ preventScroll: true })
    }
  }, [])

  function toggleOption(optionId: string) {
    if (isAnswered || saving) return
    if (question.type === 'multiple_choice') {
      setDraft((previous) => {
        const values = Array.isArray(previous) ? previous : []
        return values.includes(optionId)
          ? values.filter((value) => value !== optionId)
          : [...values, optionId]
      })
      return
    }
    if (question.type === 'true_false') {
      setDraft(optionId === 'true')
      return
    }
    setDraft(optionId)
  }

  async function persistSession(next: PracticeSession): Promise<boolean> {
    setSaving(true)
    setError(null)
    try {
      await savePracticeSession(next)
      onSessionChange(next)
      return true
    } catch (cause) {
      setError(
        `保存进度失败：${errorText(cause, '请稍后重试。')} 本次操作尚未保存，请重试。`,
      )
      return false
    } finally {
      setSaving(false)
    }
  }

  async function submitCurrentAnswer() {
    if (isAnswered || saving || !draftComplete) return

    const now = new Date().toISOString()
    if (isSelfAssessedQuestion(question)) {
      if (typeof draft !== 'string') return
      const answerRecord = makeShortAnswerSubmission(draft, now)
      const updated: PracticeSession = {
        ...session,
        answers: { ...session.answers, [questionId]: answerRecord },
        updatedAt: now,
      }
      await persistSession(updated)
      return
    }

    if (!isObjectiveQuestion(question)) return
    const answerRecord = makeObjectiveAnswer(question, draft as UserResponse, now)
    const updated: PracticeSession = {
      ...session,
      answers: { ...session.answers, [questionId]: answerRecord },
      updatedAt: now,
    }

    setSaving(true)
    setError(null)
    try {
      const outcome = learningOutcomeFromAnswer(answerRecord)
      if (outcome === null) throw new Error('无法确定客观题判分结果。')
      await savePracticeAnswer(updated, questionId, outcome)
      onSessionChange(updated)
    } catch (cause) {
      setError(
        `保存作答失败：${errorText(cause, '请稍后重试。')} 本次作答尚未保存，请重试。`,
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await submitCurrentAnswer()
  }

  async function handleSelfAssessment(value: SelfAssessment) {
    if (saving || shortRecord === undefined || shortRecord.selfAssessment === value) {
      return
    }
    const now = new Date().toISOString()
    const assessed = assessShortAnswer(shortRecord, value, now)
    const updated: PracticeSession = {
      ...session,
      answers: { ...session.answers, [questionId]: assessed },
      updatedAt: now,
    }

    setSaving(true)
    setError(null)
    try {
      await savePracticeAnswer(updated, questionId, value)
      onSessionChange(updated)
    } catch (cause) {
      setError(
        `保存自评失败：${errorText(cause, '请稍后重试。')} 自评尚未保存，请重试。`,
      )
    } finally {
      setSaving(false)
    }
  }

  async function handlePrevious() {
    if (saving || currentIndex === 0) return
    const updated: PracticeSession = {
      ...session,
      currentIndex: currentIndex - 1,
      updatedAt: new Date().toISOString(),
    }
    await persistSession(updated)
  }

  async function handleNext() {
    if (saving || !answerComplete) return
    const now = new Date().toISOString()

    if (currentIndex < total - 1) {
      const updated: PracticeSession = {
        ...session,
        currentIndex: currentIndex + 1,
        updatedAt: now,
      }
      await persistSession(updated)
      return
    }

    const updated: PracticeSession = {
      ...session,
      completedAt: now,
      updatedAt: now,
    }
    await persistSession(updated)
  }

  function chooseChoiceByShortcut(action: ChoiceOptionAction) {
    const optionId = optionForShortcutAction(question, action, optionOrder)
    if (optionId !== undefined) toggleOption(optionId)
  }

  function chooseTrueFalseByShortcut(value: boolean) {
    if (question.type !== 'true_false') return
    toggleOption(value ? 'true' : 'false')
  }

  function handleSelfAssessmentShortcut(action: SelfAssessmentShortcutAction) {
    void handleSelfAssessment(selfAssessmentForShortcutAction(action))
  }

  const canChooseBeforeSubmit = shortcutsEnabled && !isAnswered && !saving
  const isChoiceQuestion =
    question.type === 'single_choice' || question.type === 'multiple_choice'
  useQuestionShortcuts(shortcuts, {
    nextQuestion: {
      enabled: shortcutsEnabled && !saving && answerComplete,
      run: () => {
        void handleNext()
      },
    },
    submitAnswer: {
      enabled: canChooseBeforeSubmit && draftComplete,
      run: () => {
        void submitCurrentAnswer()
      },
      allowModifiedInTextEntry: true,
    },
    optionA: {
      enabled: canChooseBeforeSubmit && isChoiceQuestion,
      run: () => chooseChoiceByShortcut('optionA'),
    },
    optionB: {
      enabled: canChooseBeforeSubmit && isChoiceQuestion,
      run: () => chooseChoiceByShortcut('optionB'),
    },
    optionC: {
      enabled: canChooseBeforeSubmit && isChoiceQuestion,
      run: () => chooseChoiceByShortcut('optionC'),
    },
    optionD: {
      enabled: canChooseBeforeSubmit && isChoiceQuestion,
      run: () => chooseChoiceByShortcut('optionD'),
    },
    trueAnswer: {
      enabled: canChooseBeforeSubmit && question.type === 'true_false',
      run: () => chooseTrueFalseByShortcut(true),
    },
    falseAnswer: {
      enabled: canChooseBeforeSubmit && question.type === 'true_false',
      run: () => chooseTrueFalseByShortcut(false),
    },
    selfKnown: {
      enabled: shortcutsEnabled && shortRecord !== undefined && !saving,
      run: () => handleSelfAssessmentShortcut('selfKnown'),
    },
    selfFuzzy: {
      enabled: shortcutsEnabled && shortRecord !== undefined && !saving,
      run: () => handleSelfAssessmentShortcut('selfFuzzy'),
    },
    selfUnknown: {
      enabled: shortcutsEnabled && shortRecord !== undefined && !saving,
      run: () => handleSelfAssessmentShortcut('selfUnknown'),
    },
  })

  const nextShortcut = shortcuts.nextQuestion
  const nextShortcutLabel =
    nextShortcut === null ? null : formatShortcut(nextShortcut)

  const navHint = isAnswered
    ? answerComplete
      ? currentIndex === total - 1
        ? '本轮题目已全部作答，可以查看结果。'
        : '可以继续下一题，也可以回到上一题复习。'
      : '请先完成参考答案自评，再继续。'
    : '作答后即可继续；也可以先返回上一题查看。'

  return (
    <main className="shell practice-main">
      <div className="practice-topbar">
        <button
          type="button"
          className="text-button"
          onClick={onExit}
          disabled={saving}
        >
          ← 退出练习
        </button>
        <div className="practice-progress">
          <div className="practice-progress__text">
            <span>
              第 {currentIndex + 1} / {total} 题
            </span>
            <span>
              已完成 {summary.finalized} / {total}
            </span>
          </div>
          <div
            className="progress-track"
            role="progressbar"
            aria-label="当前题目位置"
            aria-valuemin={1}
            aria-valuemax={total}
            aria-valuenow={currentIndex + 1}
          >
            <span style={{ width: `${((currentIndex + 1) / total) * 100}%` }} />
          </div>
        </div>
      </div>

      <h1 className="sr-only">
        {bank.subject.name} · {PRACTICE_MODE_LABELS[session.mode]}练习
      </h1>

      <section className="panel question-panel" aria-labelledby={stemId}>
        <div className="question-meta">
          <span className="question-type-badge">
            {QUESTION_TYPE_LABELS[question.type]}
          </span>
          <span>{chapterName}</span>
          {question.tags && question.tags.length > 0 ? (
            <span>标签：{question.tags.slice(0, 2).join('、')}</span>
          ) : null}
        </div>

        <h2
          id={stemId}
          ref={headingRef}
          tabIndex={-1}
          className="question-stem"
        >
          {question.stem}
        </h2>
        <p className="question-tip">{questionTip(question)}</p>

        <form className="question-form" onSubmit={handleSubmit}>
          {isSelfAssessedQuestion(question) ? (
            <div className="short-answer-field">
              <label className="short-answer-label" htmlFor={shortAnswerId}>
                {isAnswered ? '你的作答（已提交）' : '你的答案'}
              </label>
              <textarea
                id={shortAnswerId}
                className="short-answer-input"
                rows={8}
                value={typeof draft === 'string' ? draft : ''}
                onChange={(event) => {
                  if (!isAnswered) setDraft(event.target.value)
                }}
                disabled={isAnswered || saving}
                placeholder="先独立写下你的答案，再提交查看参考答案。"
              />
            </div>
          ) : (
            <fieldset className="answer-options">
              <legend className="sr-only">
                {isMultiple ? '选择所有符合题意的选项' : '选择一个选项'}
              </legend>
              {options.map((option) => {
                const isCorrect = objectiveRecord !== undefined && correctIds.includes(option.id)
                const isSelected = objectiveRecord !== undefined && selectedIds.includes(option.id)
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
                      type={isMultiple ? 'checkbox' : 'radio'}
                      name={`answer-${questionId}`}
                      value={option.id}
                      checked={isOptionChecked(question, draft, option.id)}
                      disabled={isAnswered || saving}
                      onChange={() => toggleOption(option.id)}
                    />
                    <span className="answer-option__key" aria-hidden="true">
                      {option.mark}
                    </span>
                    <span className="answer-option__text">{option.text}</span>
                    {objectiveRecord !== undefined && (isCorrect || isSelected) ? (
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
          )}

          {optionOrder !== undefined &&
          (question.type === 'single_choice' || question.type === 'multiple_choice') ? (
            <p className="option-shuffle-note">
              本题选项已乱序显示：选项字母按当前顺序排列，判分仍对应原选项内容；原解析中的字母可能按题库原顺序。
            </p>
          ) : null}

          {!isAnswered ? (
            <div className="question-submit-row">
              <button
                type="submit"
                className="primary-button"
                disabled={!draftComplete || saving}
                aria-keyshortcuts={
                  shortcuts.submitAnswer === null
                    ? undefined
                    : ariaKeyShortcut(shortcuts.submitAnswer)
                }
              >
                {saving
                  ? '正在保存…'
                  : isSelfAssessedQuestion(question)
                    ? '提交并查看参考答案'
                    : '提交答案'}
              </button>
            </div>
          ) : null}

          {objectiveRecord !== undefined ? (
            <div
              className={`feedback ${
                objectiveRecord.outcome === 'correct'
                  ? 'feedback--correct'
                  : 'feedback--wrong'
              }`}
            >
              <p
                className="feedback__summary"
                role="status"
              >
                <span className="feedback__mark" aria-hidden="true">
                  {objectiveRecord.outcome === 'correct' ? '✓' : '×'}
                </span>
                <span>
                  {objectiveRecord.outcome === 'correct'
                    ? '回答正确'
                    : `回答错误。正确答案：${shortCorrectAnswer(question, optionOrder)}`}
                </span>
              </p>

              {objectiveRecord.outcome === 'incorrect' ? (
                <div className="correct-answer">
                  <h3>正确答案</h3>
                  <p className="content-text">
                    {detailedCorrectAnswer(question, optionOrder)}
                  </p>
                </div>
              ) : null}

              {objectiveRecord.outcome === 'incorrect' ? (
                <div className="explanation-block">
                  <h3>解析</h3>
                  {question.explanation ? (
                    <p className="content-text">{question.explanation}</p>
                  ) : (
                    <p className="explanation-empty">本题暂无解析。</p>
                  )}
                </div>
              ) : question.explanation ? (
                <details className="explanation-details">
                  <summary>查看解析</summary>
                  <p className="content-text">{question.explanation}</p>
                </details>
              ) : (
                <p className="explanation-empty">本题暂无解析。</p>
              )}
            </div>
          ) : null}

          {shortRecord !== undefined ? (
            <section className="short-feedback" aria-label="参考答案与自评">
              <div className="reference-panel">
                <p className="kicker">REFERENCE / 参考答案</p>
                <h3>对照参考答案</h3>
                <div className="reference-block">
                  <p className="content-text">{question.answer}</p>
                </div>
              </div>

              <div className="rubric-block">
                <h3>评分要点 / 解析</h3>
                {question.explanation ? (
                  <p className="content-text">{question.explanation}</p>
                ) : (
                  <p className="explanation-empty">本题暂无解析。</p>
                )}
              </div>

              <div className="self-assessment">
                <h3>对照参考答案，这项内容你掌握了吗？</h3>
                <div
                  className="self-assessment__buttons"
                  role="group"
                  aria-label={`${QUESTION_TYPE_LABELS[question.type]}自评`}
                >
                  {SELF_ASSESSMENTS.map((item) => {
                    const shortcut = shortcuts[selfAssessmentShortcutAction(item.value)]
                    return (
                      <button
                        key={item.value}
                        type="button"
                        className="self-assessment__button"
                        aria-pressed={shortRecord.selfAssessment === item.value}
                        aria-keyshortcuts={
                          shortcut === null ? undefined : ariaKeyShortcut(shortcut)
                        }
                        disabled={saving}
                        onClick={() => void handleSelfAssessment(item.value)}
                      >
                        {item.label}
                      </button>
                    )
                  })}
                </div>
                {shortRecord.selfAssessment === null ? (
                  <p className="self-assessment__status">
                    请选择后会记录结果；选“模糊”或“不会”会记入错题记录。
                  </p>
                ) : (
                  <p className="self-assessment__status" role="status">
                    已自评：{selfAssessmentLabel(shortRecord.selfAssessment)}。
                    {shortRecord.selfAssessment === 'fuzzy' ||
                    shortRecord.selfAssessment === 'unknown'
                      ? '已记入错题记录。'
                      : '已记录为掌握。'}
                    {' '}可随时点选其他结果改评。
                  </p>
                )}
              </div>
            </section>
          ) : null}
        </form>

        {error ? (
          <p className="alert-banner question-error" role="alert">
            {error}
          </p>
        ) : null}
      </section>

      <nav className="question-nav" aria-label="题目导航">
        <button
          type="button"
          className="secondary-button"
          onClick={() => void handlePrevious()}
          disabled={currentIndex === 0 || saving}
        >
          ← 上一题
        </button>
        <p className="question-nav__hint">
          {navHint}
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
          onClick={() => void handleNext()}
          disabled={!answerComplete || saving}
          aria-keyshortcuts={
            nextShortcut === null
              ? undefined
              : ariaKeyShortcut(nextShortcut)
          }
        >
          {saving
            ? '正在保存…'
            : currentIndex === total - 1
              ? '查看本轮结果'
              : '下一题 →'}
        </button>
      </nav>
    </main>
  )
}

function PracticeSummary({
  bank,
  session,
  onExit,
  onRetry,
  onOpenSetup,
}: PracticeRunnerProps) {
  const summary = summarizeSession(session)
  const wrongIds = wrongQuestionIds(session)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const complete = isSessionComplete(session)
  const modeDescription =
    session.mode === 'reverse'
      ? '按规范顺序整体倒序完成的一轮练习'
      : session.mode === 'random'
        ? '按本轮开始时打乱的顺序完成的一轮练习'
        : session.mode === 'custom'
          ? '按自定义顺序完成的一轮练习'
          : '按章节与题目顺序完成的一轮练习'

  async function retry(questionIds: string[], mode: PracticeMode) {
    if (questionIds.length === 0 || busy) return
    setBusy(true)
    setError(null)
    try {
      await onRetry(questionIds, mode)
    } catch (cause) {
      setError(
        `开始新一轮失败：${errorText(cause, '请稍后重试。')} 本轮结果仍然保留。`,
      )
      setBusy(false)
    }
  }

  return (
    <main className="shell practice-main">
      <nav className="screen-nav" aria-label="页面导航">
        <button
          type="button"
          className="text-button"
          onClick={onExit}
          disabled={busy}
        >
          ← 返回本地题库
        </button>
      </nav>

      <header className="screen-heading">
        <p className="kicker">ROUND COMPLETE / 本轮结果</p>
        <h1>这一轮练完了。</h1>
        <p className="screen-lede">
          {bank.subject.name} · {modeDescription}
        </p>
      </header>

      <section className="panel summary-panel" aria-labelledby="summary-title">
        <div className="summary-heading">
          <div>
            <h2 id="summary-title">作答统计</h2>
            <p className="summary-total">
              本轮共 {summary.total} 题，已全部完成。
            </p>
          </div>
          <span className="summary-stamp">已完成</span>
        </div>

        <dl className="summary-grid" aria-label="本轮作答统计">
          <div>
            <dt>客观题答对</dt>
            <dd>{summary.objectiveCorrect}</dd>
          </div>
          <div>
            <dt>客观题答错</dt>
            <dd>{summary.objectiveIncorrect}</dd>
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
          <div className="summary-grid__review">
            <dt>需要复习</dt>
            <dd>{summary.needsReview}</dd>
          </div>
        </dl>

        <p className="summary-note" role="status">
          {summary.needsReview > 0
            ? `有 ${summary.needsReview} 道题需要再看：客观题答错或参考题自评“模糊 / 不会”的题已记入错题记录。`
            : '这一轮没有需要复习的题。'}
          {!complete
            ? ' 本轮题面已全部作答，但还有自评未完成；请返回题目完成自评。'
            : ''}
        </p>

        {error ? (
          <p className="alert-banner summary-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="action-row summary-actions">
          {wrongIds.length > 0 ? (
            <button
              type="button"
              className="primary-button"
              onClick={() => void retry(wrongIds, session.mode)}
              disabled={busy || !complete}
            >
              {busy ? '正在准备…' : `只重做错题（${wrongIds.length} 道）`}
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-button"
            onClick={() => void retry(session.questionIds, session.mode)}
            disabled={busy}
          >
            按相同范围再练一轮
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={onOpenSetup}
            disabled={busy}
          >
            重新选择范围
          </button>
        </div>
        <p className="field-hint">
           错题记录按“科目 id + 题目 id”保存在当前设备；再次练习同一范围不会丢失。
        </p>
      </section>
    </main>
  )
}
