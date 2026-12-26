import { describe, expect, it } from 'vitest'
import packageJson from '../../package.json'
import { CURRENT_RELEASE, RELEASES } from './releases'

describe('release announcement data', () => {
  it('lists the package version first and keeps versions and dates in descending order', () => {
    expect(CURRENT_RELEASE).toBe(RELEASES[0])
    expect(CURRENT_RELEASE.version).toBe(`v${packageJson.version}`)
    expect(new Set(RELEASES.map((release) => release.version)).size).toBe(RELEASES.length)
    const parse = (version: string): number[] =>
      version.replace(/^v/, '').split('.').map(Number)
    for (let index = 0; index < RELEASES.length; index += 1) {
      const release = RELEASES[index]!
      expect(release.version).toMatch(/^v\d+\.\d+\.\d+$/)
      expect(release.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(release.title.trim()).not.toBe('')
      expect(release.features.length).toBeGreaterThan(0)
      expect(Array.isArray(release.fixes)).toBe(true)
      if (index > 0) {
        const previous = RELEASES[index - 1]!
        const previousParts = parse(previous.version)
        const currentParts = parse(release.version)
        for (let part = 0; part < 3; part += 1) {
          expect(previousParts[part]).toBeGreaterThanOrEqual(currentParts[part]!)
          if (previousParts[part] !== currentParts[part]) break
        }
        expect(previous.date >= release.date).toBe(true)
      }
    }
  })
})
