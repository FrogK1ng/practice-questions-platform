# 数据格式规范

| 项目 | 内容 |
| --- | --- |
| 版本 | v0.1 草案 |
| 更新日期 | 2026-12-25 |
| 覆盖范围 | 题库包导入格式（`schemaVersion: 1`）、试卷蓝图格式（`schemaVersion: 1`） |

本文定义两类可交换数据：**题库包**和**试卷蓝图**。浏览器内部保存的答题进度、错题本、当前练习会话不在这两类文件中，见第 4 节。完整可运行示例：

- [示例题库 demo-bank.json](examples/demo-bank.json)
- [示例试卷蓝图 demo-paper.json](examples/demo-paper.json)

## 1. 通用约定

- 文件编码必须是 UTF-8（读取时允许文件开头带 UTF-8 BOM）；格式为标准 JSON，不允许注释和尾随逗号。
- 字段名使用英文小驼峰；界面文案使用中文。
- `id` 必须匹配 `^[A-Za-z0-9][A-Za-z0-9_-]*$`（如 `sqa-ch01-001`），建议使用小写 kebab-case；实现校验器按该正则拒绝非法 `id`。
- **`id` 是永久身份，不随题干、选项或解析的修正而改变，也不得复用于另一道题。** 删掉一道题后不要把它原来的 `id` 给新题。
- 题干、选项、答案和解析均为文本，允许有限的 Markdown（段落、列表、粗体、代码、表格等）；**禁止原始 HTML 与内嵌脚本**。渲染端必须做安全过滤。
- 第一版不支持题目内图片、音频、公式编辑器或 LaTeX 渲染；这些能力若需要，应先改版本号与规范，不要让解析器静默忽略。
- 第一版解析器遇到未知字段应报错，避免把 `anwser` 这类拼写错误静默当作没有答案；新增字段属于格式变更，要同步文档、示例与测试。
- 所有引用型字段必须指向本文档中存在的对象；悬空引用一律使整个文件校验失败。

## 2. 题库包

一个题库包描述**一个科目**。顶层字段示意如下（数组内容已省略；实际文件中的 `chapters` 与 `questions` 至少各有 1 项）：

```json
{
  "format": "practice-questions-bank",
  "schemaVersion": 1,
  "subject": { "id": "software-quality-assurance", "name": "软件质量保障与测试" },
  "chapters": [],
  "knowledgePoints": [],
  "questions": []
}
```

### 2.1 顶层字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `format` | string | 是 | 固定为 `practice-questions-bank` |
| `schemaVersion` | integer | 是 | 本规范为 `1`；其他值按版本规则处理 |
| `subject` | object | 是 | 科目元数据，见 2.2 |
| `chapters` | array | 是 | 至少 1 个章节，见 2.3 |
| `knowledgePoints` | array | 否 | 可为空或省略，默认 `[]`，见 2.3 |
| `questions` | array | 是 | 至少 1 道题，见 2.4 |
| `updatedAt` | string | 否 | 题库最后更新时间，建议 `YYYY-MM-DD` |

### 2.2 `subject`

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 科目 / 题库包身份。重新导入更新包时保持相同 `id`，应用据此识别为同一科目 |
| `name` | string | 是 | 界面显示的科目名称 |
| `description` | string | 否 | 补充说明 |

### 2.3 `chapters` 与 `knowledgePoints`

章节：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 章节 id |
| `name` | string | 是 | 章节名称，例如“第1章 软件质量概述” |
| `order` | integer | 是 | 非负整数，越小越靠前；建议留出间隔（10、20、30…） |

知识点：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 知识点 id |
| `name` | string | 是 | 知识点名称 |
| `chapterId` | string | 是 | 所属章节，必须是 `chapters` 中存在的 id |
| `order` | integer | 是 | 非负整数，在同一章节内排序 |

约束：

- `chapters`、`knowledgePoints`、`questions` 各自内部 `id` 不可重复；章节与知识点共用同一个分类 id 空间，二者之间也不能重名。
- 章节按 `(order, id)` 升序；同一章节下的知识点按 `(order, id)` 升序。
- 知识点的 `chapterId` 必须存在；题目引用的知识点也必须属于题目自己的 `chapterId`。

### 2.4 `questions`

