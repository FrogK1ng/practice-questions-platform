import { describe, expect, it } from 'vitest'
import {
  ariaKeyShortcut,
  emptyShortcutBindings,
  formatShortcut,
  isKeyShortcut,
  isShortcutBindings,
  matchesShortcut,
  normalizeShortcutKey,
  shortcutActionsCanShare,
  shortcutEquals,
  shortcutFromKeyboardEvent,
  type KeyShortcut,
} from './keyboard'

function event(overrides: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', {
    key: 'n',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...overrides,
  })
}

describe('keyboard shortcuts', () => {
  it('normalizes usable keys and rejects modifiers, Tab and Escape', () => {
    expect(normalizeShortcutKey(' ')).toBe('Space')
    expect(normalizeShortcutKey('N')).toBe('n')
    expect(normalizeShortcutKey('ArrowRight')).toBe('ArrowRight')
    expect(normalizeShortcutKey('Control')).toBeNull()
    expect(normalizeShortcutKey('Shift')).toBeNull()
    expect(normalizeShortcutKey('Tab')).toBeNull()
    expect(normalizeShortcutKey('Escape')).toBeNull()
  })

  it('captures exact modifier state and only matches the same combination', () => {
    expect(shortcutFromKeyboardEvent(event({ key: 'Control', ctrlKey: true }))).toBeNull()
    const shortcut = shortcutFromKeyboardEvent(event({ key: 'N', ctrlKey: true }))
    expect(shortcut).toEqual({
      key: 'n',
      ctrl: true,
      alt: false,
      shift: false,
      meta: false,
    })
    expect(matchesShortcut(event({ key: 'N', ctrlKey: true }), shortcut!)).toBe(true)
    expect(matchesShortcut(event({ key: 'n' }), shortcut!)).toBe(false)
    expect(matchesShortcut(event({ key: 'n', ctrlKey: true, shiftKey: true }), shortcut!)).toBe(false)
  })

  it('formats readable labels and aria-keyshortcuts values', () => {
    const space: KeyShortcut = {
      key: 'Space',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    }
    expect(formatShortcut(space)).toBe('空格')
    expect(ariaKeyShortcut(space)).toBe('Space')
    expect(
      formatShortcut({
        key: 'ArrowRight',
        ctrl: true,
        alt: false,
        shift: true,
        meta: false,
      }),
    ).toBe('Ctrl + Shift + →')
    expect(
      formatShortcut({
        key: 'k',
        ctrl: false,
        alt: false,
        shift: false,
        meta: true,
      }),
    ).toBe('Win + K')
  })

  it('validates serialized shortcut objects', () => {
    expect(
      isKeyShortcut({
        key: 'k',
        ctrl: true,
        alt: false,
        shift: false,
        meta: false,
      }),
    ).toBe(true)
    expect(isKeyShortcut({ key: ' ', ctrl: false, alt: false, shift: false, meta: false })).toBe(
      false,
    )
    expect(isKeyShortcut({ key: 'k', ctrl: true })).toBe(false)
    expect(isKeyShortcut(null)).toBe(false)
  })

  it('builds empty action bindings and rejects same-context duplicate bindings', () => {
    const empty = emptyShortcutBindings()
    expect(Object.keys(empty)).toHaveLength(11)
    expect(Object.values(empty).every((value) => value === null)).toBe(true)
    expect(isShortcutBindings(empty)).toBe(true)

    const space: KeyShortcut = {
      key: 'Space',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    }
    expect(shortcutEquals(space, { ...space })).toBe(true)
    expect(shortcutEquals(space, { ...space, key: 'n' })).toBe(false)
    expect(shortcutEquals(null, undefined)).toBe(false)
    expect(isShortcutBindings({ ...empty, nextQuestion: space })).toBe(true)
    expect(
      isShortcutBindings({
        ...empty,
        nextQuestion: space,
        optionA: { ...space },
      }),
    ).toBe(false)
    expect(isShortcutBindings({ ...empty, optionB: { ...space, key: 'Control' } })).toBe(
      false,
    )
  })

  it('accepts shared keys only for action pairs that cannot be enabled together', () => {
    const space: KeyShortcut = {
      key: 'Space',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    }
    const one: KeyShortcut = {
      key: '1',
      ctrl: false,
      alt: false,
      shift: false,
      meta: false,
    }
    // Context-exclusive pairs.
    expect(shortcutActionsCanShare('nextQuestion', 'submitAnswer')).toBe(true)
    expect(shortcutActionsCanShare('submitAnswer', 'nextQuestion')).toBe(true)
    expect(shortcutActionsCanShare('optionA', 'trueAnswer')).toBe(true)
    expect(shortcutActionsCanShare('trueAnswer', 'optionD')).toBe(true)
    expect(shortcutActionsCanShare('falseAnswer', 'optionC')).toBe(true)
    expect(shortcutActionsCanShare('selfKnown', 'submitAnswer')).toBe(true)
    expect(shortcutActionsCanShare('submitAnswer', 'selfKnown')).toBe(true)
    expect(shortcutActionsCanShare('selfFuzzy', 'optionA')).toBe(true)
    expect(shortcutActionsCanShare('trueAnswer', 'selfUnknown')).toBe(true)
    // Same-context conflicts.
    expect(shortcutActionsCanShare('optionA', 'optionB')).toBe(false)
    expect(shortcutActionsCanShare('trueAnswer', 'falseAnswer')).toBe(false)
    expect(shortcutActionsCanShare('nextQuestion', 'optionA')).toBe(false)
    expect(shortcutActionsCanShare('submitAnswer', 'optionA')).toBe(false)
    expect(shortcutActionsCanShare('nextQuestion', 'trueAnswer')).toBe(false)
    expect(shortcutActionsCanShare('optionA', 'optionA')).toBe(false)
    expect(shortcutActionsCanShare('selfKnown', 'selfKnown')).toBe(false)
    expect(shortcutActionsCanShare('selfKnown', 'selfFuzzy')).toBe(false)
    expect(shortcutActionsCanShare('selfKnown', 'nextQuestion')).toBe(false)
    expect(shortcutActionsCanShare('selfUnknown', 'optionA')).toBe(true)

    const empty = emptyShortcutBindings()
    expect(
      isShortcutBindings({
        ...empty,
        nextQuestion: space,
        submitAnswer: space,
        optionA: one,
        trueAnswer: one,
      }),
    ).toBe(true)
    expect(isShortcutBindings({ ...empty, optionA: one, optionB: one })).toBe(false)
    expect(
      isShortcutBindings({
        ...empty,
        optionA: one,
        trueAnswer: one,
        falseAnswer: one,
      }),
    ).toBe(false)
    expect(
      isShortcutBindings({
        ...empty,
        submitAnswer: space,
        selfKnown: space,
        optionA: one,
        trueAnswer: one,
        selfUnknown: one,
      }),
    ).toBe(true)
    expect(isShortcutBindings({ ...empty, selfKnown: one, selfFuzzy: one })).toBe(false)
    expect(
      isShortcutBindings({ ...empty, nextQuestion: one, selfKnown: one }),
    ).toBe(false)
  })
})
