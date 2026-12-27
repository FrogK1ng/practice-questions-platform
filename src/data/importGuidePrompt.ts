import demoBankV2 from '../../docs/examples/demo-bank-v2.json'

const EXAMPLE_JSON = JSON.stringify(demoBankV2, null, 2)

/**
 * Self-contained prompt for pasting into an AI assistant. It mirrors the
 * in-app guide and carries the full v2 example so the response can be imported
 * without a second download. Keep this in sync with DATA_SCHEMA.md.
 */
export function buildImportGuidePrompt(): string {
  return [
    '你是一名题库数据整理助手。请按下面的格式要求，把我提供的题目整理为一个可直接导入“刷题平台”的单个 JSON 文件。只输出 JSON 对象本身，不要 Markdown 代码围栏、注释或额外解释；如果我提供的题目信息不足，请先询问我，不要编造题目、选项或答案。',
    '',
    '# 刷题平台题库 JSON 格式要求',
    '',
    '## 1. 文件与顶层结构',
    '- 文件扩展名 .json，使用 UTF-8 编码（允许开头有 UTF-8 BOM）；必须是标准 JSON，不支持注释和尾随逗号。',
    '- 顶层必填：format 固定为 "practice-questions-bank"；schemaVersion 为整数 2（v1 只允许原来的四种题型，不支持 fill_blank）；subject；至少 1 项的 chapters；至少 1 道的 questions。',
    '- 顶层可选：knowledgePoints（数组，可省略或 []）、updatedAt（字符串，建议 YYYY-MM-DD）。',
    '- 所有未知字段都会被校验拒绝，不要添加多余字段，也不要用注释。',
    '',
    '## 2. 科目、章节、知识点',
    '- subject：必填 id、name，可选 description。一个文件只描述一个科目；同一个 subject.id 再次导入会被当作更新。',
    '- chapters[]：每项必填 id、name、order（非负整数）；至少 1 个章节。',
    '- knowledgePoints[]：每项必填 id、name、chapterId、order（非负整数）；可省略。',
    '- 所有 id 必须匹配 ^[A-Za-z0-9][A-Za-z0-9_-]*$（字母或数字开头，只能含字母、数字、下划线、连字符）。各数组内部 id 不可重复，章节 id 与知识点 id 不能重名；题目引用知识点时，该知识点必须属于题目自己的 chapterId。',
    '- id 是永久身份：更新已有题库时请沿用原来的题目 id，不要用题目文本或数组下标替代 id。',
    '',
    '## 3. 所有题目共有的字段',
    '- 必填：id、type、chapterId、order（非负整数）、stem（非空题干）、answer。',
    '- 可选：knowledgePointIds（字符串数组，每个 id 必须存在且属于该题章节）、explanation（解析）、difficulty（1–5 的整数）、tags（字符串数组）、source（来源说明）。',
    '- 只能使用上面列出的字段；不要输出 totalPoints、题目内部 id 列表等额外字段。',
    '- 题干、选项、答案、解析按纯文本处理；不要输出可执行 HTML、脚本、图片、音频或需要 LaTeX 渲染的内容。',
    '',
    '## 4. 五种题型与 answer 写法',
    '1. type 为 "single_choice"（单选题）：必须有 options 数组，至少 2 项，每项恰好 { "id": "A", "text": "选项文字" }；选项 id 在本题内不能重复；answer 是一个选项 id 字符串，例如 "A"。',
    '2. type 为 "multiple_choice"（多选题）：options 规则同单选题；answer 是非空、无重复的选项 id 字符串数组，例如 ["A", "C"]；只有集合与答案完全一致才得分。',
    '3. type 为 "true_false"（判断题）：不能有 options 字段；answer 为布尔值，true 表示正确，false 表示错误。',
    '4. type 为 "fill_blank"（填空题）：必须使用 schemaVersion 2；不能有 options 字段；answer 是非空的参考答案字符串。多个空或多种可接受写法按题目原文整理到同一个参考答案中；不自动评分，提交后由学习者对照参考答案自评。',
    '5. type 为 "short_answer"（简答题）：不能有 options 字段；answer 是非空的参考答案字符串；不自动评分，提交后由学习者对照参考答案自评。',
    '',
    '## 5. 必须满足的校验规则',
    '- 只接受上面列出的字段，任何未知字段都会导致整份文件导入失败。',
    '- 题目 id、选项 id、章节 id、知识点 id 等都必须唯一且符合格式；题目引用的 chapterId、knowledgePointIds、选择题答案引用的选项 id 必须存在。',
    '- 题干、选项文字、参考答案不能为空白；单选 / 多选必须有至少 2 个选项；判断题答案是布尔值；多选题答案是去重数组。',
    '- updatedAt 可省略；若填写应为字符串。文件编码必须是 UTF-8，标准 JSON 不允许注释或尾随逗号。',
    '',
    '## 6. 完整 v2 示例（仅用于说明格式，不要照抄示例题目）',
    '```json',
    EXAMPLE_JSON,
    '```',
    '',
    '请现在按以上要求处理我接下来提供的内容。',
  ].join('\n')
}
