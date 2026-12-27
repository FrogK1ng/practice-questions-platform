# 刷题平台（暂定名）

一个面向自建题库的本地优先刷题应用（网页 / Windows 桌面版）：导入题库、答案和解析，按科目 / 题型 / 章节 / 知识点练习，自动收集错题，并支持按结构组卷。

> **当前阶段：第一版实施中（v0.1.9，2026-12-27）。**
> 已完成四个垂直切片：①题库 JSON 导入、严格校验、本地保存与结果核对；②范围选择与顺序练习；③倒序 / 乱序 / 自定义练习与错题本；④随机组卷、试卷蓝图导入与考试模式（交卷判分、简答自评、逐题复盘）。体验改进已包括：题库浏览与已做标记、组卷和练习范围默认跳过已做、下一题 / 提交 / 选项 / 判断题 / 参考答案自评快捷键（上下文互斥的操作可共用按键）、可关闭的冬季雪花、首页版本更新公告与题库 JSON 格式说明（可一键复制给 AI）、独立的填空题题型、练习与组卷的选择题选项乱序，以及可改评的参考自评。**v0.1.9 起提供 Windows 桌面安装包，可通过 GitHub Releases 下载**；网页版仍可本机 Docker、源码或静态托管运行。界面统计与备份导出等仍在后续切片。

## 只想直接使用：下载 Windows 桌面版

普通使用者不需要 Docker Desktop、Node.js 或 Rust：

