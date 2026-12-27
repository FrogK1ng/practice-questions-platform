# AGENTS.md — AI 开发协作手册

本仓库面向 AI 辅助开发。任何 AI 编码助手或协作者在修改文件前，先读本文，再按第 2 节的顺序读文档。

## 1. 当前阶段（2026-12-27）

- 第一版实施中，当前应用版本 **v0.1.9**（2026-12-27；`package.json` 与 `src/data/releases.ts` 一致）。已完成的主要垂直切片：
  1. Vite + React + TypeScript 工程、题库 JSON 导入、整文件校验、IndexedDB 本地保存、导入结果与同科目更新确认。
  2. 按题型 / 章节 / 知识点选择范围（OR within / AND across、实时命中题量）、顺序练习、客观题判分（多选集合完全一致）、简答参考答案与自评、就地反馈、断点续练、本轮小结、只重做错题与本地错题记录。
  3. 倒序 / 乱序 / 自定义顺序练习，以及错题本页面（按科目、题型、章节、知识点筛选、重做单题、只刷当前错题、标记已掌握、移出错题本与本地持久化）。
  4. 按条件快速随机组卷、v1 试卷蓝图严格校验与本地保存、抽题 / 缺题报告、考试模式作答与刷新续答、交卷判分、简答自评、成绩与逐题复盘、考试结果回写错题记录。
  5. 分发：v0.1.9 起提供 Tauri v2 的 Windows x64 桌面安装包（GitHub Releases，NSIS）；同一套 React 前端继续支持浏览器、Docker 与静态托管。