所有题型共有的字段：

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 题目永久 id，题库内唯一；建议形如 `sqa-ch01-003` |
| `type` | string | 是 | `single_choice` / `multiple_choice` / `true_false` / `short_answer` |
| `chapterId` | string | 是 | 主章节 id；每题恰好一个 |
| `knowledgePointIds` | string[] | 否 | 关联知识点 id，可为空或省略；必须属于 `chapterId` |
| `order` | integer | 是 | 非负整数；在同一章节内决定顺序，建议留间隔 |
| `stem` | string | 是 | 题干，非空 Markdown 文本 |
| `options` | object[] | 仅选择题 | 选项数组，每项 `{ "id": "A", "text": "选项内容" }`，至少 2 项 |
| `answer` | 视题型而定 | 是 | 见 2.5 |
| `explanation` | string | 否 | 解析，Markdown 文本；可以为空 |
| `difficulty` | integer | 否 | 1–5，数字越大越难；仅用于筛选参考，并非精确难度模型 |
| `tags` | string[] | 否 | 自由标签，便于以后扩展筛选 |
| `source` | string | 否 | 来源说明，例如“教材第3章 习题3-2”；不要放整页扫描件或大段原文 |

通用约束：

- 选项 id 在本题内唯一；推荐使用 `A`、`B`、`C`、`D`。题干或选项没有实质文字、重复选项 id 或只有一个选项的题不得通过校验。
- `true_false` 和 `short_answer` 不应带 `options` 字段。
- `source`、`tags`、`difficulty` 只是元数据，不能代替 `chapterId` 的分类作用。

### 2.5 各题型的 `answer`

| `type` | `answer` 形状 | 判分语义 |
| --- | --- | --- |
| `single_choice` | 字符串，必须是某个选项的 id | 与正确答案完全相同 |
| `multiple_choice` | 非空且不含重复项的字符串数组，每个元素都是选项 id | 所选集合与答案集合完全一致（第一版无部分分） |
| `true_false` | 布尔值；`true` 表示“正确”，`false` 表示“错误” | 与正确答案相同 |
| `short_answer` | 非空字符串，作为参考答案；可含 Markdown | 不自动判分；用户对照参考答案自评“会 / 模糊 / 不会” |

示例（单选）：

```json
{
  "id": "demo-ch01-001",
  "type": "single_choice",
  "chapterId": "ch01",
  "knowledgePointIds": ["kp-verification"],
  "order": 1,
  "stem": "下列哪一项最贴切地描述了“验证（Verification）”？",
  "options": [
    { "id": "A", "text": "是否按照需求正确地构建了产品" },
    { "id": "B", "text": "是否构建了用户真正需要的产品" }
  ],
  "answer": "A",
  "explanation": "验证关注“是否正确地构建产品”。",
  "difficulty": 2,
  "tags": ["基本概念"],
  "source": "原创示例"
}
```

四种题型的完整对象见[示例题库](examples/demo-bank.json)。导入时校验器至少要检查：顶层版本与必填字段、id 重复、章节 / 知识点 / 选项引用、`answer` 的类型与引用、知识点是否属于题目章节、选项数量。

### 2.6 规范顺序与进度关联

- **规范顺序**：先按章节 `(order, id)` 升序，同一章节内按题目 `(order, id)` 升序。筛选出子集后，也沿用这个相对顺序。
- **倒序**：把选中的题目列表整体反转。
- **乱序**：对选中的题目列表做无放回随机排列。
- 进度、错题和自评通过 `subject.id + question.id` 关联，不依赖题目在数组里的位置。调整数组顺序或重新导入更新的题库，不应清空仍存在题目的学习记录。
- 应用内部不要直接用“题干文本”当题目标识；文本相似或修订后的题仍应由维护者决定是否沿用原 id。

### 2.7 导入、更新与删除

- 校验是整文件、原子的：有任何错误就整份拒绝，并返回每条错误的题目 id / 字段路径；不要导入半份。
- `subject.id` 相同视为同一科目的更新。导入前展示科目名、各题型数量以及新增 / 删除题数，用户确认后再替换题库内容；不得静默覆盖。
- 更新时，被删除题目对应的错题 / 进度保留在本地，但不再参与练习；若后续重新导入同一 `subject.id` 的题库包且该题目 id 再次出现，记录恢复显示。不要因为更新题库而清空全部进度。
- 第一版暂不定义学习记录的备份导出格式；实现时另立带 `schemaVersion` 的格式并补充到本文，不能把进度混进题库包。

