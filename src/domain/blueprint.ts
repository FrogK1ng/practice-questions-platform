import {
  QUESTION_TYPES,
  isQuestionType,
  type Bank,
  type QuestionType,
} from './bank'
import { decodeUtf8Bytes, parseJsonDocument } from './jsonInput'
import type { ValidationIssue, ValidationResult } from './validateBank'

export const PAPER_BLUEPRINT_SCHEMA_VERSION = 1 as const

export const PAPER_SECTION_ORDERS = ['sequential', 'reverse', 'random'] as const
export type PaperSectionOrder = (typeof PAPER_SECTION_ORDERS)[number]

export interface PaperDifficultyFilter {
  min: number
  max: number
}

export interface PaperSectionFilters {
  chapterIds?: string[]
  knowledgePointIds?: string[]
  difficulty?: PaperDifficultyFilter
}

export interface PaperBlueprintSection {
  id: string
  name: string
  type: QuestionType
  filters: PaperSectionFilters
  count: number
  pointsPerQuestion: number
  order: PaperSectionOrder
}

/**
 * Portable v1 paper blueprint. It only contains selection rules; question
 * bodies, answers and totals never belong in this contract.
 */
export interface PaperBlueprint {
  schemaVersion: typeof PAPER_BLUEPRINT_SCHEMA_VERSION
  title: string
  bankId: string
  timeLimitMinutes?: number
  seed?: number
  /** Shuffle the display order of single-choice / multiple-choice options. */
  shuffleOptions?: boolean
  sections: PaperBlueprintSection[]
}

type JsonObject = Record<string, unknown>
type AddIssue = (
  code: string,
  path: string,
  message: string,
  sectionId?: string,
) => void

const ROOT_FIELDS = new Set([
  'schemaVersion',
  'title',
  'bankId',
  'timeLimitMinutes',
  'seed',
  'shuffleOptions',
  'sections',
])
const SECTION_FIELDS = new Set([
  'id',
  'name',
  'type',
  'filters',
  'count',
  'pointsPerQuestion',
  'order',
])
const FILTER_FIELDS = new Set(['chapterIds', 'knowledgePointIds', 'difficulty'])
const DIFFICULTY_FIELDS = new Set(['min', 'max'])
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const SIMPLE_KEY_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function childPath(parent: string, key: string): string {
  return SIMPLE_KEY_PATTERN.test(key)
    ? `${parent}.${key}`
    : `${parent}[${JSON.stringify(key)}]`
}

function checkUnknownFields(
  value: JsonObject,
  allowed: Set<string>,
  path: string,
  add: AddIssue,
  sectionId?: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      add(
        'UNKNOWN_FIELD',
        childPath(path, key),
        `未知字段 "${key}"；蓝图中不能包含题目正文、答案、题目 id 列表或总分类字段。`,
        sectionId,
      )
    }
  }
}

function readRequiredString(
  value: unknown,
  path: string,
  label: string,
  add: AddIssue,
  sectionId?: string,
): string | undefined {
  if (value === undefined) {
    add('REQUIRED', path, `缺少必填字段 "${label}"。`, sectionId)
    return undefined
  }
  if (typeof value !== 'string') {
    add('INVALID_TYPE', path, `"${label}" 必须是字符串。`, sectionId)
    return undefined
  }
  if (value.trim() === '') {
    add('EMPTY_VALUE', path, `"${label}" 不能为空。`, sectionId)
    return undefined
  }
  return value
}

function readRequiredId(
  value: unknown,
  path: string,
  label: string,
  add: AddIssue,
  sectionId?: string,
): string | undefined {
  const id = readRequiredString(value, path, label, add, sectionId)
  if (id === undefined) return undefined
  if (!ID_PATTERN.test(id)) {
    add(
      'INVALID_ID',
      path,
      `"${label}" 必须以字母或数字开头，只能包含字母、数字、连字符和下划线。`,
      sectionId,
    )
    return undefined
  }
  return id
}

