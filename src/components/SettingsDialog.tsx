import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import {
  formatShortcut,
  shortcutActionsCanShare,
  shortcutEquals,
  shortcutFromKeyboardEvent,
  type ShortcutAction,
} from '../domain/keyboard'
import type { AppSettings } from '../storage/settingsRepository'

interface SettingsDialogProps {
  settings: AppSettings
  error: string | null
  onChange: (next: AppSettings) => void
  onClose: () => void
}

interface ShortcutItem {
  action: ShortcutAction
  label: string
}

interface ShortcutGroup {
  id: string
  title: string
  description?: string
  items: ShortcutItem[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'navigation',
    title: '导航',
    items: [{ action: 'nextQuestion', label: '下一题' }],
  },
  {
    id: 'submit',
    title: '提交作答',
    description:
      '练习中提交当前答案；对简答题、填空题即“提交并查看参考答案”。焦点在文字输入框时，提交快捷键需要包含 Ctrl / Alt / Win 才会直接触发。',
    items: [{ action: 'submitAnswer', label: '提交答案' }],
  },
  {
    id: 'selfAssessment',
    title: '参考答案自评',
    description:
      '简答题或填空题提交后选择“会 / 模糊 / 不会”；自评后仍可再次按键改评。只对当前题目的可用自评生效。',
    items: [
      { action: 'selfKnown', label: '自评“会”' },
      { action: 'selfFuzzy', label: '自评“模糊”' },
      { action: 'selfUnknown', label: '自评“不会”' },
    ],
  },
  {
    id: 'choices',
    title: '选择题选项',
    description:
      '单选题按一下即选中；多选题按一下选中，再按一下取消。只对单选题、多选题生效；打乱选项后 A–D 对应本次显示的字母。选项之间不能共用按键，但可与判断题共用。',
    items: [
      { action: 'optionA', label: '选项 A' },
      { action: 'optionB', label: '选项 B' },
      { action: 'optionC', label: '选项 C' },
      { action: 'optionD', label: '选项 D' },
    ],
  },
  {
    id: 'trueFalse',
    title: '判断题',
    description: '只在判断题作答时生效；正确 / 错误不能共用按键，但可与任意选择题选项共用。',
    items: [
      { action: 'trueAnswer', label: '选择“正确”' },
      { action: 'falseAnswer', label: '选择“错误”' },
    ],
  },
]

const ACTION_LABELS = Object.fromEntries(
  SHORTCUT_GROUPS.flatMap((group) =>
    group.items.map((item) => [item.action, item.label]),
  ),
) as Record<ShortcutAction, string>

const ALL_ACTIONS = SHORTCUT_GROUPS.flatMap((group) =>
  group.items.map((item) => item.action),
)