1. 打开 GitHub 的 [最新 Release](https://github.com/FrogK1ng/practice-questions-platform/releases/latest)。
2. 在 Assets 下载最新的 `PracticeQuestionsPlatform_x.x.x_x64-setup.exe`（例如 v0.1.9 的 `PracticeQuestionsPlatform_0.1.9_x64-setup.exe`）。
3. 双击安装并打开“刷题平台”，在应用里导入自己的题库 JSON。安装按当前用户进行，不需要管理员权限；首次启动遇到 SmartScreen 未签名提示时，确认来自本仓库 Release 后选择“更多信息 → 仍要运行”。
4. 桌面版不需要联网使用（缺少 WebView2 时安装程序可能联网获取运行时），题库、进度、错题和设置都只保存在当前电脑的桌面应用数据中。

**桌面版与浏览器版的数据不互通**：桌面版使用自己的 WebView2 数据目录，与 `http://127.0.0.1:8088/` 等浏览器地址分开保存。切换到桌面版后需要重新导入题库 JSON，原浏览器里的练习进度不会自动迁移。完整下载、安装、升级、开发与故障排查说明见 [Windows 桌面版说明](docs/DESKTOP.md)。

> 如果 Release 链接打不开或提示 404，说明仓库目前还没有公开，或当前 GitHub 账号没有权限；需要仓库所有者把仓库改成 Public，或把你加为协作者后再下载。

## 当前可用

### 题库导入

- 选择 `.json` 文件，按 UTF-8 严格解码并解析标准 JSON。
- 按 `practice-questions-bank` v1 / v2 规范对整份文件校验：版本与格式、必填字段、未知字段、ID 唯一性、章节 / 知识点引用、选项与答案的形状和引用、顺序与难度范围、选项数量等。
- 校验失败时显示错误条数、字段路径（如 `$.questions[0].answer`）以及涉及题目的 `id`；JSON 语法错误附行列。整份不写入，已有题库保持不变。
- 校验成功后展示科目名、科目 id、章节数、知识点数、总题数，以及单选题 / 多选题 / 判断题 / 填空题 / 简答题各自题量，并保存到当前浏览器的 IndexedDB。
- 再次导入相同 `subject.id` 时，先对比并展示科目名、各题型题量、题目新增 / 删除 / 修改 / 未变数量；用户确认后才替换，取消则不改动现有数据。
- 同一浏览器可保存多个科目；旧版数据库升级不会丢失已导入题库。
- 首页导入区的“查看 JSON 格式要求”会打开格式说明：列出文件编码、顶层 / 科目 / 章节 / 知识点 / 题目字段、五种题型（含 `fill_blank` 填空题）的 `answer` 写法、常见校验规则，并可下载含五种题型的 v2 示例题库。说明顶部有 **“复制格式要求（给 AI）”**：一键复制完整要求、给 AI 的提示词和示例 JSON，方便交给 AI 生成符合要求的题库。说明的完整版见 [数据格式规范](docs/DATA_SCHEMA.md)。

### 独立填空题类型

- 题型新增 `fill_blank`（填空题），不再归入简答题。练习范围、错题本、题库浏览、随机组卷和试卷蓝图都可以只筛选填空题，单独练习和复盘。
- 填空题与简答题一样采用“参考答案 + 自评”：提交后对照参考答案，自评“会 / 模糊 / 不会”；不自动判分，也不伪造评分。参考答语可能包含多个空的顺序或可接受写法，原文照录。
- 题库包支持 **schemaVersion 2**：v2 新增 `fill_blank`；旧的 schemaVersion 1 文件仍兼容（v1 只能用原来的四种题型）。公开的 [demo-bank-v2.json](docs/examples/demo-bank-v2.json) 含五种题型示例。
- IndexedDB 升级到 **v5**：之前通过 `.private.json` 导入的旧版归一化题库中，原类别标签为“填空题”的 `short_answer` 会在打开应用时自动迁移为 `fill_blank`，题库、练习、错题、已做标记、蓝图和试卷均保留。其他简答题不会被改动。

### 练习范围与四种模式

- 从本地题库进入“选择练习范围”，按题型、章节、知识点多选；同一维度内为“任一”，不同维度为“同时满足”；不选即不限。每个选项旁实时显示命中题量，空范围会明确提示并禁用开始。
- 选好范围后选择模式：顺序（规范顺序：先按章节 `(order, id)`，再按题目 `(order, id)`）、倒序（规范顺序整体反转）、乱序（新一轮开始时随机打乱，一轮不重复）、自定义（在筛选候选中逐题加入，可上移、下移、移除，按指定顺序作答）。自定义已选列表不受之后筛选变化影响。
- **打乱选择题选项**：选择范围页新增复选框（默认关闭）。开始新一轮时随机排列单选题、多选题的选项显示顺序并随会话保存；刷新、退出或继续不会重新打乱。每道有 2 个及以上选项的题都会实际改变顺序；内容、存储的选项 id、答案与解析原文不变，显示的选项字母按新顺序重排（快捷键 A–D 对应当前显示位置），判分仍按原选项 id。解析原文中的字母可能按原题顺序，界面会提示以选项内容为准；判断题和文字题不受影响。
- 一轮内不重复题目；乱序把本轮的随机顺序存入会话，退出或刷新后再继续不会重新打乱。已有未完成会话时可在范围页继续，或明确提示后开始新会话替换该科目的进度；错题记录不清空。
- 一次一题；单选题和判断题按相等判分，多选题所选集合与答案完全一致才正确（无部分分）。答错后在题目下方立即显示正确答案与解析；无解析时明确显示“本题暂无解析”。答对可主动展开解析。
- 简答题提交前不展示参考答案；提交后展示参考答案与评分要点 / 解析，再自评“会 / 模糊 / 不会”。“模糊 / 不会”自动记入错题记录，不做自动判分。自评后仍可点击其它结果改评；改评会同步更新统计与错题记录。误选后由“模糊 / 不会”改回“会”会撤回本次作答的错题计数；同一题在“模糊 / 不会”之间切换不重复计数，之前已存在的错题不会因此被自动清除。
- 练习进度、当前题、已答记录与自评保存在 IndexedDB；退出或刷新后可继续。完成一轮后展示各类统计，可只重做错题、按相同模式再练或重新选择范围；乱序“再练一轮”会重新打乱。
- 答对不会自动把题移出错题记录；错题记录按 `科目 id + 题目 id` 保存，重新开始或再次练习同一范围不会清空。
- 桌面和约 375px 手机宽度可用，键盘可操作且有可见焦点。

### 错题本

- 练习中答错客观题或自评“模糊 / 不会”后自动进入错题本；答对不会自动移出。
- 从本地题库标题旁的“错题本”入口进入；按科目切换，按题型、章节、知识点多选筛选，并实时显示符合当前筛选的错题数。
- “开始错题练习（N 道）”按当前筛选结果以顺序模式开始新一轮；“重做这道题”只练这一道。若该科目已有未完成练习，会显示替换提示（错题记录不受影响）。
- 每张错题卡片显示题型、章节、标签、题干预览、上次结果与累计需复习次数，列表不显示答案与解析。
- 每题可手动“标记已掌握”或“移出错题本”，两者都会移出错题本并保存处理时间与方式；之后若又答错或自评没把握，会重新进入错题本。当前片没有已掌握 / 已移除归档页或手动恢复按钮。

### 组卷与考试

- 本地题库标题旁新增“组卷”入口。可按条件快速随机组卷：选择题库、试卷标题、单一题型、章节 / 知识点范围、题目数量、每题分值、出题顺序（乱序 / 顺序 / 倒序）、可选建议时长，以及“打乱选择题选项”复选框（默认关闭）。
- 随机组卷成功时会同时保存一份可复用的蓝图；题量不足时整卷不生成、不保存蓝图或半份试卷，并指出大题 id、需要题数、可用题数和缺口。同一道题不允许跨节重复，候选不足不会用其他题顶替。
- 也可导入自定义多节蓝图：选择 `.json` 文件（严格 UTF-8）或粘贴 JSON。校验包含结构、未知字段、id 重复、分值小数位、难度边界和引用不存在的章节 / 知识点等；`totalPoints`、题目正文或题目 id 列表等字段会被拒绝。校验和引用都通过后才保存在本地，可删除。
- 蓝图每节可分别设置名称、题型、范围、题量、每题分值与节内顺序；各节按数组顺序贪心抽题，随机无放回，`seed` 可复现；选出后再按节内 `sequential` / `reverse` / `random` 排列。蓝图可选 `shuffleOptions: true` 打乱单选 / 多选选项顺序，生成时把各题顺序写入试卷并随试卷保存（相同 seed 复现同一顺序）；导入、保存和再次生成均生效。蓝图省略 `seed` 时由程序生成并保存在试卷实例里。
- 每科保留最近一份当前试卷；同科再次生成会先确认替换（已有作答进度或已交卷成绩会被新试卷替换）。蓝图预览只显示结构、题量、分值与顺序，不显示答案。
- **考试模式**：作答时只显示题干与选项，不显示对错、答案或解析；当前题号与答案实时保存在本机，刷新或退出后可从“组卷”的当前试卷继续。交卷前可自由跳题、修改答案，顶部显示已答数量。
- “交卷”前先确认并显示未作答题数；交卷后锁定答案并自动判分。结果页给出当前或最终得分、各统计项，并可逐题查看正确答案与解析。客观题判分规则与练习一致；简答题、填空题交卷后显示参考答案并自评，“会”得该题满分，“模糊 / 不会”得 0 分，自评后可改评并同步更新成绩。仍有题未自评时显示“当前得分”，全部自评后显示“最终得分”。
- 交卷 / 自评会同步更新错题记录：答错的客观题和自评“模糊 / 不会”的简答进入错题本，答对不会自动移出；未作答题目按 0 分计，不写入错题本。
- `timeLimitMinutes` 目前保存并显示为“建议时长”，**不会强制倒计时或到点自动交卷**（限时强制交卷在 M2）。若题库更新导致试卷引用不存在的题目，旧试卷会被标记为无法继续，需重新组卷。

### 题库浏览、已做标记与体验设置

- 本地题库标题旁有“题库”入口（每张题库卡也有“查看题库”）。可以按题型 / 章节 / 知识点筛选，搜索题干、题目 id 或来源，按“全部 / 只看未做 / 只看已做”查看，并展开每道题查看选项、答案与解析。列表不执行或渲染题目中的 HTML。
- 每道题右上角有“已做过”复选框，可手动标记或解除；状态保存在本地并立即生效。**自动标记**：练习中客观题提交后、简答题完成自评后，考试中交卷的客观题、完成自评的简答题都会自动记为已做过；未作答不标记。已有学习记录会在数据库升级时回填为已做过。标记独立于错题本：标记不会清除错题，答对也不会自动解除标记。
- **组卷和练习范围都默认排除已做过**：随机组卷、已保存蓝图在抽题前，以及“选择练习范围”在题量统计和候选题生成前，都会排除已做过标记的题目；两处各有一个“无视已做标记”复选框，开启后即可让已做题参与该次组卷或练习（不修改标记）。练习范围页的开关默认关闭、不持久化，只影响接下来开始的练习，不改变正在进行的会话；排除后题量不足仍按整卷失败并报告缺口。已生成的当前试卷不受之后改标记影响。读取已做标记失败时，练习范围页会提示并禁用开始，可重试。
- 在练习范围页，自定义已选列表里若含有已做题目，未勾选“无视已做标记”时会被排除出本次作答；重新勾选不会自动恢复此前被移除的项，可在候选中重新加入。进入已有未完成练习仍可继续原来的题目与进度。
- 右上角“设置”按操作提供 **11 个快捷键**：下一题、提交答案、单选题 / 多选题的选项 A / B / C / D、判断题“正确 / 错误”、自评“会 / 模糊 / 不会”，全部默认未绑定。每一项都可以“录入 / 更改 / 清除”，支持单个按键或 Ctrl / Alt / Shift / Win 组合键；Esc 取消录入，Tab 与 Esc 不能绑定。**不会同时启用的操作可以共用一个按键**：下一题与提交答案；提交答案与三个自评结果；自评结果与选择题选项 / 判断题；选择题选项与判断题。会同时可用的操作不能共用，例如三个自评结果彼此之间、自评与下一题（自评后仍可能改评）、选项 A 与选项 B、正确与错误、提交答案与选项 A、下一题与选项 A；录入冲突键会自动从原操作清除并提示。下一题用于练习、考试作答和考试复盘；提交答案只在练习里生效；自评快捷键在练习提交后和考试交卷后的复盘页生效，可用来首次自评或改评；选项和判断题快捷键在练习与考试作答中生效，启用选项乱序时 A–D 对应当前显示字母。焦点在文字输入中时不抢占普通输入，文字题要直接在输入框里提交需使用带 Ctrl / Alt / Win 的提交快捷键；按钮 / 选项上的空格、回车和单选组方向键仍保留原生操作；动作不可用或已作答锁定时不触发。设置后对应按钮的 `aria-keyshortcuts` 会标出绑定。
- **冬季雪花**默认开启，是覆盖全页、不可点击且对辅助技术隐藏的淡雪花动画；可在设置中关闭并记住。系统启用“减少动态效果”时自动隐藏。设置保存在当前浏览器 `localStorage`（不是题库数据）；清除站点数据会恢复默认。
- **版本更新公告**：首页原来的切片提示卡改为当前版本的公告卡，显示版本号、日期、标题和摘要；点击进入公告页，按时间倒序列出各版本的版本号、日期、新增功能和修复记录（没有修复项的版本会明确写“本版暂无修复记录”）。当前是 `v0.1.9`，历史记录从 `v0.1.0` 到 `v0.1.8`。版本数据源是 `src/data/releases.ts`，版本号与 `package.json` 一致，并有测试检查。

**尚未实现**：作答统计页与薄弱项、删除科目、进度备份导出、强制倒计时 / 到点交卷、多次考试历史、在应用内可视化编辑多节蓝图（重命名 / 复制 / 导出）、应用内 AI 组卷；不内置题目编辑器，也不解析 Word / PDF。题干 / 选项 / 答案 / 解析中的 Markdown 目前按纯文本安全显示（未渲染富文本或 HTML）。错题归档与手动恢复也尚未实现。

## 快速开始（浏览器 / 源码）

环境：Node.js >= 20.19.0；本片使用 Node 20.20.0、npm 10.8.2 验证。浏览器端测试默认使用本机 Chrome。运行或重新构建桌面版还需要 Rust 稳定版和 Windows MSVC 构建工具，见 [Windows 桌面版说明](docs/DESKTOP.md)。

```powershell
npm install
npm run dev
```

终端会打印本地开发地址，用浏览器打开即可。公开示例文件有 [docs/examples/demo-bank.json](docs/examples/demo-bank.json)（v1，四种题型）和 [docs/examples/demo-bank-v2.json](docs/examples/demo-bank-v2.json)（v2，五种题型含填空题）。

### 本地 Docker Desktop（日常推荐）

先启动 Docker Desktop，然后在 `D:\个人开发` 执行一次：

```powershell
docker compose up -d --build
```

打开 **http://127.0.0.1:8088/**。之后在 Docker Desktop 启动容器 `practice-questions-platform` 即可，不需要每次都开终端；也可以在项目目录运行 `npm run docker:up` 重新构建并启动。停止用 `npm run docker:down`，查看状态用 `npm run docker:ps`。容器只绑定本机 `127.0.0.1`，镜像只包含构建后的静态页面和 Nginx 配置，不包含 `private/` 或真实题库，也没有后端服务。

> **浏览器数据按访问地址隔离。** 题库、进度、错题、蓝图和试卷都保存在浏览器的 IndexedDB 里，不放在 Docker 容器中。Docker 固定地址 `http://127.0.0.1:8088/` 与 `http://127.0.0.1:4173/`、`http://localhost:5173/` 不共享数据。第一次打开 Docker 地址时，在首页选择并导入 `private\normalized\software-quality-assurance.private.json`；导入一次后，数据就保存在该地址当前使用的浏览器中。请始终使用同一个地址，不要混用 `localhost` / `127.0.0.1` 或不同端口；无痕窗口或清除站点数据会导致这些本地数据丢失，原始 JSON 请自行保留。

## 命令

| 命令 | 用途 |
| --- | --- |
| `npm install` | 安装依赖（生成并遵循 `package-lock.json`） |
| `npm run dev` | 启动 Vite 开发服务器 |
| `npm run typecheck` | 检查应用、配置和端到端测试的 TypeScript 类型 |
| `npm test` | 运行 Vitest 单元 / 组件测试（jsdom + fake-indexeddb） |
| `npm run test:watch` | 监听模式运行 Vitest |
| `npm run test:e2e` | 先构建生产包，再用 Playwright 在 Chrome 桌面（1280×900）和移动（375×812）视口跑导入、练习、错题本、组卷、考试与体验设置的浏览器端测试；默认需先释放 4173 端口 |
| `npm run build` | 类型检查并生成生产构建到 `dist/` |
| `npm run preview` | 本地预览生产构建（默认 `http://127.0.0.1:4173`） |
| `npm run check` | 依次执行类型检查、单元 / 组件测试和生产构建 |
| `npm run desktop:dev` | 启动 Vite 开发地址并打开 Tauri Windows 桌面窗口（需 Rust / MSVC） |
| `npm run desktop:build` | 构建 Windows x64 NSIS 桌面安装包到 `src-tauri/target/release/bundle/nsis/` |
| `npm run desktop:icon` | 从 public/favicon.svg 重新生成 Tauri 图标 |
| `npm run docker:up` | 构建镜像并在后台启动 Docker 容器（`http://127.0.0.1:8088/`） |
| `npm run docker:down` | 停止并移除容器与 Compose 网络（镜像和浏览器数据保留） |
| `npm run docker:ps` | 查看 Docker 容器状态与健康检查 |

Playwright 默认使用系统 Chrome；如本机使用 Edge，可在 PowerShell 中设置 `$env:PLAYWRIGHT_CHANNEL='msedge'` 后再运行 `npm run test:e2e`。如果要直接测试正在运行的 Docker 地址（不再启动 4173 预览服务），可运行：

```powershell
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:8088'
npx playwright test
```

不设置 `PLAYWRIGHT_BASE_URL` 时，测试仍使用原来的 4173 预览服务器。Docker 模式需要先 `npm run docker:up` 构建最新镜像。

## 目录结构

```text
Dockerfile               Node 构建阶段 + Nginx 运行阶段
compose.yaml             本地 Docker 服务与 127.0.0.1:8088 端口
.dockerignore            不把 private、依赖、构建输出和 src-tauri 送进 Docker 上下文
.github/
  workflows/desktop-release.yml  v* 标签 / 手动触发：构建 Windows 安装包并发布 GitHub Release
docker/
  nginx.conf             静态托管、健康检查与缓存策略
docs/
  PRODUCT.md            产品需求与 MVP 验收
  DATA_SCHEMA.md        题库包 / 试卷蓝图 / 当前运行时存储的数据契约
  DECISIONS.md          决策与实施记录
  GITHUB_SETUP.md       仓库地址、推送记录与提交前检查
  DESKTOP.md            Windows Tauri 桌面版的下载 / 安装 / 开发 / 发布说明
  examples/
    demo-bank.json      四种题型的原创示例题
    demo-bank-v2.json   含填空题的五种题型 v2 示例
    demo-paper.json     试卷蓝图示例
public/
  favicon.svg
src/
  App.tsx               导入、本地题库、练习 / 错题本 / 组卷入口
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
    SettingsDialog.tsx  快捷键与雪花设置弹窗
    ImportGuideDialog.tsx 首页题库 JSON 格式要求说明、一键复制给 AI 与示例下载
    OptionShuffleToggle.tsx 练习 / 组卷共用的“打乱选择题选项”复选框
    ChangelogScreen.tsx 首页版本更新公告与历次更新记录
    Snowfall.tsx        可关闭的装饰性冬季雪花
    useQuestionShortcuts.ts 多操作全局快捷键 hook
    useQuestionShortcuts.test.tsx
  domain/
    bank.ts             题库类型、题型标签与汇总
    validateBank.ts     整文件严格校验与定位错误
    parseBank.ts        UTF-8 / JSON 解析与语法错误位置
    jsonInput.ts        通用 JSON 解析与 UTF-8 错误定位
    blueprint.ts        试卷蓝图类型、严格校验与引用校验
    keyboard.ts         快捷键录入、匹配、显示、动作绑定与 aria 值
    questionShortcuts.ts 动作到选项 id / 判断值的映射
    optionOrder.ts      选项顺序的随机打乱、持久化与容错显示
    questionMarks.ts    已做标记记录与按科目收集
    bankDiff.ts         按稳定 id 比较题目变化
    practice.ts         筛选计数、顺序、判分、自评、会话与小结
    paper.ts            组卷抽题、种子随机、考试判分与自评
    *.test.ts           对应单元测试
  data/
    importGuidePrompt.ts 给 AI 的完整题库 JSON 要求与示例提示词
    releases.ts         版本更新公告数据（v0.1.0–v0.1.9）
    releases.test.ts
    desktopConfig.test.ts Tauri / Cargo / package 版本与发布配置校验
  storage/
    database.ts          IndexedDB v5 升级（保留旧数据、回填已做标记、拆分填空题）与 store 定义
    bankRepository.ts   本地题库（存储记录版本 1）
    practiceRepository.ts 练习会话与错题学习记录（记录版本 2，读取时迁移 v1）
    paperRepository.ts  蓝图、试卷与考试提交（记录版本 1）
    questionMarkRepository.ts 已做标记读写（记录版本 1）
    settingsRepository.ts 浏览器本地设置（localStorage）
    *.test.ts
  test/
    setup.ts            测试环境（fake-indexeddb、File.arrayBuffer shim）
    demoFixture.ts
tests/e2e/
  import.spec.ts        Chrome 桌面 / 移动视口导入测试
  practice.spec.ts      Chrome 桌面 / 移动视口练习、四种模式、错题本与刷新恢复测试
  paper.spec.ts         Chrome 桌面 / 移动视口蓝图、组卷、考试与刷新恢复测试
  experience.spec.ts    Chrome 桌面 / 移动视口快捷键、雪花、题库标记、练习排除、版本公告与导入说明测试
src-tauri/               Tauri v2 桌面壳（Cargo.toml、tauri.conf.json、Rust 入口、桌面应用图标）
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
- **Docker 只托管静态前端。** 镜像的运行阶段只有 Nginx 与 `dist/`；`.dockerignore` 排除 `private/`、`*.private.*`、依赖、构建输出和 `src-tauri/`。浏览器数据仍然存在用户浏览器的 IndexedDB 中（按访问源隔离），不是在容器卷里；停止、删除或重建容器不会删除浏览器里的题库和进度，清除站点数据也不会影响原始 JSON。桌面安装包仍从 GitHub Releases 获取，Docker 镜像不负责构建它。
- 真实资料已按 [D-008](docs/DECISIONS.md#d-008-真实资料的离线归一化映射) 在本地离线归一化：原选择题按答案拆为单选 / 多选；填空题为独立 `fill_blank`，其余简答、分析 / 设计 / 案例类为 `short_answer` 自评；原类别保留在 `tags`、原题号写入 `source`；没有编造知识点或解析。转换脚本、转换报告和规范化 JSON 仅在 `private/`，已通过导入器与生产构建的浏览器导入验证，未进入仓库或构建产物。
- 题库与学习记录只保存在当前浏览器或桌面版的 WebView2 数据目录：IndexedDB 数据库 `practice-questions-platform`，数据库版本为 5（从 v1/v2/v3 升级会保留原有 store，并新增 `paperBlueprints`、`paperExams`、`questionMarks`；从 v3 升级时按既有学习记录回填自动“已做过”标记；从 v4 升级到 v5 时，把原类别为“填空题”的旧 `short_answer` 改为独立 `fill_blank` 并把该题库升为 schemaVersion 2）。`banks` 记录为 `storageVersion: 1`（其 `bank` 可为 schemaVersion 1 或 2）；练习会话与学习记录为 `storageVersion: 2`，会话可选保存 `optionOrders`（打乱后的选择题选项 id 顺序）；蓝图、试卷与已做标记记录为 `storageVersion: 1`，蓝图可选 `shuffleOptions`，试卷可选保存 `optionOrders`。快捷键与雪花偏好另存在 localStorage 的 `practice-questions-platform.settings.v1`（键名沿用旧名，内部 schema 为 v3：11 个操作各自的空绑定与 `snowEnabled: true` 为默认；读取旧 v2 保留原有 8 个绑定并补上三个未绑定自评键，旧 v1 的下一题快捷键和雪花偏好也会迁移保留）。桌面版（Tauri WebView2）与浏览器（包括 Docker 地址）各自拥有独立数据目录，不共享 IndexedDB / localStorage；清除站点数据会丢失本地题库、练习进度、错题、蓝图、试卷、已做标记和设置；原始文件请自行保留。没有账号、后端、云同步或上传。
- **题目的 `id` 是稳定身份。** 科目按 `subject.id` 识别，题目变化按 `question.id` 对比；练习进度与错题记录也按 `subject.id + question.id` 关联，不用题号下标、题干或数组位置。题库更新时，已被删除的题会从练习会话中移除，仍存在题目的记录保留。
- 第一版范围（静态 Web、本地存储、无账号 / 后端、多选集合完全一致才得分、参考自评、AI 只生成蓝图）已得到项目所有者确认，记录在[关键决策记录](docs/DECISIONS.md)。新出现的数据 / 范围问题不会在实现中悄悄决定。
- `docs/examples/` 是原创或纯格式示例；`private/` 内容不用于测试快照或公开构建产物。本片练习页面把文本按 React 文本节点与 `white-space: pre-wrap` 渲染，不解析 HTML，因此不会执行题干、选项、答案或解析中的标签 / 脚本；富文本 Markdown 渲染尚未实现。

## 文档导航

| 文档 | 回答什么问题 |
| --- | --- |
| [产品需求文档](docs/PRODUCT.md) | 给谁用、解决什么、第一版做哪些、怎样算做完 |
| [数据格式规范](docs/DATA_SCHEMA.md) | 题库包、试卷蓝图怎么写，当前运行时保存什么 |
| [关键决策记录](docs/DECISIONS.md) | 为什么先做网站、为什么不做后端、AI 在组卷中负责什么 |
| [GitHub 仓库设置](docs/GITHUB_SETUP.md) | 远端地址、已执行的初始化推送与安全提交检查 |
| [Windows 桌面版说明](docs/DESKTOP.md) | 如何下载安装桌面版、数据位置、本地构建与 GitHub 自动发布 |
| [AGENTS.md](AGENTS.md) | 给后续参与开发的 AI 的项目手册和协作规则 |
| [示例题库](docs/examples/demo-bank.json) | 一份包含四种题型的原创示例题库 |
| [v2 示例题库](docs/examples/demo-bank-v2.json) | 包含填空题（fill_blank）的五种题型示例 |
| [示例试卷蓝图](docs/examples/demo-paper.json) | 一份可直接对照理解的组卷结构示例 |

## 许可证

尚未选择。私有阶段不添加许可证；准备公开时再决定程序许可证。题库内容的授权与程序许可证分开处理。
