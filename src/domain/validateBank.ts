import {
  BANK_FORMAT,
  isQuestionType,
  QUESTION_TYPES,
  SUPPORTED_SCHEMA_VERSION,
  type Bank,
  type BankSchemaVersion,
  type Chapter,
  type ChoiceOption,
  type KnowledgePoint,
  type Question,
  type QuestionType,
  type SubjectMeta,
} from './bank'

export interface ValidationIssue {
  code: string
  path: string
  message: string
  questionId?: string
  sectionId?: string
  line?: number
  column?: number
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: ValidationIssue[] }

type AddIssue = (
  code: string,
  path: string,
  message: string,
  questionId?: string,
) => void

type JsonObject = Record<string, unknown>

const ROOT_FIELDS = new Set([
  'format',
  'schemaVersion',
  'subject',
  'chapters',
  'knowledgePoints',
  'questions',
  'updatedAt',
])
const SUBJECT_FIELDS = new Set(['id', 'name', 'description'])
const CHAPTER_FIELDS = new Set(['id', 'name', 'order'])
const KNOWLEDGE_POINT_FIELDS = new Set(['id', 'name', 'chapterId', 'order'])
const QUESTION_FIELDS = new Set([
  'id',
  'type',
  'chapterId',
  'knowledgePointIds',
  'order',
  'stem',
  'options',
  'answer',
  'explanation',
  'difficulty',
  'tags',
  'source',
])
const OPTION_FIELDS = new Set(['id', 'text'])

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const SIMPLE_KEY_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/

function failure(errors: ValidationIssue[]): ValidationResult<Bank> {
  return { ok: false, errors }
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function childPath(parent: string, key: string): string {
  return SIMPLE_KEY_PATTERN.test(key)
    ? `${parent}.${key}`
    : `${parent}[${JSON.stringify(key)}]`
}

function itemPath(parent: string, index: number): string {
  return `${parent}[${index}]`
}

function checkUnknownFields(
  object: JsonObject,
  allowed: Set<string>,
  path: string,
  add: AddIssue,
  questionId?: string,
): void {
  for (const key of Object.keys(object)) {
    if (!allowed.has(key)) {
      add(
        'UNKNOWN_FIELD',
        childPath(path, key),
        `未知字段 "${key}"；请检查拼写，或确认是否需要更新应用。`,
        questionId,
      )
    }
  }
}

function readString(
  value: unknown,
  path: string,
  label: string,
  add: AddIssue,
  options: { required?: boolean; allowBlank?: boolean } = {},
  questionId?: string,
): string | undefined {
  if (value === undefined) {
    if (options.required !== false) {
      add('REQUIRED', path, `缺少必填字段 "${label}"。`, questionId)
    }
    return undefined
  }

  if (typeof value !== 'string') {
    add('INVALID_TYPE', path, `"${label}" 必须是字符串。`, questionId)
    return undefined
  }

  if (options.allowBlank !== true && value.trim() === '') {
    add('EMPTY_VALUE', path, `"${label}" 不能为空。`, questionId)
    return undefined
  }

  return value
}

function readId(
  value: unknown,
  path: string,
  add: AddIssue,
  questionId?: string,
): string | undefined {
  const id = readString(value, path, 'id', add, {}, questionId)
  if (id === undefined) {
    return undefined
  }

  if (!ID_PATTERN.test(id)) {
    add(
      'INVALID_ID',
      path,
      `"id" 必须以字母或数字开头，只能包含字母、数字、连字符和下划线。`,
      questionId,
    )
    return undefined
  }

  return id
}

function readNonNegativeInteger(
  value: unknown,
  path: string,
  label: string,
  add: AddIssue,
  questionId?: string,
): number | undefined {
  if (value === undefined) {
    add('REQUIRED', path, `缺少必填字段 "${label}"。`, questionId)
    return undefined
  }

  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    add('INVALID_ORDER', path, `"${label}" 必须是非负整数。`, questionId)
    return undefined
  }

  return value
}

