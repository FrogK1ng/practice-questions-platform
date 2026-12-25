# 刷题平台（暂定名）

一个面向自建题库的本地优先刷题 Web 应用：导入题库、答案和解析，按科目 / 题型 / 章节 / 知识点练习，自动收集错题，并支持按结构组卷。

> **当前阶段：第一版实施中（v0.1，2026-12-25）。**
> 已完成三个垂直切片：①题库 JSON 导入、严格校验、本地保存与结果核对；②题型 / 章节 / 知识点范围选择与顺序练习（判分 / 自评、就地反馈、断点续练、本轮小结、错题记录）；③倒序 / 乱序 / 自定义练习与错题本页面（筛选、重做、标记已掌握 / 移出）。试卷蓝图与组卷等尚未开始。

## 当前可用

### 题库导入

- 选择 `.json` 文件，按 UTF-8 严格解码并解析标准 JSON。
- 按 `practice-questions-bank` v1 规范对整份文件校验：版本与格式、必填字段、未知字段、ID 唯一性、章节 / 知识点引用、选项与答案的形状和引用、顺序与难度范围、选项数量等。
- 校验失败时显示错误条数、字段路径（如 `$.questions[0].answer`）以及涉及题目的 `id`；JSON 语法错误附行列。整份不写入，已有题库保持不变。
- 校验成功后展示科目名、科目 id、章节数、知识点数、总题数，以及单选题 / 多选题 / 判断题 / 简答题各自题量，并保存到当前浏览器的 IndexedDB。
- 再次导入相同 `subject.id` 时，先对比并展示科目名、各题型题量、题目新增 / 删除 / 修改 / 未变数量；用户确认后才替换，取消则不改动现有数据。
- 同一浏览器可保存多个科目；旧版数据库升级不会丢失已导入题库。

### 练习范围与四种模式

- 从本地题库进入“选择练习范围”，按题型、章节、知识点多选；同一维度内为“任一”，不同维度为“同时满足”；不选即不限。每个选项旁实时显示命中题量，空范围会明确提示并禁用开始。
- 选好范围后选择模式：顺序（规范顺序：先按章节 `(order, id)`，再按题目 `(order, id)`）、倒序（规范顺序整体反转）、乱序（新一轮开始时随机打乱，一轮不重复）、自定义（在筛选候选中逐题加入，可上移、下移、移除，按指定顺序作答）。自定义已选列表不受之后筛选变化影响。
- 一轮内不重复题目；乱序把本轮的随机顺序存入会话，退出或刷新后再继续不会重新打乱。已有未完成会话时可在范围页继续，或明确提示后开始新会话替换该科目的进度；错题记录不清空。
- 一次一题；单选题和判断题按相等判分，多选题所选集合与答案完全一致才正确（无部分分）。答错后在题目下方立即显示正确答案与解析；无解析时明确显示“本题暂无解析”。答对可主动展开解析。
- 简答题提交前不展示参考答案；提交后展示参考答案与评分要点 / 解析，再自评“会 / 模糊 / 不会”。“模糊 / 不会”自动记入错题记录，不做自动判分。
- 练习进度、当前题、已答记录与自评保存在 IndexedDB；退出或刷新后可继续。完成一轮后展示各类统计，可只重做错题、按相同模式再练或重新选择范围；乱序“再练一轮”会重新打乱。
- 答对不会自动把题移出错题记录；错题记录按 `科目 id + 题目 id` 保存，重新开始或再次练习同一范围不会清空。
- 桌面和约 375px 手机宽度可用，键盘可操作且有可见焦点。

### 错题本

- 练习中答错客观题或自评“模糊 / 不会”后自动进入错题本；答对不会自动移出。
- 从本地题库标题旁的“错题本”入口进入；按科目切换，按题型、章节、知识点多选筛选，并实时显示符合当前筛选的错题数。
- “开始错题练习（N 道）”按当前筛选结果以顺序模式开始新一轮；“重做这道题”只练这一道。若该科目已有未完成练习，会显示替换提示（错题记录不受影响）。
- 每张错题卡片显示题型、章节、标签、题干预览、上次结果与累计需复习次数，列表不显示答案与解析。
- 每题可手动“标记已掌握”或“移出错题本”，两者都会移出错题本并保存处理时间与方式；之后若又答错或自评没把握，会重新进入错题本。当前片没有已掌握 / 已移除归档页或手动恢复按钮。

