# GitHub 仓库设置与推送记录

- 项目仓库：<https://github.com/FrogK1ng/practice-questions-platform>
- 本地目录：`D:\个人开发`
- 远端名：`origin`；默认及跟踪分支：`main`

> 2026-12-25：项目所有者提供了上述仓库地址。当时远端还是空仓库；本轮已将公开基线提交推送到 `main`，之后每个已验证的垂直切片继续提交到同一分支。仓库可见性未在浏览器登录状态中确认；未登录访问返回 404，对私有仓库是正常结果。无论可见性如何，真实资料都不进入 Git。

> 2026-12-27：通过已认证的 GitHub API 核对，仓库 `private=true`，所有者具备 `admin` / `push` 权限；匿名访问仍返回 404。Release 继承仓库可见性，所以外部室友要直接下载 Windows 安装包，需要所有者自行把仓库设为 Public，或将其加为协作者。桌面发布与应用内说明不会自动改变仓库可见性，也不会修改许可证。

## 1. 仓库约定

| 项目 | 当前值 / 建议 |
| --- | --- |
| 所有者 | `FrogK1ng` |
| 仓库名 | `practice-questions-platform` |
| 默认分支 | `main` |
| 远端地址 | `https://github.com/FrogK1ng/practice-questions-platform.git` |
| 可见性 | 由项目所有者在 GitHub 上控制；不在公开文档中假设 |
| 许可证 | 尚未选择；私有阶段不添加 |
| 提交范围 | 源码、测试、公开文档与原创示例题 |
| 永不提交 | `private/` 真实资料、`*.private.*`、构建产物、依赖、本地测试输出、密钥 |

`.gitignore` 已忽略 `private/`、`*.private.json`、`*.private.xlsx`、`*.private.docx`、`*.private.pdf`、`node_modules/`、`dist/`、`test-results/`、`playwright-report/` 和本地环境文件。`private/` 中保存着真实资料、离线转换脚本与规范化 JSON，它们只在本机存在。

## 2. 已经执行的初始化与推送

2026-12-25 在 `D:\个人开发` 执行过（等价命令）：

```powershell
git init -b main
git remote add origin https://github.com/FrogK1ng/practice-questions-platform.git
git add .
git commit -m "feat: add import, practice modes, and wrong book"
git push -u origin main
```

该基线提交包含已完成的前三个切片。后续提交继续推送到 `origin/main`。2026-12-27 起，推送 `v*` 版本标签（例如 `v0.1.9`）或在 Actions 手动运行 “Build Windows desktop installer”，会由 `.github/workflows/desktop-release.yml` 在 Windows runner 上构建 Tauri 安装包并发布到 GitHub Releases。自动发布使用 Actions 自带的 `GITHUB_TOKEN` 与 `contents: write` 权限，不需要额外的 PAT 或签名密钥；详细流程与限制见 [Windows 桌面版说明](DESKTOP.md)。

日常提交 / 推送前先核对：

```powershell
git status --short
git diff --name-only
git check-ignore -v private\some-bank.private.json
```

`git check-ignore` 应指出 `private/` 被忽略。提交前用 `git diff --cached --name-only` 再确认一次：不应出现 `private/`、`node_modules/`、`dist/`、`test-results/` 或任何带真实题干 / 答案的测试快照。不要使用 `git add -f` 绕过忽略规则。

推送命令（通常只在提交后执行）：

```powershell
git push origin main
```

## 3. 以后公开代码时

- 确认仓库里**从来没有**提交过真实教材题目、老师答案、个人信息或密钥。只删除最新版本不够，旧提交仍在历史里。
- 确认示例题库是原创的，或者已经获得明确授权。
- 在 GitHub 仓库的 `Settings → General → Danger Zone → Change visibility` 中调整可见性。公开前先在本地运行 `git log --all --stat` 检查历史提交过的文件。
- 添加 `LICENSE` 文件（例如 MIT，或希望网络服务修改版也开源时的 AGPL-3.0）。具体选择由项目所有者决定。
- 私有仓库可使用支持私有仓库的静态托管；公开 GitHub Pages 通常要求仓库公开。站点可访问不代表题库适合公开，真实资料仍应单独控制访问权限。

## 4. 长期结构

```text
公开 / 可共享：程序代码 + 文档 + 原创示例题 + 导入模板
只在本机：真实题库、老师答案、学习进度（或另放于不公开的私有仓库）
```

第一版先使用一个仓库管理代码和文档即可，不必现在就拆成多个仓库。真实题库不进代码仓库是硬边界。
