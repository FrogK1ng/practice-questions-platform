import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import packageJson from '../../package.json'

const root = process.cwd()

describe('desktop packaging configuration', () => {
  it('keeps Tauri, Cargo and package versions in sync', () => {
    const tauri = JSON.parse(
      readFileSync(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8'),
    ) as {
      productName: string
      version: string
      identifier: string
      build: { frontendDist: string; beforeBuildCommand: string }
      bundle: { targets: string[]; icon: string[]; windows: { nsis: { installMode: string } } }
    }
    const cargo = readFileSync(resolve(root, 'src-tauri/Cargo.toml'), 'utf8')
    const cargoPackage = cargo.split('[package]')[1]?.split('[')[0] ?? ''
    expect(cargoPackage.match(/^version = "([^"]+)"/m)?.[1]).toBe(packageJson.version)
    const cargoLock = readFileSync(resolve(root, 'src-tauri/Cargo.lock'), 'utf8')
    expect(cargoLock).toMatch(
      new RegExp(`name = "shuati"\\nversion = "${packageJson.version.replaceAll('.', '\\.')}"`),
    )

    expect(tauri.version).toBe(packageJson.version)
    expect(tauri.productName).toBe('刷题平台')
    expect(tauri.identifier).toBe('com.frogk1ng.practicequestions')
    expect(tauri.build.frontendDist).toBe('../dist')
    expect(tauri.build.beforeBuildCommand).toBe('npm run build')
    expect(tauri.bundle.targets).toEqual(['nsis'])
    expect(tauri.bundle.windows.nsis.installMode).toBe('currentUser')
    for (const icon of tauri.bundle.icon) {
      expect(existsSync(resolve(root, 'src-tauri', icon))).toBe(true)
    }
  })

  it('publishes tagged releases through Tauri Action with a Windows NSIS installer', () => {
    const workflow = readFileSync(
      resolve(root, '.github/workflows/desktop-release.yml'),
      'utf8',
    )
    expect(workflow).toContain("      - 'v*'")
    expect(workflow).toContain('tauri-apps/tauri-action@v0')
    expect(workflow).toContain('--bundles nsis')
    expect(workflow).toContain('contents: write')
    expect(workflow).toContain(
      "assetNamePattern: 'PracticeQuestionsPlatform_[version]_[arch][setup].[ext]'",
    )
    // tauri-action invokes `npm run tauri build` by default.
    expect(packageJson.scripts.tauri).toBe('tauri')
  })
})