- 体验改进：本地题库浏览与手动“已做”标记（作答 / 自评自动标记，v3→v4 回填）；随机组卷、已保存蓝图和选择练习范围默认排除已做题目，两页都可“无视已做标记”；右上角设置可按操作录入 / 更改 / 清除十一种快捷键（下一题、提交答案、选项 A–D、判断题正确 / 错误、自评“会 / 模糊 / 不会”；全部默认未绑定；v0.1.6 起下一题 ↔ 提交答案、选择题选项 ↔ 判断题动作可共用按键；v0.1.8 起自评 ↔ 提交答案 / 选择题选项 / 判断题也可共用，但自评三键彼此以及与下一题仍冲突）、关闭雪花（默认开启）。首页有“查看 JSON 格式要求”导入说明与示例下载，版本更新公告可查看 v0.1.0–v0.1.9 的日期、新增功能与修复记录。不要把这些行为回改成默认绑定快捷键、默认隐藏雪花或默认不排除已做题；普通练习的忽略开关只影响本次，不修改标记、已有会话或试卷。
- **独立填空题**：`fill_blank` 是第五个题型（v0.1.7），不再混入简答题；与简答一样是文本题，提交后对照参考答案自评，不自动判分。练习范围、错题本、题库、组卷和蓝图均按题型筛选它；不要退回为 `short_answer`。题库包 schemaVersion 2 才允许 `fill_blank`，schemaVersion 1 仍可导入但只支持原来的四种题型。IndexedDB 为 v5：打开数据库时把旧版 `banks` 中 `schemaVersion:1` 且题目标签首项为“填空题”的 `short_answer` 迁移成 `fill_blank` 并把该题库升到 v2；其余简答不动。练习 / 考试统计里的自评标签统一叫“参考自评”。
- **v0.1.8 交互**：练习范围与随机组卷的“打乱选择题选项”（默认关闭）只打乱单选 / 多选的显示顺序；顺序写入 `PracticeSession.optionOrders` 或 `PaperExam.optionOrders`，刷新 / 继续不重排；蓝图可用可选 `shuffleOptions: true`。存储的 option id / answer / 内容 / 解析原文不变，但显示字母按打乱后位置重排，选项快捷键 A–D 映射当前显示的选项（`optionForShortcutAction(question, action, optionOrder)`），反馈显示新字母并提示原解析的字母可能仍按原题顺序。导入格式说明顶部有“复制格式要求（给 AI）”，复制完整要求、AI 提示词和 v2 示例 JSON。文字题自评选定后仍可点击或按自评快捷键改评，成绩与统计即时更新；repository 用 `applySelfAssessmentChange` 把改评当作同一轮作答的纠正：误选后改回“会”撤回本次错题计数，模糊 ↔ 不会不重复计数；已有更早错题不被消除。设置 schema 为 v3（11 个键），读取 v1 / v2 时保留旧绑定并补三个未绑定自评键。
- **v0.1.9 桌面版**：`src-tauri/` 是 Tauri v2 壳（crate `shuati`，productName `刷题平台`，identifier `com.frogk1ng.practicequestions`，配置版本需与 `package.json` / `Cargo.toml` 同步）。`vite.config.ts` 的 `base: './'` 必须保留，既服务 Tauri 的自定义协议，也让 `dist/` 可部署到子路径。桌面版没有新增 Rust 命令或 shell / fs 插件，权限仅 `core:default`；前端仍通过 IndexedDB / localStorage 存数据，但桌面 WebView2 的数据目录独立于浏览器 / Docker 地址，不能假定两边的题库或进度互通。`npm run desktop:dev` 开发，`npm run desktop:build` 生成 Windows NSIS 安装包（当前只支持 Windows x64，未签名，无自动更新器）。`.github/workflows/desktop-release.yml` 在 `v*` 标签或手动触发时用 `tauri-apps/tauri-action@v0` 构建并发布 GitHub Release；仓库截至 v0.1.9 仍为私有，未获所有者确认前不要改成公开。**保留** `package.json` 的 `"tauri": "tauri"` 脚本（tauri-action 默认执行 `npm run tauri build`），并使用 workflow 的 `assetNamePattern` 让 Release 使用 ASCII 资产名。**不要**把 `src-tauri/target/`、`src-tauri/gen/schemas/` 或真实题库提交进仓库。
- 可用本地 Docker Desktop 托管静态前端：执行 `docker compose up -d --build`，固定访问 `http://127.0.0.1:8088/`。镜像只有 Nginx 与 `dist/`，不包含 `private/`；没有后端或服务端存储，浏览器 IndexedDB 数据仍按访问源隔离，Docker 不会自动导入题库。
- 真实资料已按 D-008（v0.1.7 更新）在 `private/` 内离线归一化为 v2 JSON，填空题为独立 `fill_blank`；脚本、报告和规范化 JSON 都只在 `private/` 中。详情见 README 与 D-008。
- 尚未实现：作答统计页与薄弱项、删除科目、进度备份导出、强制倒计时 / 到点交卷、多次考试历史、蓝图的可视化多节编辑与重命名 / 复制 / 导出、应用内 AI、富文本 Markdown 渲染、错题归档 / 手动恢复、桌面版代码签名 / 自动更新 / macOS 与 Linux 安装包；这些留待后续垂直切片。
- 项目所有者已于 2026-12-25 确认按文档默认建议推进（D-001–D-007 及 PRODUCT Q1–Q8 的默认假设）；只有会影响数据格式、范围或需看真实样本决定的新问题才先停下来确认。
- 导入器只接收规范化 JSON，不解析 Word / PDF。转换规则以 D-008 为准，原始资料和产物不得移出 `private/`；不能把真实题干、答案、解析或其摘录写进公开测试、快照、文档或构建产物。

## 2. 每次开始工作前按顺序阅读

1. [README.md](README.md)：项目是什么、当前状态、文档入口。
2. [docs/PRODUCT.md](docs/PRODUCT.md)：为谁解决什么、MVP 范围、验收标准、待确认问题。
3. [docs/DATA_SCHEMA.md](docs/DATA_SCHEMA.md)：题库包、试卷蓝图与运行时数据的约定。
4. [docs/DECISIONS.md](docs/DECISIONS.md)：已经提出或确认的方向，不要无意中推翻。
5. 与任务相关的示例与代码。

### 文档之间的关系

- **PRODUCT.md** 回答“做什么、为什么、做到什么程度”。
- **DATA_SCHEMA.md** 是题库与试卷蓝图的数据契约；字段、校验与示例必须一致。
- **DECISIONS.md** 记录选择及其代价；状态为“建议（待确认）”的内容可以讨论，但不要当成已拍板。
- **README.md** 面向第一次打开仓库的人；实际命令以代码落地后的 README 为准。
- **AGENTS.md**（本文）是给 AI 的工作守则。