**尚未实现**：作答统计页、删除科目、进度备份导出、试卷蓝图与组卷校验、随机抽题与交卷复盘、应用内 AI；不内置题目编辑器，也不解析 Word / PDF。题干 / 选项 / 答案 / 解析中的 Markdown 目前按纯文本安全显示（未渲染富文本或 HTML）。

## 快速开始

环境：Node.js >= 20.19.0；本片使用 Node 20.20.0、npm 10.8.2 验证。浏览器端测试默认使用本机 Chrome。

```powershell
npm install
npm run dev
```

终端会打印本地开发地址，用浏览器打开即可。公开示例文件是 [docs/examples/demo-bank.json](docs/examples/demo-bank.json)。

## 命令

| 命令 | 用途 |
| --- | --- |
| `npm install` | 安装依赖（生成并遵循 `package-lock.json`） |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run typecheck` | 检查应用、配置和端到端测试的 TypeScript 类型 |
| `npm test` | 运行 Vitest 单元 / 组件测试（jsdom + fake-indexeddb） |
| `npm run test:watch` | 监听模式运行 Vitest |
| `npm run test:e2e` | 先构建生产包，再用 Playwright 在 Chrome 桌面（1280×900）和移动（375×812）视口跑导入、四种练习与错题本的浏览器端测试；需先释放 4173 端口 |
| `npm run build` | 类型检查并生成生产构建到 `dist/` |
| `npm run preview` | 本地预览生产构建（默认 `http://127.0.0.1:4173`） |
| `npm run check` | 依次执行类型检查、单元 / 组件测试和生产构建 |

Playwright 默认使用系统 Chrome；如本机使用 Edge，可在 PowerShell 中设置 `$env:PLAYWRIGHT_CHANNEL='msedge'` 后再运行 `npm run test:e2e`。

## 目录结构

```text
docs/
  PRODUCT.md            产品需求与 MVP 验收
  DATA_SCHEMA.md        题库包 / 试卷蓝图 / 当前运行时存储的数据契约
  DECISIONS.md          决策与实施记录
  GITHUB_SETUP.md       仓库选项与首次推送说明
  examples/
    demo-bank.json      四种题型的原创示例题
    demo-paper.json     试卷蓝图示例
public/
  favicon.svg
src/
  App.tsx               导入流程、本地题库、视图切换与练习会话入口
  App.test.tsx          导入、回滚、更新确认、四种练习、错题本与断点续练测试
  main.tsx
  styles.css
  components/
    BankSummaryCard.tsx 科目与题量摘要
    IssueList.tsx       校验问题列表
    UpdatePreview.tsx   同科目更新差异与确认
    PracticeFilterFields.tsx 题型 / 章节 / 知识点筛选字段
    PracticeSetup.tsx   题型 / 章节 / 知识点范围选择
    PracticeRunner.tsx  逐题作答、反馈、自评、小结与重练
    WrongBookScreen.tsx 错题筛选、单题重做与已掌握 / 移出
    WrongBookScreen.test.tsx
  domain/
    bank.ts             题库类型、题型标签与汇总
    validateBank.ts     整文件严格校验与定位错误
    parseBank.ts        UTF-8 / JSON 解析与语法错误位置
    bankDiff.ts         按稳定 id 比较题目变化
    practice.ts         筛选计数、顺序、判分、自评、会话与小结
    *.test.ts           对应单元测试
  storage/
    database.ts          IndexedDB v2 升级（保留 v1 题库）与 store 定义
    bankRepository.ts   本地题库（存储记录版本 1）
    practiceRepository.ts 练习会话与错题学习记录（记录版本 2，读取时迁移 v1）
    *.test.ts
  test/
    setup.ts            测试环境（fake-indexeddb、File.arrayBuffer shim）
    demoFixture.ts
tests/e2e/
  import.spec.ts        Chrome 桌面 / 移动视口导入测试
  practice.spec.ts      Chrome 桌面 / 移动视口练习、四种模式、错题本与刷新恢复测试
private/                真实题库、转换脚本、规范化 JSON（被忽略，不进入仓库）
index.html
vite.config.ts
playwright.config.ts
tsconfig*.json
package.json
package-lock.json
```