function readOptionalIdArray(
  value: unknown,
  path: string,
  label: string,
  add: AddIssue,
  sectionId: string | undefined,
): string[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) {
    add('INVALID_TYPE', path, `"${label}" 必须是字符串数组。`, sectionId)
    return undefined
  }
  const ids: string[] = []
  let valid = true
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index]
    if (typeof item !== 'string' || item.trim() === '') {
      add('INVALID_TYPE', `${path}[${index}]`, `"${label}" 的每一项都必须是非空字符串。`, sectionId)
      valid = false
    } else if (!ID_PATTERN.test(item)) {
      add('INVALID_ID', `${path}[${index}]`, `"${label}" 中的 "${item}" 不是有效的 id。`, sectionId)
      valid = false
    } else {
      ids.push(item)
    }
  }
  return valid ? ids : undefined
}

function readDifficulty(
  value: unknown,
  path: string,
  add: AddIssue,
  sectionId: string | undefined,
): PaperDifficultyFilter | undefined {
  if (value === undefined) return undefined
  if (!isObject(value)) {
    add('INVALID_TYPE', path, '"difficulty" 必须是包含 min 和 max 的对象。', sectionId)
    return undefined
  }
  checkUnknownFields(value, DIFFICULTY_FIELDS, path, add, sectionId)
  let valid = true
  const boundaries: number[] = []
  for (const [field, fallback] of [
    ['min', 1],
    ['max', 5],
  ] as const) {
    const boundary = value[field]
    if (boundary === undefined) {
      add('REQUIRED', `${path}.${field}`, `"difficulty.${field}" 为必填字段。`, sectionId)
      valid = false
    } else if (
      typeof boundary !== 'number' ||
      !Number.isSafeInteger(boundary) ||
      boundary < 1 ||
      boundary > 5
    ) {
      add('INVALID_RANGE', `${path}.${field}`, `"difficulty.${field}" 必须是 1–5 的整数。`, sectionId)
      valid = false
      boundaries.push(fallback)
    } else {
      boundaries.push(boundary)
    }
  }
  if (!valid) return undefined
  const [min, max] = boundaries
  if (min === undefined || max === undefined || min > max) {
    add('INVALID_RANGE', path, '“difficulty.min” 不能大于 “difficulty.max”。', sectionId)
    return undefined
  }
  return { min, max }
}

function readFilters(
  value: unknown,
  path: string,
  add: AddIssue,
  sectionId: string | undefined,
): PaperSectionFilters | undefined {
  if (value === undefined) {
    add('REQUIRED', path, '缺少必填字段 "filters"；全类型请使用空对象 {}。', sectionId)
    return undefined
  }
  if (!isObject(value)) {
    add('INVALID_TYPE', path, '"filters" 必须是对象。', sectionId)
    return undefined
  }
  checkUnknownFields(value, FILTER_FIELDS, path, add, sectionId)
  const chapterIds = readOptionalIdArray(
    value.chapterIds,
    `${path}.chapterIds`,
    'chapterIds',
    add,
    sectionId,
  )
  const knowledgePointIds = readOptionalIdArray(
    value.knowledgePointIds,
    `${path}.knowledgePointIds`,
    'knowledgePointIds',
    add,
    sectionId,
  )
  const difficulty = readDifficulty(value.difficulty, `${path}.difficulty`, add, sectionId)
  const filters: PaperSectionFilters = {}
  if (chapterIds !== undefined) filters.chapterIds = chapterIds
  if (knowledgePointIds !== undefined) filters.knowledgePointIds = knowledgePointIds
  if (difficulty !== undefined) filters.difficulty = difficulty
  return filters
}

