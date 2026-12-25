# GitHub 仓库设置与首次推送

以下对应 GitHub“创建新存储库”页面（`https://github.com/new`）的选项。本文写于 2026-12-25。本地目录目前尚未 `git init`，本轮按要求未推送；远端仓库是否已创建及其可见性未核验。以后实际操作时以页面当前文案为准。

## 1. 页面选项怎么选

| 页面选项 | 建议选择 | 原因 |
| --- | --- | --- |
| 所有者（Owner） | `FrogKing` | 截图中的个人账号 |
| 仓库名称 | `practice-questions-platform` | 简短、描述清楚，符合小写加连字符的命名习惯；“刷题平台”翻成英文不必追求逐字对应 |
| 描述（Description） | `支持自建题库、分类刷题、错题回顾和自定义组卷的刷题平台` | 比只写“刷题平台”更容易让别人看懂；创建后也能改 |
| 选择可见性 | **私人（Private）** | 现阶段文档和以后真实题库都可能涉及未公开资料；先私有最稳妥 |
| 从模板开始 | **无模板** | 全新项目，不需要模板 |
| 添加 README | **关（Off）** | 这里已经准备好本地 `README.md`；若远端也初始化一个，首次推送会增加合并步骤 |
| 添加 `.gitignore` | **没有 `.gitignore`** | 本地已准备 `.gitignore`（包含 `private/`）；不要重复生成 |
| 添加许可证 | **无许可证（No license）** | 私有阶段先不选；准备公开代码时再决定，避免初始表单额外生成提交 |
| 选择哈希算法 | **保持默认 SHA-1** | 不需要切换预览版 SHA-256；正常使用默认即可 |

三个“初始化”选项（README、`.gitignore`、许可证）建议都留空，这样远端是一个空仓库，可以在本地完成第一次提交后直接推送。创建后页面会显示 Quick setup 提示，这是正常的。

### 如果出现“无法确认可用性”

截图里仓库名下方提示“无法确认可用性”，这通常表示 GitHub 当时没能完成名称可用性检查（网络、代理、请求限流或页面翻译干扰等），**并不等于名字已经被占用**。可以：

1. 刷新页面或重新输入一次仓库名，让它重新检查；
2. 确认网络或代理可正常访问 GitHub；
3. 若创建时 GitHub 真的提示重名，再换一个名称，例如 `selfhosted-quiz-platform`、`question-practice-platform`；
4. 不必因为这一条提示就改选 SHA-256 或随便加随机后缀。

## 2. 创建后首次推送（尚未执行）

仓库创建好之后，在 `D:\个人开发` 中初始化本地仓库并推送。先确认 Git 已安装，并设置过提交者信息（只需一次）：

```powershell
git config --global user.name "你的名字"
git config --global user.email "你的 GitHub 邮箱"
```

然后执行：

```powershell
cd D:\个人开发
git init -b main
git add .
git commit -m "feat: 完成题库 JSON 导入与校验切片"
git remote add origin https://github.com/FrogKing/practice-questions-platform.git
git push -u origin main
```

推送前建议先看一眼：

```powershell
git status --short
git check-ignore -v private\some-bank.json
```

第二条命令应能显示 `private/` 被忽略；如果真实题库还没放进 `private/`，请确认其它任何路径下都没有误放将被提交的题库、老师答案或扫描件。

> 本文档没有替项目所有者执行 `git init` 或 `git push`。若仓库名后来改了，请把 remote 地址里的仓库名同步改掉。

## 3. 以后公开代码时

- 确认仓库里**从来没有**提交过真实教材题目、老师答案、个人信息或密钥。只删除最新版本不够，旧提交仍在历史里。
- 确认示例题库是原创的，或者已经获得明确授权。
- 在 GitHub 仓库的 `Settings → General → Danger Zone → Change visibility` 中改为 Public。公开前最好先在本地用 `git log --all --stat` 检查历史提交过的文件。
- 添加 `LICENSE` 文件（例如 MIT，适合希望别人自由使用的工具；如希望别人改了并部署成网络服务也必须开源，可考虑 AGPL-3.0）。具体选择由项目所有者决定。
- 免费 GitHub Pages 一般要求仓库公开（或付费方案）；使用私有仓库部署时可选支持私有仓库的静态托管服务。无论哪种，站点可被互联网访问不代表题库适合公开，重要资料仍应单独控制访问权限。

## 4. 更稳妥的长期结构

如果以后想让同学用你的工具、但不想公开真实题库：

```text
公开仓库：程序代码 + 文档 + 原创示例题 + 导入模板
私有位置：你的真实题库、老师答案、学习进度（或使用不公开的私有仓库）
```

第一版先用一个私有仓库把文档和代码管好即可，不必现在就拆成多个仓库。
