import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  emptyShortcutBindings,
  type KeyShortcut,
  type ShortcutBindings,
} from '../domain/keyboard'
import {
  useQuestionShortcuts,
  type ShortcutHandlers,
} from './useQuestionShortcuts'

const SPACE: KeyShortcut = {
  key: 'Space',
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
}
const A_KEY: KeyShortcut = { ...SPACE, key: 'a' }
const B_KEY: KeyShortcut = { ...SPACE, key: 'b' }
const CTRL_ENTER: KeyShortcut = { ...SPACE, key: 'Enter', ctrl: true }

function bindings(patch: Partial<ShortcutBindings> = {}): ShortcutBindings {
  return { ...emptyShortcutBindings(), ...patch }
}

function keydown(
  target: EventTarget,
  overrides: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: ' ',
    bubbles: true,
    cancelable: true,
    ...overrides,
  })
  target.dispatchEvent(event)
  return event
}

describe('useQuestionShortcuts', () => {
  it('does nothing when bindings are null or the matching handler is disabled', () => {
    const onNext = vi.fn()
    const handlers: ShortcutHandlers = {
      nextQuestion: { enabled: true, run: onNext },
    }
    const { rerender } = renderHook(
      ({ bindingsValue, handlersValue }: { bindingsValue: ShortcutBindings; handlersValue: ShortcutHandlers }) =>
        useQuestionShortcuts(bindingsValue, handlersValue),
      { initialProps: { bindingsValue: bindings(), handlersValue: handlers } },
    )
    keydown(document.body)
    expect(onNext).not.toHaveBeenCalled()

    rerender({
      bindingsValue: bindings({ nextQuestion: SPACE }),
      handlersValue: { nextQuestion: { enabled: false, run: onNext } },
    })
    keydown(document.body)
    expect(onNext).not.toHaveBeenCalled()
  })

  it('runs only the action matching key and modifiers, and prevents default', () => {
    const onNext = vi.fn()
    const onA = vi.fn()
    renderHook(() =>
      useQuestionShortcuts(
        bindings({ nextQuestion: SPACE, optionA: A_KEY }),
        {
          nextQuestion: { enabled: true, run: onNext },
          optionA: { enabled: true, run: onA },
        },
      ),
    )
    const aEvent = keydown(document.body, { key: 'a' })
    expect(onA).toHaveBeenCalledTimes(1)
    expect(aEvent.defaultPrevented).toBe(true)

    const spaceEvent = keydown(document.body)
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(spaceEvent.defaultPrevented).toBe(true)

    keydown(document.body, { key: 'a', ctrlKey: true })
    keydown(document.body, { key: 'b' })
    keydown(document.body, { repeat: true })
    expect(onA).toHaveBeenCalledTimes(1)
    expect(onNext).toHaveBeenCalledTimes(1)
  })

  it('preserves native keys on controls and ignores typing unless modified submission is allowed', () => {
    const onNext = vi.fn()
    const onB = vi.fn()
    const onSubmit = vi.fn()
    renderHook(() =>
      useQuestionShortcuts(
        bindings({
          nextQuestion: SPACE,
          optionB: B_KEY,
          submitAnswer: CTRL_ENTER,
        }),
        {
          nextQuestion: { enabled: true, run: onNext },
          optionB: { enabled: true, run: onB },
          submitAnswer: {
            enabled: true,
            run: onSubmit,
            allowModifiedInTextEntry: true,
          },
        },
      ),
    )

    for (const tag of ['button', 'summary']) {
      const element = document.createElement(tag)
      document.body.append(element)
      keydown(element)
      element.remove()
    }
    const radio = document.createElement('input')
    radio.type = 'radio'
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    const text = document.createElement('input')
    text.type = 'text'
    const textarea = document.createElement('textarea')
    document.body.append(radio, checkbox, text, textarea)
    keydown(radio)
    keydown(checkbox)
    keydown(text, { key: 'b' })
    keydown(textarea, { key: 'b' })
    keydown(textarea, { key: 'Enter' })
    expect(onNext).not.toHaveBeenCalled()
    expect(onB).not.toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()

    // A non-activation key still works while a button/radio is focused.
    keydown(radio, { key: 'b' })
    const button = document.createElement('button')
    document.body.append(button)
    keydown(button, { key: 'b' })
    expect(onB).toHaveBeenCalledTimes(2)

    // Modified submit shortcut works inside text fields; plain Enter does not.
    keydown(textarea, { key: 'Enter', ctrlKey: true })
    keydown(text, { key: 'Enter', ctrlKey: true })
    expect(onSubmit).toHaveBeenCalledTimes(2)
    radio.remove()
    checkbox.remove()
    text.remove()
    textarea.remove()
    button.remove()
  })

  it('uses the latest handler callbacks and enabled states after rerender', () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = renderHook(
      ({ handlers }: { handlers: ShortcutHandlers }) =>
        useQuestionShortcuts(bindings({ nextQuestion: SPACE }), handlers),
      {
        initialProps: {
          handlers: { nextQuestion: { enabled: true, run: first } },
        },
      },
    )
    keydown(document.body)
    expect(first).toHaveBeenCalledTimes(1)
    rerender({
      handlers: { nextQuestion: { enabled: false, run: second } },
    })
    keydown(document.body)
    expect(second).not.toHaveBeenCalled()
    rerender({
      handlers: { nextQuestion: { enabled: true, run: second } },
    })
    keydown(document.body)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('runs only the enabled action when mutually exclusive actions share a key', () => {
    type SharedContext = 'submit' | 'next' | 'choice' | 'trueFalse'
    const onNext = vi.fn()
    const onSubmit = vi.fn()
    const onOption = vi.fn()
    const onTrue = vi.fn()
    const handlers = (
      state: SharedContext,
    ): ShortcutHandlers => ({
      nextQuestion: { enabled: state === 'next', run: onNext },
      submitAnswer: { enabled: state === 'submit', run: onSubmit },
      optionA: { enabled: state === 'choice', run: onOption },
      trueAnswer: { enabled: state === 'trueFalse', run: onTrue },
    })
    const shared = {
      ...emptyShortcutBindings(),
      nextQuestion: SPACE,
      submitAnswer: SPACE,
      optionA: { ...SPACE, key: '1' },
      trueAnswer: { ...SPACE, key: '1' },
    }
    const { rerender } = renderHook(
      ({ state }: { state: SharedContext }) =>
        useQuestionShortcuts(shared, handlers(state)),
      { initialProps: { state: 'submit' as SharedContext } },
    )
    keydown(document.body)
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onNext).not.toHaveBeenCalled()

    rerender({ state: 'next' })
    keydown(document.body)
    expect(onNext).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledTimes(1)

    rerender({ state: 'choice' })
    keydown(document.body, { key: '1' })
    expect(onOption).toHaveBeenCalledTimes(1)
    expect(onTrue).not.toHaveBeenCalled()

    rerender({ state: 'trueFalse' })
    keydown(document.body, { key: '1' })
    expect(onTrue).toHaveBeenCalledTimes(1)
    expect(onOption).toHaveBeenCalledTimes(1)
  })
})