function validateSection(
  value: unknown,
  index: number,
  seenIds: Set<string>,
  add: AddIssue,
): PaperBlueprintSection | undefined {
  const path = `$.sections[${index}]`
  if (!isObject(value)) {
    add('INVALID_TYPE', path, '每个 sections 元素都必须是对象。')
    return undefined
  }
  const id = readRequiredId(value.id, `${path}.id`, 'id', add)
  let sectionId: string | undefined = id
  if (id !== undefined) {
    if (seenIds.has(id)) {
      add('DUPLICATE_ID', `${path}.id`, `大题 id "${id}" 在蓝图中重复。`, id)
      sectionId = id
    } else {
      seenIds.add(id)
    }
  }
  checkUnknownFields(value, SECTION_FIELDS, path, add, sectionId)
  const name = readRequiredString(value.name, `${path}.name`, 'name', add, sectionId)

  let type: QuestionType = 'single_choice'
  if (value.type === undefined) {
    add('REQUIRED', `${path}.type`, '缺少必填字段 "type"。', sectionId)
  } else if (!isQuestionType(value.type)) {
    add('INVALID_TYPE', `${path}.type`, `"type" 必须是 ${QUESTION_TYPES.join(' / ')} 之一。`, sectionId)
  } else {
    type = value.type
  }

  const filters = readFilters(value.filters, `${path}.filters`, add, sectionId)
  let count = 0
  if (value.count === undefined) {
    add('REQUIRED', `${path}.count`, '缺少必填字段 "count"。', sectionId)
  } else if (
    typeof value.count !== 'number' ||
    !Number.isSafeInteger(value.count) ||
    value.count <= 0
  ) {
    add('INVALID_COUNT', `${path}.count`, '"count" 必须是正整数。', sectionId)
  } else {
    count = value.count
  }

  let pointsPerQuestion = 0
  if (value.pointsPerQuestion === undefined) {
    add('REQUIRED', `${path}.pointsPerQuestion`, '缺少必填字段 "pointsPerQuestion"。', sectionId)
  } else if (
    typeof value.pointsPerQuestion !== 'number' ||
    !Number.isFinite(value.pointsPerQuestion) ||
    value.pointsPerQuestion <= 0
  ) {
    add('INVALID_POINTS', `${path}.pointsPerQuestion`, '"pointsPerQuestion" 必须是正数。', sectionId)
  } else if (
    Math.abs(value.pointsPerQuestion * 100 - Math.round(value.pointsPerQuestion * 100)) > 1e-7
  ) {
    add('INVALID_POINTS', `${path}.pointsPerQuestion`, '"pointsPerQuestion" 最多保留两位小数。', sectionId)
  } else {
    pointsPerQuestion = value.pointsPerQuestion
  }

  let order: PaperSectionOrder = 'sequential'
  if (value.order === undefined) {
    add('REQUIRED', `${path}.order`, '缺少必填字段 "order"。', sectionId)
  } else if (
    value.order !== 'sequential' &&
    value.order !== 'reverse' &&
    value.order !== 'random'
  ) {
    add('INVALID_ORDER', `${path}.order`, '"order" 必须是 random / sequential / reverse 之一。', sectionId)
  } else {
    order = value.order
  }

  if (id === undefined || name === undefined) return undefined
  return {
    id,
    name,
    type,
    filters: filters ?? {},
    count,
    pointsPerQuestion,
    order,
  }
}

/**
 * Validate the portable paper blueprint contract. References to chapters and
 * knowledge points are checked separately against a bank of `bankId`.
 */