function readOptionalStringArray(
  value: unknown,
  path: string,
  label: string,
  add: AddIssue,
  questionId?: string,
): string[] | undefined {
  if (value === undefined) {
    return undefined
  }

  if (!Array.isArray(value)) {
    add('INVALID_TYPE', path, `"${label}" 必须是字符串数组。`, questionId)
    return undefined
  }

  let valid = true
  for (let index = 0; index < value.length; index += 1) {
    if (typeof value[index] !== 'string') {
      add(
        'INVALID_TYPE',
        itemPath(path, index),
        `"${label}" 的每一项都必须是字符串。`,
        questionId,
      )
      valid = false
    }
  }

  return valid ? ([...value] as string[]) : undefined
}

function validateSubject(
  value: unknown,
  add: AddIssue,
): SubjectMeta | undefined {
  if (value === undefined) {
    add('REQUIRED', '$.subject', '缺少必填字段 "subject"。')
    return undefined
  }

  if (!isObject(value)) {
    add('INVALID_TYPE', '$.subject', '"subject" 必须是对象。')
    return undefined
  }

  checkUnknownFields(value, SUBJECT_FIELDS, '$.subject', add)
  const id = readId(value.id, '$.subject.id', add)
  const name = readString(value.name, '$.subject.name', 'name', add)
  const description = readString(
    value.description,
    '$.subject.description',
    'description',
    add,
    { required: false, allowBlank: true },
  )

  if (id === undefined || name === undefined) {
    return undefined
  }

  return {
    id,
    name,
    ...(description === undefined ? {} : { description }),
  }
}

function validateChapters(
  value: unknown,
  add: AddIssue,
  categoryIdFirstPath: Map<string, string>,
): { chapters: Chapter[]; chapterExists: (id: string) => boolean } {
  const chapters: Chapter[] = []
  const chapterIds = new Set<string>()

  if (value === undefined) {
    add('REQUIRED', '$.chapters', '缺少必填字段 "chapters"。')
    return { chapters, chapterExists: (id) => chapterIds.has(id) }
  }

  if (!Array.isArray(value)) {
    add('INVALID_TYPE', '$.chapters', '"chapters" 必须是数组。')
    return { chapters, chapterExists: (id) => chapterIds.has(id) }
  }

  if (value.length === 0) {
    add('EMPTY_ARRAY', '$.chapters', '"chapters" 至少需要包含 1 个章节。')
  }

  for (let index = 0; index < value.length; index += 1) {
    const path = itemPath('$.chapters', index)
    const raw = value[index]

    if (!isObject(raw)) {
      add('INVALID_TYPE', path, '章节必须是对象。')
      continue
    }

    checkUnknownFields(raw, CHAPTER_FIELDS, path, add)
    const id = readId(raw.id, `${path}.id`, add)
    const name = readString(raw.name, `${path}.name`, 'name', add)
    const order = readNonNegativeInteger(raw.order, `${path}.order`, 'order', add)

    if (id !== undefined) {
      const firstPath = categoryIdFirstPath.get(id)
      if (firstPath !== undefined) {
        add(
          'DUPLICATE_ID',
          `${path}.id`,
          `分类 id "${id}" 重复（首次出现于 ${firstPath}）。`,
        )
      } else {
        categoryIdFirstPath.set(id, `${path}.id`)
      }

      if (!chapterIds.has(id)) {
        chapterIds.add(id)
      }
    }

    if (id !== undefined && name !== undefined && order !== undefined) {
      chapters.push({ id, name, order })
    }
  }

  return { chapters, chapterExists: (id) => chapterIds.has(id) }
}

