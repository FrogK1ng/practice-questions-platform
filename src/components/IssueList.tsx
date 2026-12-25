import type { ValidationIssue } from '../domain/validateBank'

interface IssueListProps {
  issues: ValidationIssue[]
}

export function IssueList({ issues }: IssueListProps) {
  return (
    <ol className="issue-list" aria-label="校验问题列表">
      {issues.map((issue, index) => (
        <li key={`${index}-${issue.code}-${issue.path}`} className="issue">
          <div className="issue__meta">
            <code className="issue__path">{issue.path}</code>
            {issue.questionId ? (
              <span className="issue__question">
                题目 <code>{issue.questionId}</code>
              </span>
            ) : null}
            {issue.sectionId ? (
              <span className="issue__question">
                大题 <code>{issue.sectionId}</code>
              </span>
            ) : null}
            {issue.line !== undefined && issue.column !== undefined ? (
              <span>
                第 {issue.line} 行，第 {issue.column} 列
              </span>
            ) : null}
          </div>
          <p>{issue.message}</p>
        </li>
      ))}
    </ol>
  )
}
