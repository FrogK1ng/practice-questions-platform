import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import demoPaper from '../../docs/examples/demo-paper.json'
import { cloneDemoBank } from '../test/demoFixture'
import { validatePaperBlueprint, type PaperBlueprint } from '../domain/blueprint'
import {
  assessPaperShortAnswer,
  generatePaperExam,
  submitPaperExam,
  type PaperExam,
} from '../domain/paper'
import { validateBank } from '../domain/validateBank'
import { BANK_DB_NAME } from './bankRepository'
import { listLearningRecords } from './practiceRepository'
import { listQuestionMarks } from './questionMarkRepository'
import {
  PAPER_RECORD_SCHEMA_VERSION,
  deletePaperBlueprint,
  deletePaperExam,
  listPaperBlueprints,
  listPaperExams,
  savePaperBlueprint,
  savePaperExam,
  savePaperExamSelfAssessment,
  saveSubmittedPaperExam,
} from './paperRepository'

const NOW = '2026-12-25T15:00:00.000Z'

function demoBank() {
  const result = validateBank(cloneDemoBank())
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function demoBlueprint(): PaperBlueprint {
  const result = validatePaperBlueprint(structuredClone(demoPaper))
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}

function generatedExam(overrides: Partial<PaperExam> = {}): PaperExam {
  const result = generatePaperExam(demoBlueprint(), demoBank(), {
    examId: 'exam-1',
    now: NOW,
  })
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return { ...result.value, ...overrides }
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(BANK_DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Database deletion was blocked.'))
  })
}