function validateKnowledgePoints(
  value: unknown,
  add: AddIssue,
  categoryIdFirstPath: Map<string, string>,
  chapterExists: (id: string) => boolean,
): {
  knowledgePoints: KnowledgePoint[]
  chapterOfKnowledgePoint: (id: string) => string | undefined
} {
  const knowledgePoints: KnowledgePoint[] = []
  const knowledgePointChapters = new Map<string, string>()

  if (value === undefined) {
    return {
      knowledgePoints,
      chapterOfKnowledgePoint: (id) => knowledgePointChapters.get(id),
    }
  }

  if (!Array.isArray(value)) {
    add('INVALID_TYPE', '$.knowledgePoints', '"knowledgePoints" 必须是数组。')
    return {
      knowledgePoints,
      chapterOfKnowledgePoint: (id) => knowledgePointChapters.get(id),
    }
  }

  for (let index = 0; index < value.length; index += 1) {
    const path = itemPath('$.knowledgePoints', index)
    const raw = value[index]

    if (!isObject(raw)) {
      add('INVALID_TYPE', path, '知识点必须是对象。')
      continue
    }

    checkUnknownFields(raw, KNOWLEDGE_POINT_FIELDS, path, add)
    const id = readId(raw.id, `${path}.id`, add)
    const name = readString(raw.name, `${path}.name`, 'name', add)
    const chapterId = readString(
      raw.chapterId,
      `${path}.chapterId`,
      'chapterId',
      add,
    )
    const order = readNonNegativeInteger(raw.order, `${path}.order`, 'order', add)

    if (id !== undefined) {
      const firstPath = categoryIdFirstPath.get(id)
      if (firstPath !== undefined) {
        add(
          'DUPLICATE_ID',
          `${path}.id`,
          `分类 id "${id}" 重复（首次出现于 ${firstPath}）。`,
        )
      } else {
        categoryIdFirstPath.set(id, `${path}.id`)
      }
    }

    if (chapterId !== undefined && !chapterExists(chapterId)) {
      add(
        'UNKNOWN_REFERENCE',
        `${path}.chapterId`,
        `章节 "${chapterId}" 不存在。`,
      )
    }

    if (id !== undefined && chapterId !== undefined && !knowledgePointChapters.has(id)) {
      knowledgePointChapters.set(id, chapterId)
    }

    if (
      id !== undefined &&
      name !== undefined &&
      chapterId !== undefined &&
      order !== undefined
    ) {
      knowledgePoints.push({ id, name, chapterId, order })
    }
  }

  return {
    knowledgePoints,
    chapterOfKnowledgePoint: (id) => knowledgePointChapters.get(id),
  }
}

