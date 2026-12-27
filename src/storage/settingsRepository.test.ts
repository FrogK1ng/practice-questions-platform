import { describe, expect, it } from 'vitest'
import { emptyShortcutBindings } from '../domain/keyboard'
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  saveSettings,
  type AppSettings,
} from './settingsRepository'

const SPACE = {
  key: 'Space',
  ctrl: false,
  alt: false,
  shift: false,
  meta: false,
} as const

function legacyV2Shortcuts() {
  return {
    nextQuestion: SPACE,
    submitAnswer: SPACE,
    optionA: { ...SPACE, key: 'a' },
    optionB: { ...SPACE, key: 'b' },
    optionC: { ...SPACE, key: 'c' },
    optionD: { ...SPACE, key: 'd' },
    trueAnswer: { ...SPACE, key: '1' },
    falseAnswer: { ...SPACE, key: '2' },
  }
}

describe('local app settings', () => {
  it('uses the documented defaults: all eleven shortcuts unbound and snow enabled', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.storageVersion).toBe(3)
    expect(DEFAULT_SETTINGS.snowEnabled).toBe(true)
    expect(Object.values(DEFAULT_SETTINGS.shortcuts)).toEqual(
      expect.arrayContaining(Array(11).fill(null)),
    )
    expect(Object.values(DEFAULT_SETTINGS.shortcuts)).toHaveLength(11)
    expect(DEFAULT_SETTINGS.shortcuts.selfKnown).toBeNull()
    expect(DEFAULT_SETTINGS.shortcuts.selfFuzzy).toBeNull()
    expect(DEFAULT_SETTINGS.shortcuts.selfUnknown).toBeNull()
  })

  it('round-trips custom bindings for submit, options, true/false, self-assessment and snow', () => {
    const settings: AppSettings = {
      storageVersion: 3,
      shortcuts: {
        nextQuestion: SPACE,
        submitAnswer: { ...SPACE, key: 'Enter', ctrl: true },
        optionA: { ...SPACE, key: 'a' },
        optionB: { ...SPACE, key: 'b' },
        optionC: { ...SPACE, key: 'c' },
        optionD: { ...SPACE, key: 'd' },
        trueAnswer: { ...SPACE, key: '1' },
        falseAnswer: { ...SPACE, key: '2' },
        selfKnown: { ...SPACE, key: '3' },
        selfFuzzy: { ...SPACE, key: '4' },
        selfUnknown: { ...SPACE, key: '5' },
      },
      snowEnabled: false,
    }
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)
    expect(JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY)!)).toEqual(settings)
  })

  it('preserves shared keys for context-exclusive actions', () => {
    const one = { ...SPACE, key: '1' }
    const self = { ...SPACE, key: 'j' }
    const settings: AppSettings = {
      storageVersion: 3,
      shortcuts: {
        ...DEFAULT_SETTINGS.shortcuts,
        nextQuestion: SPACE,
        submitAnswer: SPACE,
        optionA: one,
        trueAnswer: one,
        selfKnown: self,
      },
      snowEnabled: true,
    }
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)

    const sharedWithSelf = {
      ...DEFAULT_SETTINGS,
      shortcuts: {
        ...emptyShortcutBindings(),
        submitAnswer: SPACE,
        selfFuzzy: SPACE,
        optionB: one,
        trueAnswer: one,
        selfUnknown: one,
      },
    }
    saveSettings(sharedWithSelf)
    expect(loadSettings()).toEqual(sharedWithSelf)
  })

  it('migrates version-1 settings while preserving the next shortcut and snow preference', () => {
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        storageVersion: 1,
        nextQuestionShortcut: { ...SPACE, key: 'n' },
        snowEnabled: false,
      }),
    )
    const loaded = loadSettings()
    expect(loaded.storageVersion).toBe(3)
    expect(loaded.snowEnabled).toBe(false)
    expect(loaded.shortcuts.nextQuestion).toEqual({ ...SPACE, key: 'n' })
    expect(loaded.shortcuts.submitAnswer).toBeNull()
    expect(loaded.shortcuts.optionA).toBeNull()
    expect(loaded.shortcuts.trueAnswer).toBeNull()
    expect(loaded.shortcuts.selfKnown).toBeNull()
    expect(loaded.shortcuts.selfFuzzy).toBeNull()
    expect(loaded.shortcuts.selfUnknown).toBeNull()
  })

  it('migrates version-2 settings, preserves all eight existing bindings and leaves self-assessment unbound', () => {
    const shortcuts = legacyV2Shortcuts()
    window.localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ storageVersion: 2, shortcuts, snowEnabled: false }),
    )
    const loaded = loadSettings()
    expect(loaded).toEqual({
      storageVersion: 3,
      shortcuts: {
        ...shortcuts,
        selfKnown: null,
        selfFuzzy: null,
        selfUnknown: null,
      },
      snowEnabled: false,
    })
    expect(loadSettings().shortcuts.nextQuestion).toEqual(SPACE)
    expect(loadSettings().shortcuts.submitAnswer).toEqual(SPACE)
    expect(loadSettings().shortcuts.optionA).toEqual({ ...SPACE, key: 'a' })
  })

  it('falls back to defaults for corrupt, old or malformed settings', () => {
    const validShortcuts = DEFAULT_SETTINGS.shortcuts
    const v2 = legacyV2Shortcuts()
    const missingSelf = { ...validShortcuts }
    delete (missingSelf as { selfKnown?: unknown }).selfKnown
    for (const value of [
      '{',
      'null',
      JSON.stringify({ storageVersion: 4, shortcuts: validShortcuts, snowEnabled: false }),
      JSON.stringify({ storageVersion: 3, shortcuts: validShortcuts, snowEnabled: 'no' }),
      JSON.stringify({ storageVersion: 3, shortcuts: {}, snowEnabled: true }),
      JSON.stringify({ storageVersion: 3, shortcuts: missingSelf, snowEnabled: true }),
      JSON.stringify({
        storageVersion: 3,
        shortcuts: {
          ...validShortcuts,
          nextQuestion: SPACE,
          optionA: SPACE,
        },
        snowEnabled: true,
      }),
      JSON.stringify({
        storageVersion: 3,
        shortcuts: {
          ...validShortcuts,
          nextQuestion: SPACE,
          selfKnown: SPACE,
        },
        snowEnabled: true,
      }),
      JSON.stringify({ storageVersion: 2, shortcuts: v2, snowEnabled: 'no' }),
      JSON.stringify({ storageVersion: 2, shortcuts: {}, snowEnabled: true }),
      JSON.stringify({
        storageVersion: 2,
        shortcuts: { ...v2, nextQuestion: SPACE, optionA: SPACE },
        snowEnabled: true,
      }),
      JSON.stringify({
        storageVersion: 1,
        nextQuestionShortcut: { key: 'Control', ctrl: false, alt: false, shift: false, meta: false },
        snowEnabled: true,
      }),
    ]) {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, value)
      expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    }
  })
})
