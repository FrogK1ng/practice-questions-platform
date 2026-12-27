import type { Question } from './bank'

/**
 * Fisher–Yates shuffle for the display order of a choice question's options.
 * For a question with at least two options, an unchanged draw is rotated once
 * so enabling option shuffle always visibly changes that question's order.
 * The options keep their original ids and labels; grading and explanations
 * therefore keep referring to the same option content.
 */
export function shuffleOptionIds(
  optionIds: readonly string[],
  random: () => number = Math.random,
): string[] {
  const shuffled = [...optionIds]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const raw = random()
    const bounded = Number.isFinite(raw)
      ? Math.min(Math.max(raw, 0), 0.9999999999999999)
      : 0
    const swapIndex = Math.floor(bounded * (index + 1))
    const current = shuffled[index]
    const target = shuffled[swapIndex]
    shuffled[index] = target
    shuffled[swapIndex] = current
  }
  if (
    shuffled.length > 1 &&
    shuffled.every((id, index) => id === optionIds[index])
  ) {
    const first = shuffled.shift()
    if (first !== undefined) shuffled.push(first)
  }
  return shuffled
}

/**
 * Build the persistent option order for the single-choice and multiple-choice
 * questions in a new practice session or paper exam. True/false and text
 * questions are not affected.
 */
export function buildChoiceOptionOrders(
  questions: readonly Question[],
  random: () => number = Math.random,
): Record<string, string[]> {
  const orders: Record<string, string[]> = {}
  for (const question of questions) {
    if (
      (question.type === 'single_choice' || question.type === 'multiple_choice') &&
      question.options.length > 1
    ) {
      orders[question.id] = shuffleOptionIds(
        question.options.map((option) => option.id),
        random,
      )
    }
  }
  return orders
}

/**
 * Apply a saved option order defensively. Unknown ids are ignored, duplicates
 * are skipped, and any option missing from the saved order is appended so a
 * bank update can never hide a choice.
 */
export function orderOptionsByIds<T extends { id: string }>(
  options: readonly T[],
  optionIds: readonly string[] | undefined,
): T[] {
  if (optionIds === undefined || optionIds.length === 0) return [...options]
  const byId = new Map(options.map((option) => [option.id, option]))
  const ordered: T[] = []
  const seen = new Set<string>()
  for (const id of optionIds) {
    const option = byId.get(id)
    if (option !== undefined && !seen.has(id)) {
      ordered.push(option)
      seen.add(id)
    }
  }
  for (const option of options) {
    if (!seen.has(option.id)) ordered.push(option)
  }
  return ordered
}

/** The letter shown for a choice option at its current display position. */
export function optionDisplayLabel(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1)
}

/**
 * The label seen by the learner. Without a saved shuffled order this stays the
 * original option id; with one, labels follow shuffled positions (A, B, ...)
 * while option ids, stored answers and grading keep using the original ids.
 */
export function optionDisplayMark(
  question: Question,
  optionId: string,
  optionOrder?: readonly string[],
): string {
  if (
    optionOrder === undefined ||
    (question.type !== 'single_choice' && question.type !== 'multiple_choice')
  ) {
    return optionId
  }
  const index = orderOptionsByIds(question.options, optionOrder).findIndex(
    (option) => option.id === optionId,
  )
  return index >= 0 ? optionDisplayLabel(index) : optionId
}

/** Labels for the correct choices in display order (or original order when not shuffled). */
export function correctChoiceDisplayMarks(
  question: Question,
  optionOrder?: readonly string[],
): string[] {
  if (question.type === 'single_choice') {
    return [optionDisplayMark(question, question.answer, optionOrder)]
  }
  if (question.type === 'multiple_choice') {
    if (optionOrder === undefined) return [...question.answer]
    const correct = new Set(question.answer)
    return orderOptionsByIds(question.options, optionOrder).flatMap(
      (option, index) =>
        correct.has(option.id) ? [optionDisplayLabel(index)] : [],
    )
  }
  if (question.type === 'true_false') return [question.answer ? '正确' : '错误']
  return []
}