若文档互相冲突，先指出冲突并请用户确认；在得到确认前，不要悄悄选择一边或改写数据格式。实现与文档不一致时，先判断是文档错了还是代码错了，再一起修正。

## 3. 不可违反的项目规则

1. **真实题库不进公开仓库。** 默认只使用 `private/`（已忽略）或示例题；不要把教材原文、老师答案、扫描件或用户个人数据写进公开文件、测试快照或提交历史。
2. **AI 只生成组卷蓝图，不编题。** 题目、选项、答案、解析必须来自题库原文；不虚构 `id`，不自动把模型文本写入题库，不在未经确认时接入外部模型 API 或后端。
3. **`id` 是稳定身份。** 不随文本修订、数组排序或重新导入而改变；不把进度绑定到题号下标、题干文本或章节位置。
4. **客观题自动判分，简答题与填空题自评。** 多选题第一版集合完全一致才正确；简答题 / 填空题不伪造自动评分，提交后显示参考答案并自评。答错要在题目下方就地显示正确答案与解析：练习时提交后立即显示，考试模式交卷后显示。
5. **整文件校验、原子导入。** 有无效字段或引用时不得部分导入，错误需能定位到题目 / 字段；题量不足组卷时不得减题、凑题或重复。
6. **克制范围。** 未经用户确认，不增加账号、后端、云同步、排行榜、社区、OCR、应用内 AI、原生安装包或大型依赖。先完成当前可验收的垂直小功能。
7. **事实与验证优先。** 不声称“已完成 / 已通过 / 已验证”，除非实际运行过相应检查；不能运行的说明原因。不要把未执行的事写成已完成。
8. **安全渲染。** 题干、选项、答案、解析可以含受限 Markdown，但不执行原始 HTML、内嵌脚本或远程任意内容；具体过滤实现须有测试。

## 4. 任务工作流

1. **读文档并复述**：用一小段话确认目标、验收标准、不做的范围；有影响产品 / 数据 / 架构的歧义先问。
2. **给计划**：列出将改哪些文件、怎样验证；复杂任务先计划再动手，不顺手重写无关部分。
3. **一次做一个垂直切片**：如“导入 + 校验 + 显示题量”，避免同时铺开所有页面。保持 diff 小而聚焦。
4. **实现并测试**：核心逻辑（校验、判分、抽题、排序）优先写单元测试；用户可见流程用手动走查或浏览器端测试验证。检查手机宽度和刷新后的持久化。
5. **同步文档与示例**：行为或数据字段变化要更新 README / PRODUCT / DATA_SCHEMA / 示例 / DECISIONS / AGENTS 中受影响的部分；不能只改代码。
6. **汇报证据**：说明改了什么、实际运行了什么、结果如何、还有哪些风险或未解决项。用户要求提交或推送前，不自动 `git commit` / `git push`。

## 5. “做完”的定义（Definition of Done）

- 对应验收标准逐条满足；未完成项明确列出，不把部分完成说成全部完成。
- 类型检查、测试与生产构建通过（代码存在后才有这些命令；若命令不存在，不要编造运行结果）。
- 用户可见的功能需实际打开页面验证：导入、答题、错题反馈、刷新后持久化等关键路径。
- 新逻辑有测试；数据格式变化同时更新校验器、示例与测试。
- 界面在桌面与约 375px 手机宽度可用；键盘焦点可见，按钮有可辨认文字。
- 没有秘密、真实题库、私人答案或不必要的生成文件进入提交范围。

## 6. 命令与环境

环境：Node.js >= 20.19.0；本片使用 Node 20.20.0、npm 10.8.2 验证。桌面版还需要 Rust 稳定版（当前验证 1.101.0，Cargo 要求 >= 1.92）、Windows MSVC 构建工具 / Windows SDK 与 WebView2 运行时。命令以 `package.json` 为准，变更时同步更新 README 和本节。