export function SettingsDialog({
  settings,
  error,
  onChange,
  onClose,
}: SettingsDialogProps) {
  const [recordingAction, setRecordingAction] = useState<ShortcutAction | null>(null)
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLElement>(null)
  const titleId = useId()
  const shortcutHelpId = useId()
  const previousFocusRef = useRef<Element | null>(null)

  useEffect(() => {
    previousFocusRef.current = document.activeElement
    dialogRef.current?.focus({ preventScroll: true })
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    // Make every sibling of the modal backdrop inert while the dialog is open.
    const backdrop = backdropRef.current
    const parent = backdrop?.parentElement
    const inerted: Element[] = []
    if (parent !== undefined && parent !== null) {
      for (const sibling of Array.from(parent.children)) {
        if (sibling !== backdrop && !sibling.hasAttribute('inert')) {
          sibling.setAttribute('inert', '')
          inerted.push(sibling)
        }
      }
    }

    return () => {
      document.body.style.overflow = previousOverflow
      for (const element of inerted) element.removeAttribute('inert')
      const previousFocus = previousFocusRef.current
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  useEffect(() => {
    if (recordingAction === null) return
    const action = recordingAction

    function handleRecordKeyDown(event: KeyboardEvent) {
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat) return
      if (event.key === 'Escape') {
        setRecordingAction(null)
        return
      }
      const shortcut = shortcutFromKeyboardEvent(event)
      if (shortcut === null) return

      const sharingOwners = ALL_ACTIONS.filter(
        (candidate) =>
          candidate !== action &&
          shortcutEquals(settings.shortcuts[candidate], shortcut),
      )
      const conflictingOwners = sharingOwners.filter(
        (candidate) => !shortcutActionsCanShare(candidate, action),
      )
      const compatibleOwners = sharingOwners.filter((candidate) =>
        shortcutActionsCanShare(candidate, action),
      )
      const nextShortcuts = {
        ...settings.shortcuts,
        [action]: shortcut,
      }
      for (const owner of conflictingOwners) nextShortcuts[owner] = null
      onChange({ ...settings, shortcuts: nextShortcuts })
      setRecordingAction(null)
      if (conflictingOwners.length > 0) {
        const conflictingLabels = conflictingOwners
          .map((owner) => `「${ACTION_LABELS[owner]}」`)
          .join('、')
        setShortcutNotice(
          `该按键会与${conflictingLabels}同时可用，已改绑到「${ACTION_LABELS[action]}」并从原操作清除。`,
        )
      } else if (compatibleOwners.length > 0) {
        const compatibleLabels = compatibleOwners
          .map((owner) => `「${ACTION_LABELS[owner]}」`)
          .join('、')
        setShortcutNotice(
          `已为「${ACTION_LABELS[action]}」录入快捷键，并与${compatibleLabels}共用；它们不会同时启用。`,
        )
      } else {
        setShortcutNotice(`已为「${ACTION_LABELS[action]}」录入快捷键。`)
      }
    }

    window.addEventListener('keydown', handleRecordKeyDown, true)
    return () => window.removeEventListener('keydown', handleRecordKeyDown, true)
  }, [onChange, recordingAction, settings])

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (recordingAction !== null) setRecordingAction(null)
      else onClose()
      return
    }
    if (event.key !== 'Tab' || dialogRef.current === null) return
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    )
    if (focusable.length === 0) return
    const first = focusable[0]!
    const last = focusable[focusable.length - 1]!
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function startRecording(action: ShortcutAction) {
    setShortcutNotice(null)
    setRecordingAction(action)
  }

  function clearBinding(item: ShortcutItem) {
    onChange({
      ...settings,
      shortcuts: { ...settings.shortcuts, [item.action]: null },
    })
    setShortcutNotice(`已清除「${item.label}」的快捷键。`)
  }

  return (
    <div
      ref={backdropRef}
      className="settings-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="settings-dialog shortcut-settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="settings-dialog__header">
          <div>
            <p className="kicker">SETTINGS / 设置</p>
            <h2 id={titleId}>设置</h2>
            <p className="settings-dialog__lede">
              自定义练习与考试中的键盘操作、冬季外观；只影响当前浏览器，不会改动题库或学习记录。
            </p>
          </div>
          <button type="button" className="small-button" onClick={onClose}>
            关闭设置
          </button>
        </header>

        {error ? (
          <p className="alert-banner settings-error" role="alert">
            {error}
          </p>
        ) : null}

        <section className="settings-section" aria-labelledby={`${titleId}-keys`}>
          <p className="kicker">KEYBOARD / 快捷键</p>
          <h3 id={`${titleId}-keys`}>快捷键控制</h3>
          <p id={shortcutHelpId} className="field-hint settings-help settings-help--top">
            所有快捷键默认都未绑定。不会同时启用的操作可以共用同一个按键：下一题与提交答案；提交答案与参考答案自评；参考答案自评与选择题选项、判断题（文字题与客观题不会同题出现）。自评“会 / 模糊 / 不会”之间，以及自评与下一题可能同时可用，不能共用。录入冲突按键时会从原操作清除并提示。Tab 和 Esc 不能绑定；在文字输入框中输入时不会抢占文字，文字题的提交快捷键需带 Ctrl / Alt / Win。
          </p>
          {recordingAction !== null ? (
            <p className="settings-recording-status" role="status" aria-live="polite">
              正在为「{ACTION_LABELS[recordingAction]}」录入：请按下想设置的按键…（Esc 取消）
            </p>
          ) : shortcutNotice !== null ? (
            <p className="settings-shortcut-notice" role="status" aria-live="polite">
              {shortcutNotice}
            </p>
          ) : null}

          <div className="shortcut-groups">
            {SHORTCUT_GROUPS.map((group) => (
              <div className="shortcut-group" key={group.id}>
                <div className="shortcut-group__head">
                  <h4>{group.title}</h4>
                  {group.description !== undefined ? (
                    <p>{group.description}</p>
                  ) : null}
                </div>
                <div className="shortcut-group__rows">
                  {group.items.map((item) => {
                    const binding = settings.shortcuts[item.action]
                    const isRecording = recordingAction === item.action
                    return (
                      <div
                        className={`shortcut-binding-row${isRecording ? ' is-recording' : ''}`}
                        key={item.action}
                      >
                        <span className="shortcut-binding-row__label">{item.label}</span>
                        <span className="shortcut-binding-row__value">
                          {isRecording ? (
                            <span className="shortcut-binding-row__waiting">
                              请按键…
                            </span>
                          ) : binding === null ? (
                            <span className="shortcut-binding-row__unbound">未绑定</span>
                          ) : (
                            <kbd className="shortcut-key">{formatShortcut(binding)}</kbd>
                          )}
                        </span>
                        <span className="shortcut-binding-row__actions">
                          {isRecording ? (
                            <button
                              type="button"
                              className="mini-button"
                              aria-label={`取消录入「${item.label}」快捷键`}
                              onClick={() => setRecordingAction(null)}
                            >
                              取消录入
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="mini-button"
                              aria-describedby={shortcutHelpId}
                              aria-label={`${binding === null ? '录入' : '更改'}「${item.label}」快捷键`}
                              onClick={() => startRecording(item.action)}
                            >
                              {binding === null ? '录入' : '更改'}
                            </button>
                          )}
                          {binding !== null && !isRecording ? (
                            <button
                              type="button"
                              className="mini-button"
                              aria-label={`清除「${item.label}」快捷键`}
                              onClick={() => clearBinding(item)}
                            >
                              清除
                            </button>
                          ) : null}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <p className="field-hint settings-help">
            快捷键只对当前题目的可用操作生效：答案不可用时不会触发。焦点在按钮或选项上时，空格 / 回车和单选组方向键保留控件原本的行为；其他绑定键仍可使用。考试模式没有单题“提交答案”按钮，因此提交快捷键只在练习中生效；自评快捷键在练习提交后和考试交卷后的复盘页生效，可随时改评。
          </p>
        </section>

        <section className="settings-section" aria-labelledby={`${titleId}-appearance`}>
          <p className="kicker">APPEARANCE / 外观</p>
          <h3 id={`${titleId}-appearance`}>冬季氛围</h3>
          <label className="settings-toggle">
            <input
              type="checkbox"
              checked={settings.snowEnabled}
              onChange={(event) =>
                onChange({ ...settings, snowEnabled: event.target.checked })
              }
            />
            <span>
              <strong>显示淡淡的雪花</strong>
              <small>
                默认开启。关闭后立即隐藏并保存；如果系统开启了“减少动态效果”，雪花动画会自动停用。
              </small>
            </span>
          </label>
        </section>

        <p className="settings-dialog__foot">
          设置只保存在当前浏览器；清除站点数据会让设置恢复默认。快捷键设置不会影响题库、已做标记、错题、蓝图与试卷数据。
        </p>
      </section>
    </div>
  )
}
