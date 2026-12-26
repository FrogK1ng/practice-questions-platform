import type { Question } from './bank'
import type { ChoiceOptionAction } from './keyboard'

export const CHOICE_OPTION_ACTIONS: readonly ChoiceOptionAction[] = [
  'optionA',
  'optionB',
  'optionC',
  'optionD',
]

/**
 * Resolve an option shortcut (A–D) to the current question's option id.
 * Prefer an option whose id is the matching letter; otherwise use the option
 * at that position so the four shortcuts still map to the first four choices.
 */
export function optionForShortcutAction(
  question: Question,
  action: ChoiceOptionAction,
): string | undefined {
  if (question.type !== 'single_choice' && question.type !== 'multiple_choice') {
    return undefined
  }
  const index = CHOICE_OPTION_ACTIONS.indexOf(action)
  const letter = ['A', 'B', 'C', 'D'][index]
  const byId = question.options.find(
    (option) => option.id.toUpperCase() === letter,
  )
  return (byId ?? question.options[index])?.id
}

export function trueFalseForShortcutAction(
  action: 'trueAnswer' | 'falseAnswer',
): boolean {
  return action === 'trueAnswer'
}