- 安装依赖：`npm install`
- 开发环境：`npm run dev`
- 类型检查：`npm run typecheck`
- 单元 / 组件测试：`npm test`（监听：`npm run test:watch`）
- 浏览器端测试：`npm run test:e2e`（先构建，再用 Playwright + 本机 Chrome 跑 1280×900 与 375×812 视口；需先释放 4173 端口）
- 生产构建：`npm run build`
- 本地预览生产构建：`npm run preview`
- 一次跑类型、测试和构建：`npm run check`
- 桌面版开发：`npm run desktop:dev`（启动 Vite 1420 并打开 Tauri 窗口）
- 桌面版安装包：`npm run desktop:build`（Windows x64 NSIS；产物在 `src-tauri/target/release/bundle/nsis/`，同时更新 `Cargo.lock`）
- 重新生成桌面图标：`npm run desktop:icon`（源文件 `public/favicon.svg`；不需要移动端图标时可删掉生成的多余文件）
- 本地 Docker Desktop（可选，需 Docker Desktop 运行）：`npm run docker:up`（后台构建并启动，`http://127.0.0.1:8088/`）、`npm run docker:down`（停止并移除容器）、`npm run docker:ps`（查看状态）

当前没有单独的 Lint 命令；不要声称跑过不存在的脚本。Playwright 默认 `channel: 'chrome'`，可用环境变量 `PLAYWRIGHT_CHANNEL` 切到 `msedge`。设置 `PLAYWRIGHT_BASE_URL`（例如 `http://127.0.0.1:8088`）时 Playwright 不再启动 4173 preview，而是直接测试该地址（Docker 模式先运行 `npm run docker:up`）；不设置时保持原 4173 流程。

## 7. 技术约束（已确认）

