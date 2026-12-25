import {
  QUESTION_TYPES,
  summarizeBank,
  type Bank,
  type QuestionType,
} from './bank'

export interface TypeCountChange {
  type: QuestionType
  before: number
  after: number
}

export interface BankDiff {
  added: number
  removed: number
  modified: number
  unchanged: number
  byType: TypeCountChange[]
  hasAnyChange: boolean
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false
    }
    return left.every((value, index) => deepEqual(value, right[index]))
  }

  if (
    typeof left === 'object' &&
    left !== null &&
    typeof right === 'object' &&
    right !== null
  ) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    if (leftKeys.length !== rightKeys.length) {
      return false
    }
    const rightRecord = right as Record<string, unknown>
    return leftKeys.every(
      (key) =>
        Object.prototype.hasOwnProperty.call(rightRecord, key) &&
        deepEqual((left as Record<string, unknown>)[key], rightRecord[key]),
    )
  }

  return false
}

/**
 * Compare an already-imported bank with an incoming bank that has the same
 * subject id. Questions are matched by stable id, never by array position.
 */
export function diffBanks(previous: Bank, next: Bank): BankDiff {
  const previousById = new Map(
    previous.questions.map((question) => [question.id, question]),
  )
  const nextById = new Map(
    next.questions.map((question) => [question.id, question]),
  )

  let added = 0
  let removed = 0
  let modified = 0
  let unchanged = 0

  for (const question of next.questions) {
    const oldQuestion = previousById.get(question.id)
    if (oldQuestion === undefined) {
      added += 1
    } else if (deepEqual(oldQuestion, question)) {
      unchanged += 1
    } else {
      modified += 1
    }
  }

  for (const question of previous.questions) {
    if (!nextById.has(question.id)) {
      removed += 1
    }
  }

  const previousSummary = summarizeBank(previous)
  const nextSummary = summarizeBank(next)

  return {
    added,
    removed,
    modified,
    unchanged,
    byType: QUESTION_TYPES.map((type) => ({
      type,
      before: previousSummary.byType[type],
      after: nextSummary.byType[type],
    })),
    hasAnyChange: !deepEqual(previous, next),
  }
}
