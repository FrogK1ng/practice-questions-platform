import demoBank from '../../docs/examples/demo-bank.json'

/** A fresh, mutable copy of the public sample for unit tests. */
export function cloneDemoBank(): Record<string, any> {
  return structuredClone(demoBank) as Record<string, any>
}