## 3. 试卷蓝图

试卷蓝图只描述**怎么选卷、怎么排卷**，不包含题目正文，也不保存抽题结果。它的用途有两个：保存用户自定义的试卷结构；作为 AI 组卷与程序之间的契约。

```json
{
  "schemaVersion": 1,
  "title": "示例小测",
  "bankId": "demo-software-testing",
  "timeLimitMinutes": 20,
  "seed": 20261225,
  "sections": [
    {
      "id": "single",
      "name": "一、单项选择题",
      "type": "single_choice",
      "filters": { "chapterIds": ["ch01"] },
      "count": 1,
      "pointsPerQuestion": 2,
      "order": "sequential"
    }
  ]
}
```

### 3.1 顶层字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schemaVersion` | integer | 是 | 本规范为 `1` |
| `title` | string | 是 | 试卷标题 |
| `bankId` | string | 是 | 来源科目的 `subject.id`，必须已导入 |
| `timeLimitMinutes` | integer | 否 | 考试时长（分钟），正整数；省略表示不限时 |
| `seed` | integer | 否 | 随机种子，用于复现同一份试卷的抽题与乱序；省略时由程序生成并记录在生成结果里 |
| `sections` | array | 是 | 非空数组，每个元素是一节 / 一道大题 |

### 3.2 `sections[]`

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `id` | string | 是 | 本节 id，在蓝图内唯一 |
| `name` | string | 是 | 显示名称，例如“二、判断题” |
| `type` | string | 是 | 本节只允许一种题型，取值同 2.4 的 `type` |
| `filters` | object | 是 | 抽题范围，见 3.3；`{}` 表示本类型全部题目 |
| `count` | integer | 是 | 本节题量，正整数 |
| `pointsPerQuestion` | number | 是 | 每题分值，正数，最多两位小数 |
| `order` | string | 是 | `random` / `sequential` / `reverse`，只作用于本节选出的题 |

不允许把题目正文、答案、题目 `id` 列表或 `totalPoints` 写进蓝图。总分由程序计算：

```text
totalPoints = Σ (section.count × section.pointsPerQuestion)
```

### 3.3 `filters`

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `chapterIds` | string[] | 否 | 限定章节；省略或空数组表示不限章节。数组中多个值是“任一” |
| `knowledgePointIds` | string[] | 否 | 限定知识点；省略或空数组表示不限。多个值是“任一” |
| `difficulty` | object | 否 | `{ "min": 1, "max": 5 }`，闭区间，整数；设置后，没有 `difficulty` 的题不匹配 |

过滤语义：数组内部是 OR，不同字段之间是 AND；还要同时满足本节的 `type`，并排除整份试卷中已经选过的题。所有 id 必须存在且属于 `bankId` 对应题库，否则校验失败。

### 3.4 组卷规则

1. 校验蓝图结构与引用；校验失败不得开始抽题。
2. 按 `sections` 数组顺序逐节处理：从满足 `type` 与 `filters`、且**整卷尚未使用过**的题目中，不放回抽取 `count` 道。若可用题不足，整份试卷生成失败，报告 `section.id`、需要多少、还缺多少；不得用其他题顶替或重复用题。
3. 按该节的 `order` 排列：`sequential` 用规范顺序，`reverse` 用规范顺序的倒序，`random` 用无放回随机排列。若提供了 `seed`，随机过程必须可复现。
4. 全部节都成功后才形成试卷实例，保存蓝图快照、实际抽中的题目 id 列表和所用 `seed`；中途失败不留下半份试卷。
5. 开始作答前只显示标题、分节结构和总分，不显示答案。考试模式交卷后才显示正确答案与解析；简答题交卷后显示参考答案并让用户自评。