项目所有者已确认 [DECISIONS.md 的 D-007](docs/DECISIONS.md#d-007-技术栈vite--react--typescript-的单页应用)。实际落地：npm、Vite 7.3.8、React 19.3.1、TypeScript 5.9.3、Vitest 4.1.12、Testing Library + jsdom + fake-indexeddb、Playwright 1.66.1（系统 Chrome）；样式为手写 CSS，无状态管理或 UI 组件库；IndexedDB 数据库 `practice-questions-platform` 为版本 5（升级保留旧 store），含 `banks`、`practiceSessions`、`learningRecords`、`paperBlueprints`、`paperExams`、`questionMarks` store；`banks` 记录为 `storageVersion: 1`（内嵌 `bank.schemaVersion` 可为 1 或 2），练习会话与学习记录为 `storageVersion: 2`（读取时自动迁移旧版本 1；会话可选 `optionOrders`），蓝图 / 试卷 / 已做标记记录为 `storageVersion: 1`（蓝图可选 `shuffleOptions`，试卷可选 `optionOrders`）。题库包 schemaVersion 2 新增 `fill_blank`，支持校验 schemaVersion 1 与 2（v1 只允许原四题型）。快捷键与雪花偏好保存在 `localStorage` 的 `practice-questions-platform.settings.v1`（键名沿用旧名；内部 schema v3，`shortcuts` 含十一个动作，默认全部 `null`，`snowEnabled: true`；读取 v2 保留原八键并补三个自评键，读取 v1 时保留旧下一题快捷键与雪花偏好）。Docker 部署是静态前端的多阶段镜像（`node:20-alpine` 构建 → `nginx:1.27-alpine` 托管），只绑定 `127.0.0.1:8088`，不改变本地存储与数据格式。桌面版是 Tauri 2.13.1 + 系统 WebView2 的 Windows NSIS 包（安装包不包含 Node / Rust 运行时，也不需要 Docker）；仓库内 `@tauri-apps/cli` 2.13.1 为 devDependency，`src-tauri/Cargo.lock` 纳入版本控制。后续不要为小功能引入后端、账号、云同步或重量级依赖；影响范围或维护方式的选择先记入 DECISIONS。

## 8. 目录速查

```text
Dockerfile              Node 构建阶段 + Nginx 运行阶段
compose.yaml            本地 Docker 服务（127.0.0.1:8088）与健康检查
.dockerignore           构建上下文排除 private、依赖和输出
.github/
  workflows/desktop-release.yml  v* 标签 / 手动触发 Windows NSIS 构建并发布 GitHub Release
docker/
  nginx.conf            静态托管、健康检查与缓存策略
docs/
  PRODUCT.md            产品需求与 MVP 验收
  DATA_SCHEMA.md        题库包 / 试卷蓝图规范
  DECISIONS.md          决策记录
  GITHUB_SETUP.md       仓库地址、推送记录与提交前检查
  DESKTOP.md            Windows Tauri 桌面版下载 / 安装 / 数据 / 开发 / 发布说明
  examples/
    demo-bank.json      四种题型的原创示例题
    demo-bank-v2.json   含填空题的五种题型 v2 示例
    demo-paper.json     试卷蓝图示例
public/
  favicon.svg
src/
  App.tsx               导入、本地题库、练习、错题本与组卷入口
  App.test.tsx          导入、更新、练习、错题本、组卷、考试与断点续练测试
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
    PaperCenterScreen.tsx 随机组卷、蓝图导入 / 保存与当前试卷
    PaperExamRunner.tsx 考试作答、交卷、成绩与逐题复盘
    QuestionBankScreen.tsx 本地题库浏览、筛选与已做标记
    SettingsDialog.tsx  十一种快捷键与雪花设置弹窗（录入 / 改绑 / 清除、背景 inert）
    ImportGuideDialog.tsx 题库 JSON 格式要求弹窗、一键复制给 AI 与示例下载
    OptionShuffleToggle.tsx 练习 / 组卷共用“打乱选择题选项”复选框
    ChangelogScreen.tsx 首页版本更新公告与历次更新记录
    Snowfall.tsx        可关闭的装饰性冬季雪花
    useQuestionShortcuts.ts 多操作快捷键 hook
    useQuestionShortcuts.test.tsx
  domain/
    bank.ts             题库类型、题型标签与汇总
    validateBank.ts     整文件严格校验与定位错误
    parseBank.ts        UTF-8 / JSON 解析与语法错误位置
    jsonInput.ts        通用 JSON 解析与 UTF-8 错误定位
    blueprint.ts        试卷蓝图类型、严格校验与引用校验
    keyboard.ts         快捷键录入、匹配、显示、十一动作绑定与 aria 值
    questionShortcuts.ts 动作到选项 id / 判断布尔值 / 自评结果的映射
    optionOrder.ts      选项顺序乱序、持久化、显示字母重排与容错读取
    questionMarks.ts    已做标记记录与收集
    bankDiff.ts         按稳定 id 比较题目变化
    practice.ts         筛选计数、顺序、判分、自评、会话与小结
    paper.ts            组卷抽题、种子随机、考试判分与自评
    *.test.ts           对应单元测试
  data/
    importGuidePrompt.ts 给 AI 的完整题库 JSON 要求与示例提示词
    releases.ts         版本更新公告数据（当前 v0.1.9，含 v0.1.0–v0.1.8）
    releases.test.ts    版本顺序与 package.json 同步校验
    desktopConfig.test.ts Tauri / Cargo / package 版本、图标和发布工作流校验
  storage/
    database.ts         IndexedDB v5 升级（回填已做标记并把旧填空题从简答中拆出）与 store 定义
    bankRepository.ts   本地题库存储（记录版本 1）
    practiceRepository.ts 练习会话与错题学习记录（记录版本 2，读取时迁移 v1）
    paperRepository.ts  蓝图、试卷与考试提交（记录版本 1）
    questionMarkRepository.ts 已做标记读写（记录版本 1）
    settingsRepository.ts 浏览器本地设置（localStorage）
    *.test.ts
  test/
    setup.ts            测试环境设置
    demoFixture.ts
tests/e2e/
  import.spec.ts        Chrome 桌面 / 移动视口端到端测试
  practice.spec.ts      Chrome 桌面 / 移动视口练习、四种模式、错题本与刷新恢复测试
  paper.spec.ts         Chrome 桌面 / 移动视口蓝图、组卷、考试与刷新恢复测试
  experience.spec.ts    Chrome 桌面 / 移动视口多操作快捷键、雪花、题库标记、组卷/练习排除、版本公告与导入说明测试
src-tauri/             Tauri v2 Windows 桌面壳（Cargo.toml、tauri.conf.json、Rust 入口、桌面图标）
private/                真实题库、转换脚本、规范化 JSON（被忽略，不进入仓库）
README.md               项目入口
AGENTS.md               本文件
index.html
vite.config.ts
playwright.config.ts
tsconfig*.json
package.json
package-lock.json
```
