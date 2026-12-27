import type { Question } from './bank'
import type {
  ChoiceOptionAction,
  SelfAssessmentShortcutAction,
} from './keyboard'
import type { SelfAssessment } from './practice'
import { orderOptionsByIds } from './optionOrder'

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
  optionOrder?: readonly string[],
): string | undefined {
  if (question.type !== 'single_choice' && question.type !== 'multiple_choice') {
    return undefined
  }
  const index = CHOICE_OPTION_ACTIONS.indexOf(action)
  if (optionOrder !== undefined) {
    return orderOptionsByIds(question.options, optionOrder)[index]?.id
  }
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

const SELF_ASSESSMENT_BY_ACTION: Record<
  SelfAssessmentShortcutAction,
  SelfAssessment
> = {
  selfKnown: 'known',
  selfFuzzy: 'fuzzy',
  selfUnknown: 'unknown',
}

const SELF_ASSESSMENT_ACTION_BY_VALUE: Record<
  SelfAssessment,
  SelfAssessmentShortcutAction
> = {
  known: 'selfKnown',
  fuzzy: 'selfFuzzy',
  unknown: 'selfUnknown',
}

export function selfAssessmentForShortcutAction(
  action: SelfAssessmentShortcutAction,
): SelfAssessment {
  return SELF_ASSESSMENT_BY_ACTION[action]
}

export function selfAssessmentShortcutAction(
  value: SelfAssessment,
): SelfAssessmentShortcutAction {
  return SELF_ASSESSMENT_ACTION_BY_VALUE[value]
}