> 2026-12-25 实现说明：每一节都从候选中按 `seed` 驱动随机无放回抽取，再按该节 `order` 排列；`timeLimitMinutes` 当前只保存和显示为建议时长，到点强制交卷尚未实现（见 [DECISIONS.md 第四片实施记录](DECISIONS.md#第四片实施记录2026-12-25)）。

> 注意：按节顺序贪心抽取。若两个节的候选范围重叠，先抽的节可能用掉后一节急需的题；出现不足时按“整卷失败 + 报告缺口”处理，用户可调整顺序或范围。这是 v1 的确定行为，不做隐式重抽或跨节交换。

### 3.5 AI 组卷契约

- 外部 AI 的输出只应尝试填入蓝图字段；不得让 AI 直接给出题目正文、答案、解析或题目 id。
- 程序先校验蓝图，再按 3.4 抽题、判分、计算总分。AI 生成的文本不进入题库。
- 如果 AI 输出无法通过校验（字段缺失、引用不存在的章节、题量不足等），把可定位的错误反馈给用户，不自动修改需求或凑题。
- 供 AI 读取的题库摘要只需包含 `subject`、章节 / 知识点目录与各范围题量，不需要把全部答案发给模型。

## 4. 运行时数据（第一版已实现部分）

以下数据属于应用本地状态，**不是**题库包格式的一部分：

- 题库包导入后的副本与导入元数据；
- 每道题的作答记录、最近结果、是否仍在错题本、简答题自评、手动已掌握 / 移出状态；
- 当前练习会话、练习模式与断点；
- 已保存的试卷蓝图、当前试卷实例（含抽题结果、答案、交卷与简答题自评）；
- 多次考试历史、答题历史归档等目前尚未实现。

当前实现使用 IndexedDB 数据库 `practice-questions-platform`（**数据库版本 3**；v1→v2、v2→v3 的升级保留已有 store 与数据，v3 新增 `paperBlueprints`、`paperExams`）。`banks` 记录仍为 `storageVersion: 1`；`practiceSessions` 与 `learningRecords` 为 `storageVersion: 2`；蓝图与试卷记录为 `storageVersion: 1`。读取旧版本 1 的会话 / 学习记录时会自动迁移并写回：v1 会话补 `mode: 'sequential'`，v1 学习记录补上新字段。

### 4.1 `banks`

- `keyPath: 'subjectId'`
- 字段：`storageVersion: 1`、`subjectId`、`bank`（校验后的 v1 题库）、`importedAt`、`sourceFileName`。

### 4.2 `practiceSessions`

- `keyPath: 'subjectId'`；每个科目保留最近一轮练习（进行中或已完成）。
- 字段：`storageVersion: 2`、`sessionId`、`subjectId`、`mode`（`sequential` / `reverse` / `random` / `custom`）、`questionIds`（本轮作答顺序，不重复）、`currentIndex`、`answers`、`createdAt`、`updatedAt`、`completedAt?`。
- 顺序 / 倒序 / 乱序先取规范范围，分别保持、整体反转、在新一轮创建时随机打乱；自定义模式保存用户逐题加入并调整后的顺序。`questionIds` 是已经排好的最终顺序，`currentIndex` 指向这个数组位置；题目身份仍用 `questionId`。随机顺序在本轮创建时固定，刷新续练不会重新打乱；“同范围再练”会按 `mode` 创建新一轮（乱序重新打乱，自定义沿用同一自定义顺序）。
- `answers` 是以 `questionId` 为键的记录：
  - 客观题：`{ kind: 'objective', response, outcome: 'correct' | 'incorrect', submittedAt }`，`response` 为选项 id、选项 id 数组或布尔值；
  - 简答题：`{ kind: 'short_answer', response, selfAssessment: 'known' | 'fuzzy' | 'unknown' | null, submittedAt, assessedAt? }`。选择“模糊 / 不会”前 `selfAssessment` 为 `null`，此时不可继续下一题。

### 4.3 `learningRecords`

- `keyPath: ['subjectId', 'questionId']`，并在 `subjectId` 上建普通索引；不是按题目下标关联。
- 字段：`storageVersion: 2`、`subjectId`、`questionId`、`inWrongBook`、`wrongCount`、`lastOutcome`（`correct` / `incorrect` / `known` / `fuzzy` / `unknown`）、`lastAnsweredAt`、`resolution?`（`mastered` / `removed`）、`resolvedAt?`。
- 客观题答错或简答题自评“模糊 / 不会”时 `inWrongBook = true` 且 `wrongCount` 加一；答对 / 自评“会”不回退 `inWrongBook`（不自动移出）。错题本页面只展示 `inWrongBook = true` 且题目仍存在于当前题库的记录。
- 用户手动“标记已掌握”或“移出”时，记录改为 `inWrongBook = false`，写入 `resolution` 与 `resolvedAt`，但保留作答历史与 `wrongCount`。若之后又答错 / 自评没把握，记录重新 `inWrongBook = true`、`wrongCount` 再加一，并清除旧的 `resolution` / `resolvedAt`。已归档记录目前不在页面展示，也没有手动恢复按钮。

### 4.4 题库更新与恢复

- 启动时若题库已更新（按 `subject.id` 重新导入）：`practiceSessions.questionIds` 中不再存在的题目及其 `answers` 会被移除，`currentIndex` 调整到仍然有效的题目；没有剩余题目的会话被删除。
- 仍存在题目的已答记录与自评保留；`learningRecords` 不会被重新导入清空（被删除题目的记录也保留，便于以后恢复或清理）。
- 当前试卷不自动改写：若题库更新导致 `paperExams` 引用的题目不存在，组卷中心会把它标记为无法继续，要求重新生成一份试卷（生成同科新卷会替换旧试卷）。
- 这些运行时数据只在当前浏览器。尚未提供备份导出 / 导入；以后提供时必须重新校验并定义版本迁移策略，不得把学习数据上传或静默提交到仓库。
- 题目答案在前端可见是即时判分的必然结果；这是个人练习工具，不是安全考试系统。

### 4.5 `paperBlueprints`

- `keyPath: 'localId'`；可保存多份蓝图。
- 字段：`storageVersion: 1`、`localId`、`origin`（`quick` / `import`）、`blueprint`（通过第 3 节校验的蓝图快照）、`savedAt`。
- `blueprint` 只包含抽题规则和元数据，不另存题目正文、答案或 `totalPoints`。删除蓝图只删除该本地记录，不影响已经生成的试卷。

### 4.6 `paperExams`

- `keyPath: 'subjectId'`；每个科目保留最近一份当前试卷（进行中或已交卷），新试卷替换同科旧试卷。没有多份考试历史。
- 字段：`storageVersion: 1`、`examId`、`subjectId`、`bankId`、`title`、`blueprint`（生成时的蓝图快照）、`seed`（实际使用的随机种子）、`sections`、`totalPoints`、`timeLimitMinutes?`、`createdAt`、`startedAt`、`updatedAt`、`submittedAt?`、`currentIndex`、`answers`。
- `sections[]`：`{ id, name, type, questionIds, pointsPerQuestion, order }`。`questionIds` 是这份试卷的实际抽题结果与节内顺序，同一道题不会跨节出现；`totalPoints` 由程序按各节题量与每题分值计算。
- `answers` 以 `questionId` 为键：`{ response, savedAt, selfAssessment?, assessedAt? }`。`response` 形状与练习会话相同，但交卷前不存 `outcome`；`selfAssessment` 只用于交卷后的简答题自评（`known` / `fuzzy` / `unknown`）。
- 交卷时在同一个 IndexedDB 事务中写入 `submittedAt`、锁定答案并回写已作答客观题的 `learningRecords`；随后简答题自评也通过同一事务更新试卷与学习记录。没有作答的题按 0 分计，不写入错题记录。
- 成绩由程序实时计算：客观题完全正确得该题满分，否则 0 分；简答题由用户对照参考答案自评，“会”得该题满分，“模糊 / 不会”得 0 分。只要仍有已作答简答题未自评，界面只显示“当前得分”并给出待自评数量；全部自评后才显示“最终得分”。未作答简答题不参与自评。
- `timeLimitMinutes` 在本版只作为“建议时长”显示，**不强制倒计时或自动交卷**（留待后续版本）。蓝图省略 `seed` 时会在生成时产生新种子并记录在 `seed`；同一份试卷刷新续答不会重新抽题。

## 5. 版本与兼容

- `schemaVersion` 是整数；任何不兼容的结构或语义变化必须递增并在本文记录迁移说明。
- 应用遇到高于自己支持版本的题库包或蓝图，应明确提示“需要更新应用”，不得尽力猜测、部分导入或静默丢字段。
- 修改格式时同时更新：本文档、`docs/examples/` 示例、校验器、相关测试与 `AGENTS.md` 中的提醒（如有）。
