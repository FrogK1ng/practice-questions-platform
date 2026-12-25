import { useId } from 'react'
import {
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  summarizeBank,
} from '../domain/bank'
import type { StoredBank } from '../storage/bankRepository'

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function formatImportedAt(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : DATE_TIME_FORMATTER.format(date)
}

interface BankSummaryCardProps {
  record: StoredBank
  variant?: 'detailed' | 'compact'
  badge?: string
}

export function BankSummaryCard({
  record,
  variant = 'detailed',
  badge,
}: BankSummaryCardProps) {
  const headingId = useId()
  const summary = summarizeBank(record.bank)

  return (
    <article
      className={`bank-card bank-card--${variant}`}
      aria-labelledby={headingId}
    >
      <header className="bank-card__header">
        <div className="bank-card__identity">
          <h3 id={headingId}>{record.bank.subject.name}</h3>
          <p className="bank-card__subject-id">
            <code>{record.bank.subject.id}</code>
          </p>
          {variant === 'detailed' && record.bank.subject.description ? (
            <p className="bank-card__description">
              {record.bank.subject.description}
            </p>
          ) : null}
        </div>
        {badge ? <span className="bank-card__badge">{badge}</span> : null}
      </header>

      <dl className="bank-meta" aria-label="题库统计">
        <div>
          <dt>章节</dt>
          <dd>{summary.chapterCount}</dd>
        </div>
        <div>
          <dt>知识点</dt>
          <dd>{summary.knowledgePointCount}</dd>
        </div>
        <div>
          <dt>题目</dt>
          <dd>{summary.questionCount}</dd>
        </div>
      </dl>

      <dl className="type-grid" aria-label="各题型题量">
        {QUESTION_TYPES.map((type) => (
          <div key={type} data-type={type}>
            <dt>{QUESTION_TYPE_LABELS[type]}</dt>
            <dd>
              {summary.byType[type]}
              <span>道</span>
            </dd>
          </div>
        ))}
      </dl>

      {variant === 'detailed' && record.bank.updatedAt ? (
        <p className="bank-card__updated">
          题库标注的更新日期：{record.bank.updatedAt}
        </p>
      ) : null}

      <p className="bank-card__origin">
        导入于{' '}
        <time dateTime={record.importedAt}>
          {formatImportedAt(record.importedAt)}
        </time>{' '}
        · 来源 <span>{record.sourceFileName}</span>
      </p>
    </article>
  )
}
