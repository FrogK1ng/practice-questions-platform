import type { ValidationIssue, ValidationResult } from './validateBank'

function locationFromJsonError(
  message: string,
  text: string,
): { line?: number; column?: number } {
  const lineAndColumn = /line (\d+) column (\d+)/i.exec(message)
  if (lineAndColumn) {
    return {
      line: Number(lineAndColumn[1]),
      column: Number(lineAndColumn[2]),
    }
  }

  const positionMatch = /position (\d+)/i.exec(message)
  if (!positionMatch) {
    return {}
  }

  const position = Math.min(Number(positionMatch[1]), text.length)
  let line = 1
  let column = 1
  for (let index = 0; index < position; index += 1) {
    if (text[index] === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
  }
  return { line, column }
}

function invalidJsonIssue(error: unknown, text: string): ValidationIssue {
  const rawMessage = error instanceof Error ? error.message : ''
  const location = locationFromJsonError(rawMessage, text)
  const hasLocation = location.line !== undefined && location.column !== undefined

  return {
    code: 'INVALID_JSON',
    path: '$',
    message: `文件不是有效的 JSON${hasLocation ? `（第 ${location.line} 行，第 ${location.column} 列附近）` : ''}；请检查括号、逗号、引号和转义是否正确。`,
    ...(location.line === undefined ? {} : { line: location.line }),
    ...(location.column === undefined ? {} : { column: location.column }),
  }
}

/**
 * Decode strict UTF-8 bytes. Invalid byte sequences are rejected instead of
 * becoming replacement characters.
 */
export function decodeUtf8Bytes(bytes: Uint8Array): ValidationResult<string> {
  try {
    return {
      ok: true,
      value: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    }
  } catch {
    return {
      ok: false,
      errors: [
        {
          code: 'INVALID_UTF8',
          path: '$',
          message: '文件不是有效的 UTF-8 文本；请用 UTF-8 编码重新保存后再导入。',
        },
      ],
    }
  }
}

/**
 * Parse a UTF-8 JSON string without schema checks. A leading BOM is accepted.
 */
export function parseJsonDocument(text: string): ValidationResult<unknown> {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  try {
    return { ok: true, value: JSON.parse(source) }
  } catch (error) {
    return { ok: false, errors: [invalidJsonIssue(error, source)] }
  }
}
