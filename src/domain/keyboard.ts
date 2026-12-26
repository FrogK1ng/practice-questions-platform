export interface KeyShortcut {
  /** Normalized KeyboardEvent.key: lowercase characters, Space, ArrowRight, ... */
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export const SHORTCUT_ACTIONS = [
  'nextQuestion',
  'submitAnswer',
  'optionA',
  'optionB',
  'optionC',
  'optionD',
  'trueAnswer',
  'falseAnswer',
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]
export type ChoiceOptionAction = 'optionA' | 'optionB' | 'optionC' | 'optionD'
export type ShortcutBindings = Record<ShortcutAction, KeyShortcut | null>

export function emptyShortcutBindings(): ShortcutBindings {
  return Object.fromEntries(
    SHORTCUT_ACTIONS.map((action) => [action, null]),
  ) as ShortcutBindings
}

/**
 * A key may be reused only when the two actions can never be enabled at the
 * same moment:
 * - 下一题 / 提交答案: in practice提交只在未作答时可用，下一题只在交卷作答完成后可用；
 *   考试没有单题提交，因此也互斥。
 * - 选择题选项 / 判断题选项: 两种题型不会同时出现在同一道题里。
 */
export function shortcutActionsCanShare(
  left: ShortcutAction,
  right: ShortcutAction,
): boolean {
  if (left === right) return false
  if (
    (left === 'nextQuestion' && right === 'submitAnswer') ||
    (left === 'submitAnswer' && right === 'nextQuestion')
  ) {
    return true
  }
  const leftIsChoice =
    left === 'optionA' || left === 'optionB' || left === 'optionC' || left === 'optionD'
  const rightIsChoice =
    right === 'optionA' || right === 'optionB' || right === 'optionC' || right === 'optionD'
  const leftIsTrueFalse = left === 'trueAnswer' || left === 'falseAnswer'
  const rightIsTrueFalse = right === 'trueAnswer' || right === 'falseAnswer'
  return (
    (leftIsChoice && rightIsTrueFalse) || (leftIsTrueFalse && rightIsChoice)
  )
}

export function shortcutEquals(
  left: KeyShortcut | null | undefined,
  right: KeyShortcut | null | undefined,
): boolean {
  if (left === null || left === undefined || right === null || right === undefined) {
    return left === right
  }
  return (
    left.key === right.key &&
    left.ctrl === right.ctrl &&
    left.alt === right.alt &&
    left.shift === right.shift &&
    left.meta === right.meta
  )
}

const MODIFIER_KEYS = new Set(['Alt', 'AltGraph', 'Control', 'Meta', 'Shift'])
const UNUSABLE_KEYS = new Set([
  'Dead',
  'Escape',
  'Process',
  'Tab',
  'Unidentified',
])

/**
 * Convert an event key to the canonical form stored in local settings.
 * Pure modifier keys, Escape, Tab and placeholder key names are not bindable.
 */
export function normalizeShortcutKey(key: string): string | null {
  if (typeof key !== 'string' || key.length === 0) return null
  if (MODIFIER_KEYS.has(key) || UNUSABLE_KEYS.has(key)) return null
  if (key === ' ') return 'Space'
  return key.length === 1 ? key.toLowerCase() : key
}

export function shortcutFromKeyboardEvent(
  event: Pick<
    KeyboardEvent,
    'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'
  >,
): KeyShortcut | null {
  const key = normalizeShortcutKey(event.key)
  if (key === null) return null
  return {
    key,
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  }
}

export function matchesShortcut(
  event: Pick<
    KeyboardEvent,
    'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'
  >,
  shortcut: KeyShortcut,
): boolean {
  return (
    normalizeShortcutKey(event.key) === shortcut.key &&
    event.ctrlKey === shortcut.ctrl &&
    event.altKey === shortcut.alt &&
    event.shiftKey === shortcut.shift &&
    event.metaKey === shortcut.meta
  )
}

export function isKeyShortcut(value: unknown): value is KeyShortcut {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.key === 'string' &&
    normalizeShortcutKey(candidate.key) === candidate.key &&
    typeof candidate.ctrl === 'boolean' &&
    typeof candidate.alt === 'boolean' &&
    typeof candidate.shift === 'boolean' &&
    typeof candidate.meta === 'boolean'
  )
}

/**
 * Validate a complete shortcut map. Shared non-null bindings are accepted only
 * for action pairs that can never be enabled together; any other duplicate is
 * rejected. The settings dialog enforces the same rule while recording.
 */
export function isShortcutBindings(value: unknown): value is ShortcutBindings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const candidate = value as Record<string, unknown>
  const used: Array<{ action: ShortcutAction; binding: KeyShortcut }> = []
  for (const action of SHORTCUT_ACTIONS) {
    const binding = candidate[action]
    if (binding === null) continue
    if (!isKeyShortcut(binding)) return false
    if (
      used.some(
        (existing) =>
          shortcutEquals(existing.binding, binding) &&
          !shortcutActionsCanShare(existing.action, action),
      )
    ) {
      return false
    }
    used.push({ action, binding })
  }
  return true
}

function displayKey(key: string): string {
  const labels: Record<string, string> = {
    Space: '空格',
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
    Backspace: '退格',
    Enter: 'Enter',
  }
  if (labels[key] !== undefined) return labels[key]
  if (key.length === 1 && /[a-z]/.test(key)) return key.toUpperCase()
  return key
}

export function formatShortcut(shortcut: KeyShortcut): string {
  const parts: string[] = []
  if (shortcut.ctrl) parts.push('Ctrl')
  if (shortcut.alt) parts.push('Alt')
  if (shortcut.shift) parts.push('Shift')
  if (shortcut.meta) parts.push('Win')
  parts.push(displayKey(shortcut.key))
  return parts.join(' + ')
}

/** Value for the native aria-keyshortcuts attribute. */
export function ariaKeyShortcut(shortcut: KeyShortcut): string {
  const parts: string[] = []
  if (shortcut.ctrl) parts.push('Control')
  if (shortcut.alt) parts.push('Alt')
  if (shortcut.shift) parts.push('Shift')
  if (shortcut.meta) parts.push('Meta')
  const key =
    shortcut.key === 'Space'
      ? 'Space'
      : shortcut.key.length === 1
        ? shortcut.key.toUpperCase()
        : shortcut.key
  parts.push(key)
  return parts.join('+')
}
