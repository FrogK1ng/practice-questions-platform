import {
  emptyShortcutBindings,
  isKeyShortcut,
  isShortcutBindings,
  type ShortcutAction,
  type ShortcutBindings,
} from '../domain/keyboard'

/**
 * The localStorage key name is kept for backwards compatibility; the stored
 * document itself is migrated from schema 1 (only nextQuestionShortcut) to
 * schema 2 (eight answer actions) to schema 3 (adds the three self-assessment
 * shortcuts). Existing preferences are preserved and new actions start unbound.
 */
export const SETTINGS_STORAGE_KEY = 'practice-questions-platform.settings.v1'
export const SETTINGS_SCHEMA_VERSION = 3 as const

export interface AppSettings {
  storageVersion: typeof SETTINGS_SCHEMA_VERSION
  shortcuts: ShortcutBindings
  snowEnabled: boolean
}

function defaultSettings(): AppSettings {
  return {
    storageVersion: SETTINGS_SCHEMA_VERSION,
    shortcuts: emptyShortcutBindings(),
    snowEnabled: true,
  }
}

export const DEFAULT_SETTINGS: AppSettings = defaultSettings()

const LEGACY_V2_SHORTCUT_ACTIONS: readonly ShortcutAction[] = [
  'nextQuestion',
  'submitAnswer',
  'optionA',
  'optionB',
  'optionC',
  'optionD',
  'trueAnswer',
  'falseAnswer',
]

function readLegacyV2Shortcuts(value: unknown): ShortcutBindings | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  const candidate = value as Record<string, unknown>
  const shortcuts = emptyShortcutBindings()
  for (const action of LEGACY_V2_SHORTCUT_ACTIONS) {
    const binding = candidate[action]
    if (binding === null) {
      shortcuts[action] = null
    } else if (isKeyShortcut(binding)) {
      shortcuts[action] = binding
    } else {
      return null
    }
  }
  return isShortcutBindings(shortcuts) ? shortcuts : null
}

function browserStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

function parseStoredSettings(text: string): AppSettings {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return DEFAULT_SETTINGS
    }
    const candidate = parsed as Record<string, unknown>
    if (candidate.storageVersion === SETTINGS_SCHEMA_VERSION) {
      if (
        typeof candidate.snowEnabled !== 'boolean' ||
        !isShortcutBindings(candidate.shortcuts)
      ) {
        return DEFAULT_SETTINGS
      }
      return {
        storageVersion: SETTINGS_SCHEMA_VERSION,
        shortcuts: candidate.shortcuts,
        snowEnabled: candidate.snowEnabled,
      }
    }
    if (candidate.storageVersion === 2) {
      if (typeof candidate.snowEnabled !== 'boolean') return DEFAULT_SETTINGS
      const shortcuts = readLegacyV2Shortcuts(candidate.shortcuts)
      if (shortcuts === null) return DEFAULT_SETTINGS
      return {
        storageVersion: SETTINGS_SCHEMA_VERSION,
        shortcuts,
        snowEnabled: candidate.snowEnabled,
      }
    }
    if (candidate.storageVersion === 1) {
      if (
        typeof candidate.snowEnabled !== 'boolean' ||
        !(
          candidate.nextQuestionShortcut === null ||
          isKeyShortcut(candidate.nextQuestionShortcut)
        )
      ) {
        return DEFAULT_SETTINGS
      }
      const shortcuts = emptyShortcutBindings()
      shortcuts.nextQuestion = candidate.nextQuestionShortcut
      return {
        storageVersion: SETTINGS_SCHEMA_VERSION,
        shortcuts,
        snowEnabled: candidate.snowEnabled,
      }
    }
    return DEFAULT_SETTINGS
  } catch {
    return DEFAULT_SETTINGS
  }
}

/**
 * Settings are device-local preferences, not bank data. Invalid or missing
 * values quietly fall back to the documented defaults.
 */
export function loadSettings(): AppSettings {
  const storage = browserStorage()
  if (storage === null) return DEFAULT_SETTINGS
  try {
    const text = storage.getItem(SETTINGS_STORAGE_KEY)
    return text === null ? DEFAULT_SETTINGS : parseStoredSettings(text)
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(settings: AppSettings): void {
  const storage = browserStorage()
  if (storage === null) {
    throw new Error('当前浏览器无法使用本地设置存储。')
  }
  storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
}
