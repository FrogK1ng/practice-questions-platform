import 'fake-indexeddb/auto'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
  window.localStorage.clear()
})

// jsdom defines window.scrollTo but logs "Not implemented" when called.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'scrollTo', {
    configurable: true,
    value: () => undefined,
  })
}

// jsdom 26 does not implement Blob/File.arrayBuffer(). Real browsers do; this
// small FileReader-based shim keeps component tests on the same code path.
if (typeof File !== 'undefined' && typeof File.prototype.arrayBuffer !== 'function') {
  Object.defineProperty(File.prototype, 'arrayBuffer', {
    configurable: true,
    value(this: Blob): Promise<ArrayBuffer> {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as ArrayBuffer)
        reader.onerror = () =>
          reject(reader.error ?? new Error('Test FileReader failed.'))
        reader.readAsArrayBuffer(this)
      })
    },
  })
}
