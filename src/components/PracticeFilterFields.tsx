import {
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  type Bank,
  type QuestionType,
} from '../domain/bank'
import type {
  FilterCounts,
  KnowledgePointGroup,
  PracticeFilters,
} from '../domain/practice'

interface PracticeFilterFieldsProps {
  bank: Bank
  filters: PracticeFilters
  counts: FilterCounts
  knowledgePointGroups: KnowledgePointGroup[]
  onToggleType: (type: QuestionType) => void
  onToggleChapter: (chapterId: string) => void
  onToggleKnowledgePoint: (knowledgePointId: string) => void
}

/**
 * Shared fieldsets for choosing a practice range. The parent owns selections
 * and facet counts so PracticeSetup and WrongBookScreen stay consistent.
 */
export function PracticeFilterFields({
  bank,
  filters,
  counts,
  knowledgePointGroups,
  onToggleType,
  onToggleChapter,
  onToggleKnowledgePoint,
}: PracticeFilterFieldsProps) {
  return (
    <>
      <fieldset className="filter-group">
        <legend>
          <span>题型</span>
          <small>可多选 · 不选为全部</small>
        </legend>
        <div className="choice-grid choice-grid--types">
          {QUESTION_TYPES.map((type) => (
            <label className="filter-option" key={type}>
              <input
                type="checkbox"
                checked={filters.types.includes(type)}
                onChange={() => onToggleType(type)}
              />
              <span className="filter-option__label">{QUESTION_TYPE_LABELS[type]}</span>
              <span className="filter-option__count">{counts.byType[type]} 道</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="filter-group">
        <legend>
          <span>章节</span>
          <small>可多选 · 不选为全部</small>
        </legend>
        <div className="choice-grid choice-grid--two">
          {bank.chapters.map((chapter) => (
            <label className="filter-option" key={chapter.id}>
              <input
                type="checkbox"
                checked={filters.chapterIds.includes(chapter.id)}
                onChange={() => onToggleChapter(chapter.id)}
              />
              <span className="filter-option__label">{chapter.name}</span>
              <span className="filter-option__count">
                {counts.byChapter[chapter.id] ?? 0} 道
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="filter-group">
        <legend>
          <span>知识点</span>
          <small>可多选 · 不选为全部</small>
        </legend>
        {knowledgePointGroups.length === 0 ? (
          <p className="field-hint filter-empty">
            {bank.knowledgePoints.length === 0
              ? '本题库暂无知识点数据；仍可按题型和章节选择范围。'
              : '当前章节下没有可选知识点。'}
          </p>
        ) : (
          <div className="kp-groups">
            {knowledgePointGroups.map((group) => (
              <div className="kp-group" key={group.chapterId}>
                <p className="kp-group__title">{group.chapterName}</p>
                <div className="choice-grid choice-grid--two">
                  {group.knowledgePoints.map((knowledgePoint) => (
                    <label className="filter-option" key={knowledgePoint.id}>
                      <input
                        type="checkbox"
                        checked={filters.knowledgePointIds.includes(knowledgePoint.id)}
                        onChange={() => onToggleKnowledgePoint(knowledgePoint.id)}
                      />
                      <span className="filter-option__label">{knowledgePoint.name}</span>
                      <span className="filter-option__count">
                        {counts.byKnowledgePoint[knowledgePoint.id] ?? 0} 道
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </fieldset>
    </>
  )
}