## 重要约定与数据边界

- **真实题库不进公开仓库。** 教材习题、老师答案和扫描件只放在 `private/`（已被 `.gitignore` 忽略）或独立私有仓库。Vite 开发服务器通过 `server.fs.deny` 屏蔽 `private/` 和 `*.private.*`；生产构建只包含 `src/` 引用的资源，不读取也不打包 `private/`。
- 真实资料已按 [D-008](docs/DECISIONS.md#d-008-真实资料的离线归一化映射) 在本地离线归一化：原选择题按答案拆为单选 / 多选，填空、简答、分析 / 设计 / 案例类统一为 `short_answer` 自评，原类别保留在 `tags`、原题号写入 `source`；没有编造知识点或解析。转换脚本、转换报告和规范化 JSON 仅在 `private/`，已通过导入器与生产构建的浏览器导入验证，未进入仓库或构建产物。
- 题库与学习记录只保存在当前浏览器：IndexedDB 数据库 `practice-questions-platform`，数据库版本仍为 2；`banks` 记录使用 `storageVersion: 1`，练习会话与学习记录使用 `storageVersion: 2`。旧的记录版本 1 会在读取时自动迁移（v1 会话的练习模式视为顺序）；无需重建数据库。清除站点数据会丢失本地题库副本、练习进度和错题记录；原始文件请自行保留。没有账号、后端、云同步或上传。
- **题目的 `id` 是稳定身份。** 科目按 `subject.id` 识别，题目变化按 `question.id` 对比；练习进度与错题记录也按 `subject.id + question.id` 关联，不用题号下标、题干或数组位置。题库更新时，已被删除的题会从练习会话中移除，仍存在题目的记录保留。
- 第一版范围（静态 Web、本地存储、无账号 / 后端、多选集合完全一致才得分、简答自评、AI 只生成蓝图）已得到项目所有者确认，记录在[关键决策记录](docs/DECISIONS.md)。新出现的数据 / 范围问题不会在实现中悄悄决定。
- `docs/examples/` 是原创或纯格式示例；`private/` 内容不用于测试快照或公开构建产物。本片练习页面把文本按 React 文本节点与 `white-space: pre-wrap` 渲染，不解析 HTML，因此不会执行题干、选项、答案或解析中的标签 / 脚本；富文本 Markdown 渲染尚未实现。

## 文档导航

| 文档 | 回答什么问题 |
| --- | --- |
| [产品需求文档](docs/PRODUCT.md) | 给谁用、解决什么、第一版做哪些、怎样算做完 |
| [数据格式规范](docs/DATA_SCHEMA.md) | 题库包、试卷蓝图怎么写，当前运行时保存什么 |
| [关键决策记录](docs/DECISIONS.md) | 为什么先做网站、为什么不做后端、AI 在组卷中负责什么 |
| [GitHub 仓库设置](docs/GITHUB_SETUP.md) | 新建仓库时每个选项怎么选、怎样首次推送 |
| [AGENTS.md](AGENTS.md) | 给后续参与开发的 AI 的项目手册和协作规则 |
| [示例题库](docs/examples/demo-bank.json) | 一份包含四种题型的原创示例题库 |
| [示例试卷蓝图](docs/examples/demo-paper.json) | 一份可直接对照理解的组卷结构示例 |

## 许可证

尚未选择。私有阶段不添加许可证；准备公开时再决定程序许可证。题库内容的授权与程序许可证分开处理。
