import { useEffect, useRef } from 'react'
import {
  matchesShortcut,
  SHORTCUT_ACTIONS,
  type KeyShortcut,
  type ShortcutAction,
  type ShortcutBindings,
} from '../domain/keyboard'

export interface ShortcutHandler {
  enabled: boolean
  run: () => void
  /**
   * Allow shortcuts that contain Ctrl/Alt/Meta while a text field is focused.
   * Used for submit-answer so Ctrl+Enter can submit a typed short answer.
   */
  allowModifiedInTextEntry?: boolean
}

export type ShortcutHandlers = Partial<Record<ShortcutAction, ShortcutHandler>>

const ALWAYS_IGNORE_SELECTOR = [
  'a[href]',
  'select',
  'summary',
  '[role="combobox"]',
  '[role="dialog"]',
  '[role="listbox"]',
  '[role="option"]',
].join(', ')

const TEXT_ENTRY_SELECTOR = [
  'textarea',
  'input:not([type="radio"]):not([type="checkbox"])',
  '[contenteditable="true"]',
  '[role="textbox"]',
].join(', ')

function shouldIgnoreTarget(
  target: EventTarget | null,
  shortcut: KeyShortcut,
  handler: ShortcutHandler,
): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) {
    return false
  }
  if (target.closest(ALWAYS_IGNORE_SELECTOR) !== null) return true

  if (target.closest(TEXT_ENTRY_SELECTOR) !== null) {
    const allowModified =
      handler.allowModifiedInTextEntry === true &&
      (shortcut.ctrl || shortcut.alt || shortcut.meta)
    return !allowModified
  }

  const button = target.closest('button')
  if (button !== null) {
    // Space/Enter activate the focused button natively.
    return shortcut.key === 'Space' || shortcut.key === 'Enter'
  }

  const choice = target.closest('input[type="radio"], input[type="checkbox"]')
  if (choice !== null) {
    // Preserve native choice controls: Space toggles, Enter may submit a
    // surrounding form and arrows change a radio group.
    return (
      shortcut.key === 'Space' ||
      shortcut.key === 'Enter' ||
      (choice.getAttribute('type') === 'radio' && shortcut.key.startsWith('Arrow'))
    )
  }
  return false
}

/**
 * Global keyboard shortcut handler for the current question screen. Bindings
 * may cover navigation, submit and answer choices; each handler carries its
 * own enabled state so unavailable actions never swallow the key.
 */
export function useQuestionShortcuts(
  bindings: ShortcutBindings,
  handlers: ShortcutHandlers,
  active = true,
): void {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers
  const enabledSignature = SHORTCUT_ACTIONS.map((action) =>
    handlers[action]?.enabled === true ? '1' : '0',
  ).join('')

  useEffect(() => {
    if (!active) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      for (const action of SHORTCUT_ACTIONS) {
        const shortcut = bindings[action]
        if (shortcut === null) continue
        const handler = handlersRef.current[action]
        if (handler === undefined || !handler.enabled) continue
        if (!matchesShortcut(event, shortcut)) continue
        if (shouldIgnoreTarget(event.target, shortcut, handler)) continue
        event.preventDefault()
        handler.run()
        return
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [active, bindings, enabledSignature])
}
