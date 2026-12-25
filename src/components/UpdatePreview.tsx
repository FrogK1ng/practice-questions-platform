import {
  QUESTION_TYPE_LABELS,
  type Bank,
} from '../domain/bank'
import type { BankDiff } from '../domain/bankDiff'
import type { StoredBank } from '../storage/bankRepository'

interface UpdatePreviewProps {
  fileName: string
  nextBank: Bank
  existingRecord: StoredBank
  diff: BankDiff
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function UpdatePreview({
  fileName,
  nextBank,
  existingRecord,
  diff,
  busy,
  onConfirm,
  onCancel,
}: UpdatePreviewProps) {
  const hasQuestionLevelDifference =
    diff.added > 0 || diff.removed > 0 || diff.modified > 0

  return (
    <section
      className="result-panel result-panel--confirm"
      aria-labelledby="update-title"
    >
      <div className="result-head">
        <div>
          <p className="kicker kicker--confirm">需要确认 / 同科目更新</p>
          <h2 id="update-title">本地已有「{existingRecord.bank.subject.name}」</h2>
        </div>
        <span className="file-chip">{fileName}</span>
      </div>

      <p className="result-lede">
        新文件对应同一个科目 <code>{nextBank.subject.id}</code>。请先核对变化；确认前不会改动现有题库。
      </p>

      <div className="name-compare" aria-label="科目名对比">
        <div>
          <span>当前科目名</span>
          <strong>{existingRecord.bank.subject.name}</strong>
        </div>
        <span className="name-compare__arrow" aria-hidden="true">
          →
        </span>
        <div>
          <span>新文件中的科目名</span>
          <strong>{nextBank.subject.name}</strong>
        </div>
      </div>

      <p className="diff-summary">
        题目变化：新增 <strong>{diff.added}</strong> 道，删除{' '}
        <strong>{diff.removed}</strong> 道，修改{' '}
        <strong>{diff.modified}</strong> 道，未变 {diff.unchanged} 道。
      </p>

      {!hasQuestionLevelDifference && diff.hasAnyChange ? (
        <p className="diff-note">
          科目信息、章节或题目顺序也有变化；确认后将以新文件为准。
        </p>
      ) : null}

      {!diff.hasAnyChange ? (
        <p className="diff-note">新文件与本地题库内容一致，仍不会自动替换。</p>
      ) : null}

      <div className="table-scroll">
        <table className="type-compare">
          <caption>各题型题量对比</caption>
          <thead>
            <tr>
              <th scope="col">题型</th>
              <th scope="col">当前</th>
              <th scope="col">新文件</th>
            </tr>
          </thead>
          <tbody>
            {diff.byType.map((change) => (
              <tr key={change.type}>
                <th scope="row">{QUESTION_TYPE_LABELS[change.type]}</th>
                <td>{change.before}</td>
                <td className={change.before !== change.after ? 'is-changed' : undefined}>
                  {change.after}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="action-row">
        <button
          type="button"
          className="primary-button"
          onClick={onConfirm}
          disabled={busy}
        >
          {busy ? '正在保存…' : '确认替换题库'}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={onCancel}
          disabled={busy}
        >
          取消
        </button>
      </div>
      <p className="field-hint">
        只有确认后才会替换本地题库副本；取消则保持原题库不变。
      </p>
    </section>
  )
}
