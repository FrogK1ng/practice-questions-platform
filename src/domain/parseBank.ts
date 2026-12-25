import type { Bank } from './bank'
import { decodeUtf8Bytes, parseJsonDocument } from './jsonInput'
import {
  validateBank,
  type ValidationResult,
} from './validateBank'

/**
 * Parse a UTF-8 JSON string and validate the complete bank. A leading BOM is
 * accepted because common editors add one; everything else goes through
 * standard JSON parsing before the strict schema checks.
 */
export function parseBankText(text: string): ValidationResult<Bank> {
  const parsed = parseJsonDocument(text)
  if (!parsed.ok) return parsed
  return validateBank(parsed.value)
}

/**
 * Decode bytes as strict UTF-8 (invalid byte sequences are rejected instead of
 * becoming replacement characters), then parse and validate the bank.
 */
export function parseBankBytes(bytes: Uint8Array): ValidationResult<Bank> {
  const decoded = decodeUtf8Bytes(bytes)
  if (!decoded.ok) return decoded
  return parseBankText(decoded.value)
}