describe('paper repository', () => {
  beforeEach(async () => {
    await deleteDatabase()
  })

  afterAll(async () => {
    await deleteDatabase()
  })

  it('saves, lists newest-first and deletes paper blueprints', async () => {
    const blueprint = demoBlueprint()
    expect(await listPaperBlueprints()).toEqual([])
    const first = await savePaperBlueprint(blueprint, 'import', {
      localId: 'blueprint-first',
      savedAt: '2026-12-25T15:00:01.000Z',
    })
    const second = await savePaperBlueprint(blueprint, 'quick', {
      localId: 'blueprint-second',
      savedAt: '2026-12-25T15:00:02.000Z',
    })
    expect(second.origin).toBe('quick')
    expect(first).toMatchObject({
      storageVersion: PAPER_RECORD_SCHEMA_VERSION,
      localId: 'blueprint-first',
      origin: 'import',
      savedAt: '2026-12-25T15:00:01.000Z',
      blueprint,
    })
    expect((await listPaperBlueprints()).map((record) => record.localId)).toEqual([
      'blueprint-second',
      'blueprint-first',
    ])
    await deletePaperBlueprint('blueprint-second')
    expect((await listPaperBlueprints()).map((record) => record.localId)).toEqual([
      'blueprint-first',
    ])
  })

  it('saves, updates, lists and deletes the current exam', async () => {
    expect(await listPaperExams()).toEqual([])
    const exam = generatedExam()
    await savePaperExam(exam)
    expect(await listPaperExams()).toEqual([exam])

    const moved: PaperExam = {
      ...exam,
      currentIndex: 2,
      updatedAt: '2026-12-25T15:01:00.000Z',
      answers: {
        'demo-ch01-001': { response: 'A', savedAt: '2026-12-25T15:01:00.000Z' },
      },
    }
    await savePaperExam(moved)
    expect(await listPaperExams()).toEqual([moved])
    await deletePaperExam('demo-software-testing')
    expect(await listPaperExams()).toEqual([])
  })

  it('keeps draft exam answers out of learning records until submission commits', async () => {
    const bank = demoBank()
    let exam = generatedExam()
    exam = {
      ...exam,
      answers: {
        'demo-ch01-001': { response: 'B', savedAt: '2026-12-25T15:01:00.000Z' },
        'demo-ch01-002': { response: false, savedAt: '2026-12-25T15:01:01.000Z' },
        'demo-ch02-001': { response: ['A', 'B'], savedAt: '2026-12-25T15:01:02.000Z' },
        'demo-ch02-002': {
          response: '我的简答题作答',
          savedAt: '2026-12-25T15:01:03.000Z',
        },
      },
    }
    await savePaperExam(exam)
    expect(await listLearningRecords()).toEqual([])
    expect(await listQuestionMarks()).toEqual([])

    const submitted = submitPaperExam(exam, bank, '2026-12-25T15:02:00.000Z')
    await saveSubmittedPaperExam(submitted.exam, submitted.outcomes)
    expect((await listPaperExams())[0]?.submittedAt).toBe(
      '2026-12-25T15:02:00.000Z',
    )
    let records = await listLearningRecords()
    expect(records).toHaveLength(3)
    let marks = await listQuestionMarks()
    expect(marks.map((mark) => mark.questionId)).toEqual([
      'demo-ch01-001',
      'demo-ch01-002',
      'demo-ch02-001',
    ])
    expect(marks.every((mark) => mark.done && mark.source === 'auto')).toBe(true)
    expect(
      records.map((record) => ({
        questionId: record.questionId,
        inWrongBook: record.inWrongBook,
        wrongCount: record.wrongCount,
        lastOutcome: record.lastOutcome,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          questionId: 'demo-ch01-001',
          inWrongBook: true,
          wrongCount: 1,
          lastOutcome: 'incorrect',
        },
        {
          questionId: 'demo-ch01-002',
          inWrongBook: false,
          wrongCount: 0,
          lastOutcome: 'correct',
        },
        {
          questionId: 'demo-ch02-001',
          inWrongBook: true,
          wrongCount: 1,
          lastOutcome: 'incorrect',
        },
      ]),
    )

    await expect(
      saveSubmittedPaperExam(submitted.exam, submitted.outcomes),
    ).rejects.toThrow('已经交卷')
    records = await listLearningRecords()
    expect(
      records.find((record) => record.questionId === 'demo-ch01-001')?.wrongCount,
    ).toBe(1)

    const assessed = assessPaperShortAnswer(
      submitted.exam,
      bank,
      'demo-ch02-002',
      'fuzzy',
      '2026-12-25T15:03:00.000Z',
    )
    await savePaperExamSelfAssessment(assessed.exam, assessed.outcome)
    expect(
      (await listPaperExams())[0]?.answers['demo-ch02-002']?.selfAssessment,
    ).toBe('fuzzy')
    records = await listLearningRecords()
    expect(
      records.find((record) => record.questionId === 'demo-ch02-002'),
    ).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'fuzzy',
    })
    marks = await listQuestionMarks()
    expect(marks.map((mark) => mark.questionId)).toEqual([
      'demo-ch01-001',
      'demo-ch01-002',
      'demo-ch02-001',
      'demo-ch02-002',
    ])

    const corrected = assessPaperShortAnswer(
      assessed.exam,
      bank,
      'demo-ch02-002',
      'known',
      '2026-12-25T15:04:00.000Z',
    )
    await savePaperExamSelfAssessment(corrected.exam, corrected.outcome)
    expect((await listPaperExams())[0]?.answers['demo-ch02-002']).toMatchObject({
      selfAssessment: 'known',
      assessedAt: '2026-12-25T15:04:00.000Z',
    })
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({
      inWrongBook: false,
      wrongCount: 0,
      lastOutcome: 'known',
    })

    const uncertainAgain = assessPaperShortAnswer(
      corrected.exam,
      bank,
      'demo-ch02-002',
      'unknown',
      '2026-12-25T15:05:00.000Z',
    )
    await savePaperExamSelfAssessment(uncertainAgain.exam, uncertainAgain.outcome)
    const fuzzyAgain = assessPaperShortAnswer(
      uncertainAgain.exam,
      bank,
      'demo-ch02-002',
      'fuzzy',
      '2026-12-25T15:06:00.000Z',
    )
    await savePaperExamSelfAssessment(fuzzyAgain.exam, fuzzyAgain.outcome)
    expect(
      (await listLearningRecords()).find(
        (record) => record.questionId === 'demo-ch02-002',
      ),
    ).toMatchObject({
      inWrongBook: true,
      wrongCount: 1,
      lastOutcome: 'fuzzy',
    })
    expect((await listLearningRecords()).length).toBe(4)
  })

  it('refuses to submit a different/replaced exam or save pre-submit self-assessment', async () => {
    const bank = demoBank()
    const exam = generatedExam()
    await savePaperExam(exam)
    const prepared = submitPaperExam(exam, bank, '2026-12-25T15:02:00.000Z')
    const replacement: PaperExam = {
      ...generatedExam(),
      examId: 'exam-2',
      createdAt: '2026-12-25T15:05:00.000Z',
      updatedAt: '2026-12-25T15:05:00.000Z',
    }
    await savePaperExam(replacement)
    await expect(
      saveSubmittedPaperExam(prepared.exam, prepared.outcomes),
    ).rejects.toThrow('已变化')
    expect(await listLearningRecords()).toEqual([])
    expect((await listPaperExams())[0]?.submittedAt).toBeUndefined()

    await savePaperExam(exam)
    const withAnswer: PaperExam = {
      ...exam,
      answers: {
        'demo-ch02-002': { response: '作答', savedAt: '2026-12-25T15:01:00.000Z' },
      },
    }
    await savePaperExam(withAnswer)
    const assessedBeforeSubmit: PaperExam = {
      ...withAnswer,
      answers: {
        ...withAnswer.answers,
        'demo-ch02-002': {
          response: '作答',
          savedAt: '2026-12-25T15:01:00.000Z',
          selfAssessment: 'known',
          assessedAt: NOW,
        },
      },
    }
    await expect(
      savePaperExamSelfAssessment(assessedBeforeSubmit, {
        questionId: 'demo-ch02-002',
        outcome: 'known',
        answeredAt: '2026-12-25T15:01:00.000Z',
      }),
    ).rejects.toThrow('交卷后')
  })
})