export function validatePaperBlueprint(value: unknown): ValidationResult<PaperBlueprint> {
  const errors: ValidationIssue[] = []
  const add: AddIssue = (code, path, message, sectionId) => {
    errors.push({
      code,
      path,
      message,
      ...(sectionId === undefined ? {} : { sectionId }),
    })
  }
  if (!isObject(value)) {
    add('INVALID_TYPE', '$', '试卷蓝图必须是 JSON 对象。')
    return { ok: false, errors }
  }
  checkUnknownFields(value, ROOT_FIELDS, '$', add)

  let versionOk = true
  if (value.schemaVersion === undefined) {
    add('REQUIRED', '$.schemaVersion', '缺少必填字段 "schemaVersion"。')
    versionOk = false
  } else if (typeof value.schemaVersion !== 'number' || !Number.isInteger(value.schemaVersion)) {
    add('INVALID_TYPE', '$.schemaVersion', '"schemaVersion" 必须是整数。')
    versionOk = false
  } else if (value.schemaVersion !== PAPER_BLUEPRINT_SCHEMA_VERSION) {
    add(
      'UNSUPPORTED_VERSION',
      '$.schemaVersion',
      `不支持蓝图版本 ${String(value.schemaVersion)}；当前应用只支持 schemaVersion ${PAPER_BLUEPRINT_SCHEMA_VERSION}，请更新应用或转换蓝图。`,
    )
    versionOk = false
  }

  const title = readRequiredString(value.title, '$.title', 'title', add)
  const bankId = readRequiredId(value.bankId, '$.bankId', 'bankId', add)

  let timeLimitMinutes: number | undefined
  if (value.timeLimitMinutes !== undefined) {
    if (
      typeof value.timeLimitMinutes !== 'number' ||
      !Number.isSafeInteger(value.timeLimitMinutes) ||
      value.timeLimitMinutes <= 0
    ) {
      add('INVALID_TIME_LIMIT', '$.timeLimitMinutes', '"timeLimitMinutes" 必须是正整数分钟。')
    } else {
      timeLimitMinutes = value.timeLimitMinutes
    }
  }

  let seed: number | undefined
  if (value.seed !== undefined) {
    if (typeof value.seed !== 'number' || !Number.isSafeInteger(value.seed)) {
      add('INVALID_SEED', '$.seed', '"seed" 必须是整数。')
    } else {
      seed = value.seed
    }
  }

  let shuffleOptions: boolean | undefined
  if (value.shuffleOptions !== undefined) {
    if (typeof value.shuffleOptions !== 'boolean') {
      add('INVALID_TYPE', '$.shuffleOptions', '"shuffleOptions" 必须是布尔值。')
    } else {
      shuffleOptions = value.shuffleOptions
    }
  }

  const sections: PaperBlueprintSection[] = []
  if (value.sections === undefined) {
    add('REQUIRED', '$.sections', '缺少必填字段 "sections"。')
  } else if (!Array.isArray(value.sections)) {
    add('INVALID_TYPE', '$.sections', '"sections" 必须是数组。')
  } else if (value.sections.length === 0) {
    add('EMPTY_ARRAY', '$.sections', '试卷蓝图至少需要一个大题。')
  } else {
    const seenIds = new Set<string>()
    for (let index = 0; index < value.sections.length; index += 1) {
      const section = validateSection(value.sections[index], index, seenIds, add)
      if (section !== undefined) sections.push(section)
    }
  }

  if (
    !versionOk ||
    errors.length > 0 ||
    title === undefined ||
    bankId === undefined ||
    sections.length === 0
  ) {
    return { ok: false, errors }
  }

  const blueprint: PaperBlueprint = {
    schemaVersion: PAPER_BLUEPRINT_SCHEMA_VERSION,
    title,
    bankId,
    sections,
  }
  if (timeLimitMinutes !== undefined) blueprint.timeLimitMinutes = timeLimitMinutes
  if (seed !== undefined) blueprint.seed = seed
  if (shuffleOptions !== undefined) blueprint.shuffleOptions = shuffleOptions
  return { ok: true, value: blueprint }
}

/**
 * Check the chapter / knowledge-point references against the selected bank.
 * An empty array or omitted array means no restriction for that dimension.
 */
export function validatePaperBlueprintReferences(
  blueprint: PaperBlueprint,
  bank: Bank,
): ValidationIssue[] {
  if (blueprint.bankId !== bank.subject.id) {
    return [
      {
        code: 'BANK_MISMATCH',
        path: '$.bankId',
        message: `蓝图指向题库 "${blueprint.bankId}"，与当前题库 "${bank.subject.id}" 不一致。`,
      },
    ]
  }
  const chapterIds = new Set(bank.chapters.map((chapter) => chapter.id))
  const knowledgePointIds = new Set(
    bank.knowledgePoints.map((knowledgePoint) => knowledgePoint.id),
  )
  const errors: ValidationIssue[] = []
  blueprint.sections.forEach((section, index) => {
    const base = `$.sections[${index}].filters`
    for (const [field, ids, known, label] of [
      ['chapterIds', section.filters.chapterIds ?? [], chapterIds, '章节'],
      [
        'knowledgePointIds',
        section.filters.knowledgePointIds ?? [],
        knowledgePointIds,
        '知识点',
      ],
    ] as const) {
      ids.forEach((id, itemIndex) => {
        if (!known.has(id)) {
          errors.push({
            code: 'UNRESOLVED_REFERENCE',
            path: `${base}.${field}[${itemIndex}]`,
            message: `${label} "${id}" 不在题库 "${bank.subject.id}" 中。`,
            sectionId: section.id,
          })
        }
      })
    }
  })
  return errors
}

export function parsePaperBlueprintText(
  text: string,
): ValidationResult<PaperBlueprint> {
  const parsed = parseJsonDocument(text)
  if (!parsed.ok) return parsed
  return validatePaperBlueprint(parsed.value)
}

export function parsePaperBlueprintBytes(
  bytes: Uint8Array,
): ValidationResult<PaperBlueprint> {
  const decoded = decodeUtf8Bytes(bytes)
  if (!decoded.ok) return decoded
  return parsePaperBlueprintText(decoded.value)
}