function validateQuestions(
  value: unknown,
  add: AddIssue,
  chapterExists: (id: string) => boolean,
  chapterOfKnowledgePoint: (id: string) => string | undefined,
  schemaVersion: BankSchemaVersion | undefined,
): Question[] {
  const questions: Question[] = []

  if (value === undefined) {
    add('REQUIRED', '$.questions', '缺少必填字段 "questions"。')
    return questions
  }

  if (!Array.isArray(value)) {
    add('INVALID_TYPE', '$.questions', '"questions" 必须是数组。')
    return questions
  }

  if (value.length === 0) {
    add('EMPTY_ARRAY', '$.questions', '"questions" 至少需要包含 1 道题。')
  }

  const questionIdFirstPath = new Map<string, string>()

  for (let index = 0; index < value.length; index += 1) {
    const path = itemPath('$.questions', index)
    const raw = value[index]

    if (!isObject(raw)) {
      add('INVALID_TYPE', path, '题目必须是对象。')
      continue
    }

    const candidateId =
      typeof raw.id === 'string' && raw.id.trim() !== '' ? raw.id : undefined
    const addQuestion: AddIssue = (code, issuePath, message) => {
      add(code, issuePath, message, candidateId)
    }

    checkUnknownFields(raw, QUESTION_FIELDS, path, add, candidateId)

    const id = readId(raw.id, `${path}.id`, addQuestion)
    if (id !== undefined) {
      const firstPath = questionIdFirstPath.get(id)
      if (firstPath !== undefined) {
        addQuestion(
          'DUPLICATE_ID',
          `${path}.id`,
          `题目 id "${id}" 重复（首次出现于 ${firstPath}）。`,
        )
      } else {
        questionIdFirstPath.set(id, `${path}.id`)
      }
    }

    let type: QuestionType | undefined
    if (raw.type === undefined) {
      addQuestion('REQUIRED', `${path}.type`, '缺少必填字段 "type"。')
    } else if (!isQuestionType(raw.type)) {
      addQuestion(
        'INVALID_QUESTION_TYPE',
        `${path}.type`,
        `"type" 必须是 ${QUESTION_TYPES.join(' / ')} 之一。`,
      )
    } else if (raw.type === 'fill_blank' && schemaVersion !== 2) {
      addQuestion(
        'INVALID_QUESTION_TYPE',
        `${path}.type`,
        '"type" 为 fill_blank（填空题）时需要 schemaVersion 2。',
      )
    } else {
      type = raw.type
    }

    const chapterId = readString(
      raw.chapterId,
      `${path}.chapterId`,
      'chapterId',
      addQuestion,
    )
    if (chapterId !== undefined && !chapterExists(chapterId)) {
      addQuestion(
        'UNKNOWN_REFERENCE',
        `${path}.chapterId`,
        `章节 "${chapterId}" 不存在。`,
      )
    }

    const order = readNonNegativeInteger(
      raw.order,
      `${path}.order`,
      'order',
      addQuestion,
    )
    const stem = readString(raw.stem, `${path}.stem`, 'stem', addQuestion)

    let knowledgePointIds: string[] = []
    if (raw.knowledgePointIds !== undefined) {
      if (!Array.isArray(raw.knowledgePointIds)) {
        addQuestion(
          'INVALID_TYPE',
          `${path}.knowledgePointIds`,
          '"knowledgePointIds" 必须是字符串数组。',
        )
      } else {
        for (let refIndex = 0; refIndex < raw.knowledgePointIds.length; refIndex += 1) {
          const refPath = itemPath(`${path}.knowledgePointIds`, refIndex)
          const ref = raw.knowledgePointIds[refIndex]

          if (typeof ref !== 'string' || ref.trim() === '') {
            addQuestion(
              'INVALID_TYPE',
              refPath,
              '知识点引用必须是非空字符串。',
            )
            continue
          }

          knowledgePointIds.push(ref)
          const knowledgePointChapter = chapterOfKnowledgePoint(ref)
          if (knowledgePointChapter === undefined) {
            addQuestion(
              'UNKNOWN_REFERENCE',
              refPath,
              `知识点 "${ref}" 不存在。`,
            )
          } else if (
            chapterId !== undefined &&
            chapterExists(chapterId) &&
            knowledgePointChapter !== chapterId
          ) {
            addQuestion(
              'KNOWLEDGE_POINT_CHAPTER_MISMATCH',
              refPath,
              `知识点 "${ref}" 属于章节 "${knowledgePointChapter}"，与题目的章节 "${chapterId}" 不一致。`,
            )
          }
        }
      }
    }

    const explanation = readString(
      raw.explanation,
      `${path}.explanation`,
      'explanation',
      addQuestion,
      { required: false, allowBlank: true },
    )
    const source = readString(
      raw.source,
      `${path}.source`,
      'source',
      addQuestion,
      { required: false, allowBlank: true },
    )

    let difficulty: number | undefined
    if (raw.difficulty !== undefined) {
      if (
        typeof raw.difficulty !== 'number' ||
        !Number.isInteger(raw.difficulty) ||
        raw.difficulty < 1 ||
        raw.difficulty > 5
      ) {
        addQuestion(
          'INVALID_DIFFICULTY',
          `${path}.difficulty`,
          '"difficulty" 必须是 1–5 的整数。',
        )
      } else {
        difficulty = raw.difficulty
      }
    }

    const tags = readOptionalStringArray(
      raw.tags,
      `${path}.tags`,
      'tags',
      addQuestion,
    )

    const isChoiceType =
      type === 'single_choice' || type === 'multiple_choice'
    let options: ChoiceOption[] | undefined
    let optionsIsArray = false
    const optionIds = new Set<string>()

    if (isChoiceType) {
      if (raw.options === undefined) {
        addQuestion('REQUIRED', `${path}.options`, '选择题必须提供 "options"。')
      } else if (!Array.isArray(raw.options)) {
        addQuestion('INVALID_TYPE', `${path}.options`, '"options" 必须是选项数组。')
      } else {
        optionsIsArray = true
        if (raw.options.length < 2) {
          addQuestion('TOO_FEW_OPTIONS', `${path}.options`, '选择题至少需要 2 个选项。')
        }

        const optionIdFirstPath = new Map<string, string>()
        const validOptions: ChoiceOption[] = []

        for (let optionIndex = 0; optionIndex < raw.options.length; optionIndex += 1) {
          const optionPath = itemPath(`${path}.options`, optionIndex)
          const rawOption = raw.options[optionIndex]

          if (!isObject(rawOption)) {
            addQuestion('INVALID_TYPE', optionPath, '选项必须是对象。')
            continue
          }

          checkUnknownFields(rawOption, OPTION_FIELDS, optionPath, add, candidateId)
          const optionId = readId(rawOption.id, `${optionPath}.id`, addQuestion)
          const optionText = readString(
            rawOption.text,
            `${optionPath}.text`,
            'text',
            addQuestion,
          )

          if (optionId !== undefined) {
            const firstPath = optionIdFirstPath.get(optionId)
            if (firstPath !== undefined) {
              addQuestion(
                'DUPLICATE_OPTION_ID',
                `${optionPath}.id`,
                `选项 id "${optionId}" 在本题内重复（首次出现于 ${firstPath}）。`,
              )
            } else {
              optionIdFirstPath.set(optionId, `${optionPath}.id`)
              optionIds.add(optionId)
            }
          }

          if (optionId !== undefined && optionText !== undefined) {
            validOptions.push({ id: optionId, text: optionText })
          }
        }

        options = validOptions
      }
    } else if (type !== undefined && raw.options !== undefined) {
      addQuestion(
        'UNEXPECTED_FIELD',
        `${path}.options`,
        '判断题、填空题和简答题不应包含 "options" 字段。',
      )
    }

    let answer: string | string[] | boolean | undefined
    if (raw.answer === undefined) {
      addQuestion('REQUIRED', `${path}.answer`, '缺少必填字段 "answer"。')
    } else if (type === 'single_choice') {
      answer = readString(raw.answer, `${path}.answer`, 'answer', addQuestion)
      if (
        typeof answer === 'string' &&
        optionsIsArray &&
        !optionIds.has(answer)
      ) {
        addQuestion(
          'UNKNOWN_OPTION',
          `${path}.answer`,
          `answer "${answer}" 不是本题的选项 id。`,
        )
      }
    } else if (type === 'multiple_choice') {
      if (!Array.isArray(raw.answer)) {
        addQuestion(
          'INVALID_ANSWER_TYPE',
          `${path}.answer`,
          '多选题的 "answer" 必须是选项 id 数组。',
        )
      } else {
        if (raw.answer.length === 0) {
          addQuestion('EMPTY_ANSWER', `${path}.answer`, '多选题的 "answer" 至少需要一个选项。')
        }

        const normalizedAnswer: string[] = []
        const answerSeen = new Set<string>()

        for (let answerIndex = 0; answerIndex < raw.answer.length; answerIndex += 1) {
          const answerPath = itemPath(`${path}.answer`, answerIndex)
          const rawAnswer = raw.answer[answerIndex]

          if (typeof rawAnswer !== 'string' || rawAnswer.trim() === '') {
            addQuestion('INVALID_ANSWER_TYPE', answerPath, '答案项必须是选项 id 字符串。')
            continue
          }

          normalizedAnswer.push(rawAnswer)
          if (answerSeen.has(rawAnswer)) {
            addQuestion('DUPLICATE_ANSWER', answerPath, `答案选项 "${rawAnswer}" 重复。`)
          } else {
            answerSeen.add(rawAnswer)
          }

          if (optionsIsArray && !optionIds.has(rawAnswer)) {
            addQuestion(
              'UNKNOWN_OPTION',
              answerPath,
              `答案项 "${rawAnswer}" 不是本题的选项 id。`,
            )
          }
        }

        answer = normalizedAnswer
      }
    } else if (type === 'true_false') {
      if (typeof raw.answer !== 'boolean') {
        addQuestion(
          'INVALID_ANSWER_TYPE',
          `${path}.answer`,
          '判断题的 "answer" 必须是布尔值 true 或 false。',
        )
      } else {
        answer = raw.answer
      }
    } else if (type === 'fill_blank' || type === 'short_answer') {
      answer = readString(raw.answer, `${path}.answer`, 'answer', addQuestion)
    }

    if (
      id === undefined ||
      type === undefined ||
      chapterId === undefined ||
      order === undefined ||
      stem === undefined ||
      answer === undefined
    ) {
      continue
    }

    const base = {
      id,
      chapterId,
      knowledgePointIds,
      order,
      stem,
      ...(explanation === undefined ? {} : { explanation }),
      ...(difficulty === undefined ? {} : { difficulty }),
      ...(tags === undefined ? {} : { tags }),
      ...(source === undefined ? {} : { source }),
    }

    if (
      type === 'single_choice' &&
      options !== undefined &&
      typeof answer === 'string'
    ) {
      questions.push({ ...base, type, options, answer })
    } else if (
      type === 'multiple_choice' &&
      options !== undefined &&
      Array.isArray(answer)
    ) {
      questions.push({ ...base, type, options, answer })
    } else if (type === 'true_false' && typeof answer === 'boolean') {
      questions.push({ ...base, type, answer })
    } else if (type === 'short_answer' && typeof answer === 'string') {
      questions.push({ ...base, type, answer })
    } else if (type === 'fill_blank' && typeof answer === 'string') {
      questions.push({ ...base, type, answer })
    }
  }

  return questions
}

