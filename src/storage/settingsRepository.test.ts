import { describe, expect, it } from 'vitest'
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

describe('local app settings', () => {
  it('uses the documented defaults: all shortcuts unbound and snow enabled', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.storageVersion).toBe(2)
    expect(DEFAULT_SETTINGS.snowEnabled).toBe(true)
    expect(Object.values(DEFAULT_SETTINGS.shortcuts)).toEqual(
      expect.arrayContaining([null, null, null, null, null, null, null, null]),
    )
    expect(Object.values(DEFAULT_SETTINGS.shortcuts)).toHaveLength(8)
  })

  it('round-trips custom bindings for submit, options, true/false and snow', () => {
    const settings: AppSettings = {
      storageVersion: 2,
      shortcuts: {
        nextQuestion: SPACE,
        submitAnswer: { ...SPACE, key: 'Enter', ctrl: true },
        optionA: { ...SPACE, key: 'a' },
        optionB: { ...SPACE, key: 'b' },
        optionC: { ...SPACE, key: 'c' },
        optionD: { ...SPACE, key: 'd' },
        trueAnswer: { ...SPACE, key: '1' },
        falseAnswer: { ...SPACE, key: '2' },
      },
      snowEnabled: false,
    }
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)
    expect(JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY)!)).toEqual(settings)
  })

  it('preserves shared keys for context-exclusive actions', () => {
    const one = { ...SPACE, key: '1' }
    const settings: AppSettings = {
      storageVersion: 2,
      shortcuts: {
        ...DEFAULT_SETTINGS.shortcuts,
        nextQuestion: SPACE,
        submitAnswer: SPACE,
        optionA: one,
        trueAnswer: one,
      },
      snowEnabled: true,
    }
    saveSettings(settings)
    expect(loadSettings()).toEqual(settings)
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
    expect(loaded.storageVersion).toBe(2)
    expect(loaded.snowEnabled).toBe(false)
    expect(loaded.shortcuts.nextQuestion).toEqual({ ...SPACE, key: 'n' })
    expect(loaded.shortcuts.submitAnswer).toBeNull()
    expect(loaded.shortcuts.optionA).toBeNull()
    expect(loaded.shortcuts.trueAnswer).toBeNull()
  })

  it('falls back to defaults for corrupt, old or malformed settings', () => {
    const validShortcuts = DEFAULT_SETTINGS.shortcuts
    for (const value of [
      '{',
      'null',
      JSON.stringify({ storageVersion: 3, shortcuts: validShortcuts, snowEnabled: false }),
      JSON.stringify({ storageVersion: 2, shortcuts: validShortcuts, snowEnabled: 'no' }),
      JSON.stringify({ storageVersion: 2, shortcuts: {}, snowEnabled: true }),
      JSON.stringify({
        storageVersion: 2,
        shortcuts: {
          ...validShortcuts,
          nextQuestion: SPACE,
          optionA: SPACE,
        },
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
