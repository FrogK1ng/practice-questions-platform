import demoBank from '../../docs/examples/demo-bank.json'
import demoBankV2 from '../../docs/examples/demo-bank-v2.json'

/** A fresh, mutable copy of the public sample for unit tests. */
export function cloneDemoBank(): Record<string, any> {
  return structuredClone(demoBank) as Record<string, any>
}

/** A fresh copy of the schema-v2 sample, including the fill-blank type. */
export function cloneDemoV2Bank(): Record<string, any> {
  return structuredClone(demoBankV2) as Record<string, any>
}