/**
 * Strict, whole-document validation for a `practice-questions-bank` v1 or v2
 * file. v2 adds `fill_blank`; v1 remains limited to the original four types.
 * Every structural problem is reported with a JSONPath-like location; when a
 * question is involved, its id is attached as well. No partial value is
 * returned when any issue exists.
 */
export function validateBank(input: unknown): ValidationResult<Bank> {
  const errors: ValidationIssue[] = []
  const add: AddIssue = (code, path, message, questionId) => {
    errors.push(
      questionId === undefined
        ? { code, path, message }
        : { code, path, message, questionId },
    )
  }

  if (!isObject(input)) {
    add('INVALID_ROOT', '$', '题库文件的最外层必须是一个 JSON 对象。')
    return failure(errors)
  }

  let schemaVersion: BankSchemaVersion | undefined
  if (input.schemaVersion === undefined) {
    add('REQUIRED', '$.schemaVersion', '缺少必填字段 "schemaVersion"。')
  } else if (
    typeof input.schemaVersion !== 'number' ||
    !Number.isInteger(input.schemaVersion)
  ) {
    add('INVALID_SCHEMA_VERSION', '$.schemaVersion', '"schemaVersion" 必须是整数 1 或 2。')
  } else if (input.schemaVersion !== 1 && input.schemaVersion !== 2) {
    add(
      'UNSUPPORTED_SCHEMA_VERSION',
      '$.schemaVersion',
      input.schemaVersion > SUPPORTED_SCHEMA_VERSION
        ? `不支持 schemaVersion ${input.schemaVersion}；当前应用支持 1 和 2，请更新应用后重试。`
        : `不支持的 schemaVersion ${input.schemaVersion}；当前应用支持 1 和 2。`,
    )
    // A newer schema may legitimately contain new fields, so stop here rather
    // than flooding the user with misleading "unknown field" errors.
    return failure(errors)
  } else {
    schemaVersion = input.schemaVersion
  }

  checkUnknownFields(input, ROOT_FIELDS, '$', add)

  if (input.format === undefined) {
    add('REQUIRED', '$.format', '缺少必填字段 "format"。')
  } else if (input.format !== BANK_FORMAT) {
    add('INVALID_FORMAT', '$.format', `"format" 必须是 "${BANK_FORMAT}"。`)
  }

  const subject = validateSubject(input.subject, add)
  const categoryIdFirstPath = new Map<string, string>()
  const { chapters, chapterExists } = validateChapters(
    input.chapters,
    add,
    categoryIdFirstPath,
  )
  const { knowledgePoints, chapterOfKnowledgePoint } = validateKnowledgePoints(
    input.knowledgePoints,
    add,
    categoryIdFirstPath,
    chapterExists,
  )
  const questions = validateQuestions(
    input.questions,
    add,
    chapterExists,
    chapterOfKnowledgePoint,
    schemaVersion,
  )

  const updatedAt = readString(
    input.updatedAt,
    '$.updatedAt',
    'updatedAt',
    add,
    { required: false, allowBlank: true },
  )

  if (errors.length > 0) {
    return failure(errors)
  }

  if (subject === undefined || schemaVersion === undefined) {
    // Defensive fallback: schema checks above should have produced an error.
    add('INVALID_DOCUMENT', '$', '无法读取题库的必填信息。')
    return failure(errors)
  }

  return {
    ok: true,
    value: {
      format: BANK_FORMAT,
      schemaVersion,
      subject,
      chapters,
      knowledgePoints,
      questions,
      ...(updatedAt === undefined ? {} : { updatedAt }),
    },
  }
}
