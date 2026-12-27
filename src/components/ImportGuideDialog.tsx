import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import demoBankV2 from '../../docs/examples/demo-bank-v2.json'
import { buildImportGuidePrompt } from '../data/importGuidePrompt'

const DEMO_BANK_JSON = JSON.stringify(demoBankV2, null, 2)
const DEMO_BANK_HREF = `data:application/json;charset=utf-8,${encodeURIComponent(DEMO_BANK_JSON)}`

interface ImportGuideDialogProps {
  onClose: () => void
}

export function ImportGuideDialog({ onClose }: ImportGuideDialogProps) {
  const dialogRef = useRef<HTMLElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [copyStatus, setCopyStatus] = useState<string | null>(null)

  async function copyGuideToClipboard(): Promise<void> {
    setCopyStatus('正在复制…')
    const text = buildImportGuidePrompt()
    try {
      if (typeof navigator.clipboard?.writeText === 'function') {
        await navigator.clipboard.writeText(text)
        setCopyStatus('已复制格式要求与示例，可直接粘贴给 AI。')
        return
      }
    } catch {
      // Fall through to the selection-based copy path.
    }
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    try {
      const copied =
        typeof document.execCommand === 'function' && document.execCommand('copy')
      if (!copied) throw new Error('Clipboard copy was not available.')
      setCopyStatus('已复制格式要求与示例，可直接粘贴给 AI。')
    } catch {
      setCopyStatus('复制失败，请手动选择要求文字复制。')
    } finally {
      textarea.remove()
    }
  }

  useEffect(() => {
    const previousFocus = document.activeElement
    dialogRef.current?.focus({ preventScroll: true })
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const backdrop = backdropRef.current
    const parent = backdrop?.parentElement
    const inerted: Element[] = []
    if (parent !== undefined && parent !== null) {
      for (const sibling of Array.from(parent.children)) {
        if (sibling !== backdrop && !sibling.hasAttribute('inert')) {
          sibling.setAttribute('inert', '')
          inerted.push(sibling)
        }
      }
    }

    return () => {
      document.body.style.overflow = previousOverflow
      for (const element of inerted) element.removeAttribute('inert')
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  function handleDialogKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key !== 'Tab' || dialogRef.current === null) return
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], summary, input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    )
    if (focusable.length === 0) return
    const first = focusable[0]!
    const last = focusable[focusable.length - 1]!
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      ref={backdropRef}
      className="settings-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={dialogRef}
        className="settings-dialog import-guide-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="settings-dialog__header">
          <div>
            <p className="kicker">IMPORT GUIDE / 导入格式说明</p>
            <h2 id={titleId}>题库 JSON 格式要求</h2>
            <p className="settings-dialog__lede">
              首页的“题库 JSON 文件”只接收符合 <code>practice-questions-bank</code> v1 / v2
              的规范化 JSON。一个文件描述一个科目，不是任意文本、Word 或 PDF；格式不符会整份拒绝。
            </p>
          </div>
          <div className="guide-header-actions">
            <button
              type="button"
              className="small-button small-button--primary"
              onClick={() => void copyGuideToClipboard()}
            >
              复制格式要求（给 AI）
            </button>
            <button type="button" className="small-button" onClick={onClose}>
              关闭说明
            </button>
          </div>
        </header>

        {copyStatus !== null ? (
          <p className="guide-copy-status" role="status">
            {copyStatus}
          </p>
        ) : null}

        <section className="guide-section">
          <h3>1. 文件与顶层结构</h3>
          <ul>
            <li>
              文件扩展名为 <code>.json</code>，使用 UTF-8 编码（允许开头带 UTF-8 BOM）；必须是标准
              JSON，不支持注释和尾随逗号。
            </li>
            <li>
              顶层必填：<code>format</code> 固定为 <code>"practice-questions-bank"</code>；
              <code>schemaVersion</code> 必须是整数 <code>1</code> 或 <code>2</code>：v1
              只支持原来的四种题型；v2 新增 <code>fill_blank</code>（填空题）。还要有{' '}
              <code>subject</code>、至少 1 项的 <code>chapters</code>、至少 1 道的{' '}
              <code>questions</code>。
            </li>
            <li>
              <code>knowledgePoints</code>、<code>updatedAt</code> 可选。所有未知字段都会报错，例如
              把 <code>answer</code> 拼错不会静默忽略。
            </li>
            <li>
              所有 <code>id</code> 都要匹配 <code>^[A-Za-z0-9][A-Za-z0-9_-]*$</code>
              （字母或数字开头，只能包含字母、数字、下划线和连字符）。题目 id 是永久身份，更新题库时请沿用。
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>2. 科目、章节与知识点</h3>
          <ul>
            <li>
              <code>subject</code>：必填 <code>id</code>、<code>name</code>，可选{' '}
              <code>description</code>。同一个 <code>subject.id</code> 再次导入会被当作同科更新，先让你确认再替换。
            </li>
            <li>
              <code>chapters[]</code>：每项必填 <code>id</code>、<code>name</code>、<code>order</code>
              （非负整数）；至少 1 个章节。
            </li>
            <li>
              <code>knowledgePoints[]</code>：每项必填 <code>id</code>、<code>name</code>、
              <code>chapterId</code>、<code>order</code>；可以为空或省略。
            </li>
            <li>
              各数组内部 id 不能重复；章节 id 和知识点 id 共用同一个分类 id
              空间，彼此也不能重复。题目只能引用已经存在的章节 / 知识点，且知识点必须属于该题的章节。
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>3. 题目字段与五种题型</h3>
          <p className="guide-paragraph">
            所有题目必填：<code>id</code>、<code>type</code>、<code>chapterId</code>、
            <code>order</code>（非负整数）、<code>stem</code>（非空题干）、<code>answer</code>。
            可选：<code>knowledgePointIds</code>（字符串数组）、<code>explanation</code>（解析）、
            <code>difficulty</code>（1–5 的整数）、<code>tags</code>（字符串数组）、
            <code>source</code>（来源说明）。
          </p>
          <p className="import-guide-scroll-hint">表格较宽，手机上可左右滑动查看。</p>
          <div
            className="import-guide-table-wrap"
            role="region"
            aria-label="五种题型字段表（可横向滚动）"
            tabIndex={0}
          >
            <table className="import-guide-table">
              <thead>
                <tr>
                  <th scope="col">type</th>
                  <th scope="col">还需要什么</th>
                  <th scope="col">answer 怎么写</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row"><code>single_choice</code><br />单选题</th>
                  <td>
                    <code>options</code> 至少 2 项，每项 <code>{'{ id, text }'}</code>
                  </td>
                  <td>一个选项 id 字符串，例如 <code>"A"</code></td>
                </tr>
                <tr>
                  <th scope="row"><code>multiple_choice</code><br />多选题</th>
                  <td><code>options</code> 至少 2 项，每项 <code>{'{ id, text }'}</code></td>
                  <td>非空、无重复的选项 id 数组，例如 <code>["A", "C"]</code></td>
                </tr>
                <tr>
                  <th scope="row"><code>true_false</code><br />判断题</th>
                  <td>不能带 <code>options</code> 字段</td>
                  <td>布尔值：<code>true</code> 为正确，<code>false</code> 为错误</td>
                </tr>
                <tr>
                  <th scope="row"><code>fill_blank</code><br />填空题</th>
                  <td>
                    不能带 <code>options</code> 字段；题库包需使用
                    <code>schemaVersion 2</code>
                  </td>
                  <td>非空参考答案字符串；不自动评分，提交后自评</td>
                </tr>
                <tr>
                  <th scope="row"><code>short_answer</code><br />简答题</th>
                  <td>不能带 <code>options</code> 字段</td>
                  <td>非空参考答案字符串；不自动评分，提交后自评</td>
                </tr>
              </tbody>
            </table>
          </div>
          <ul>
            <li>
              选择题的选项 id 在本题内不能重复，推荐使用 <code>A</code>、<code>B</code>、
              <code>C</code>、<code>D</code>。选项文字和题干不能为空。
            </li>
            <li>
              题干、选项、答案和解析按文本处理；当前界面不会执行 HTML / 脚本，也不支持图片、音频或 LaTeX
              渲染。请写普通文字，不要把整页扫描件或大段原文塞进 <code>source</code>。
            </li>
          </ul>
        </section>

        <section className="guide-section">
          <h3>4. 导入失败时怎么看</h3>
          <p className="guide-paragraph">
            只要有任意一项不符合要求，整份文件都不会写入。失败报告会给出以 <code>$</code>{' '}
            开头的字段路径（例如 <code>$.questions[0].answer</code>）、涉及题目的 id 和原因；按提示修正后再重新选择文件即可。
          </p>
        </section>

        <section className="guide-section">
          <h3>示例与下载</h3>
          <p className="guide-paragraph">
            下面的 v2 示例包含五种题型各 1 道，是一份可以通过校验的完整文件。也可以直接下载后改成自己的题库。
          </p>
          <div className="guide-actions">
            <a
              className="secondary-button"
              href={DEMO_BANK_HREF}
              download="demo-bank-v2.json"
            >
              下载示例题库 JSON
            </a>
          </div>
          <details className="guide-example">
            <summary>查看示例 JSON</summary>
            <pre className="import-guide-code">{DEMO_BANK_JSON}</pre>
          </details>
        </section>

        <p className="settings-dialog__foot">
          本页是导入所需核心要求的速查版；完整的数据契约见项目文档 docs/DATA_SCHEMA.md。
          应用支持 schemaVersion 1 和 2；v1 文件仍可导入，但填空题必须使用 schemaVersion 2；
          更高版本会提示更新应用。
        </p>
      </section>
    </div>
  )
}
