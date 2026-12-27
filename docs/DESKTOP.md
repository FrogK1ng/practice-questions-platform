# Windows 桌面版（Tauri）

从 **v0.1.9** 开始，除了浏览器版和 Docker 版，也可以在 GitHub Releases 下载 Windows 桌面安装包。桌面版仍然使用同一套 React 前端和本地数据逻辑，只是由 Tauri v2 包装成一个独立窗口和桌面程序。

## 下载与安装

1. 打开 [GitHub Releases](https://github.com/FrogK1ng/practice-questions-platform/releases/latest)。如果打不开或提示 404，说明仓库还没有公开，或当前 GitHub 账号没有访问权限；见下方“GitHub 权限”。
2. 在 **Assets** 下载最新的 Windows 安装包，例如 `PracticeQuestionsPlatform_0.1.9_x64-setup.exe`（实际文件名以 Release 页面为准）。
3. 双击安装。安装按当前 Windows 用户进行，不需要管理员权限，也不需要 Docker Desktop、Node.js、Rust 或 Visual Studio。
4. 从开始菜单或桌面快捷方式打开“刷题平台”，然后在应用内导入自己的题库 JSON。

默认安装目录是 `%LOCALAPPDATA%\刷题平台`，其中有 `shuati.exe` 与 `uninstall.exe`，并创建开始菜单和桌面快捷方式；也可以在 Windows 的“设置 → 应用”中卸载。

**系统要求**

- Windows 10 / 11 x64。
- 使用系统的 WebView2 运行时；Windows 11 通常已自带。缺少 WebView2 时，安装程序会引导下载安装（需要联网）；也可提前安装 Microsoft Edge WebView2 Evergreen Runtime。
- 当前只构建和验证了 Windows x64。macOS、Linux 和 Windows ARM 需要另外增加 runner 与构建验证，暂不在本版范围内。

**未签名提示**：安装包目前没有代码签名。Windows SmartScreen 可能显示“Windows 已保护你的电脑”；确认文件来自本仓库 Releases 后，可以选择“更多信息 → 仍要运行”。不要从第三方网盘或陌生链接下载。

## 桌面版的数据在哪里

- 与浏览器版一样，题库、练习进度、错题、已做标记、蓝图、试卷和设置全部保存在本机，不发送到任何服务器；不需要账号或后端。本机实测的桌面版 WebView2 数据目录是 `%LOCALAPPDATA%\com.frogk1ng.practicequestions`；删除它会丢失桌面版全部学习数据（原始题库 JSON 请另行保留）。
- 桌面版使用 Tauri 的 WebView2 数据目录，**不与浏览器中 `http://127.0.0.1:8088/` 等地址共享 IndexedDB / localStorage**。从 Docker 版或开发地址迁移到桌面版时，需要在新应用内重新导入题库 JSON；浏览器里的练习进度、错题和设置不会自动出现。
- 桌面版与浏览器数据相互独立；卸载或升级应用不会影响浏览器版的数据，但不要自行删除桌面版的数据目录。重要题库原文件请自行保留，本版尚未提供进度备份导出。
- 本版没有账号、云同步、排行榜或自动更新。需要更新时，下载新的 Release 安装包覆盖安装即可（相同应用 identifier 继续使用同一数据目录）。

## GitHub 权限与发布

- 仓库截至 v0.1.9 发布时为 **私有（private）**。私有仓库的 Release 只对有权限的 GitHub 账号可见；要让室友直接用浏览器点开 Release 下载，需要仓库所有者先在 GitHub 仓库设置里把可见性改为 Public，或把对方加为协作者后让其登录。
- 公开前请再次确认提交历史和构建产物中没有 `private/` 的真实题库、答案、解析或扫描件；本项目的公开源码和示例只使用原创示例题。
- Release 页面由 GitHub Actions 工作流生成；工作流构建 Windows 安装包并附到对应 tag，不包含 `private/`。

## 从源码开发桌面版

首次准备（当前 Windows 开发机已安装）：

1. Node.js >= 20.19.0。
2. 通过 rustup 安装稳定版 Rust MSVC 工具链（`x86_64-pc-windows-msvc`）。
3. Visual Studio（Desktop development with C++ / MSVC 工具链和 Windows SDK）。
4. Microsoft WebView2 Runtime（Windows 11 自带）。
5. 在仓库根目录执行 `npm install`。Tauri CLI 是 `devDependencies` 中的 `@tauri-apps/cli` 2.13.1，不需要全局安装。

常用命令：

```powershell
npm run desktop:dev    # 启动 Vite 开发地址并打开 Tauri 窗口
npm run desktop:build  # 构建 Windows NSIS 安装包
npm run desktop:icon  # 从 public/favicon.svg 重新生成 Tauri 图标
```

构建结果在 `src-tauri/target/release/bundle/nsis/`；本机 v0.1.9 的安装包文件名为 `刷题平台_0.1.9_x64-setup.exe`，实测大小 1,989,130 字节（约 1.90 MiB，不含单独安装的 WebView2 Runtime）。GitHub Actions 通过 `assetNamePattern` 把上传到 Release 的资产名规范为 ASCII 的 `PracticeQuestionsPlatform_0.1.9_x64-setup.exe`（文件名不同，构建内容同类）。`src-tauri/target/` 和生成的 `src-tauri/gen/schemas/` 都被忽略，不进入提交。

桌面壳的关键配置在 `src-tauri/tauri.conf.json`：

- 同一份前端构建 `dist/`，`frontendDist` 为 `../dist`，构建前会执行 `npm run build`。
- Tauri 开发地址使用 `http://localhost:1420`，由 `npm run desktop:dev` 启动 Vite 到该端口。
- 包名 / 应用显示名为“刷题平台”，identifier 为 `com.frogk1ng.practicequestions`，Windows 产物为 NSIS `currentUser` 安装包。
- 桌面端未添加任何自定义 Rust 命令、shell / fs 插件或远程 API；权限文件只保留 Tauri 默认的 `core:default`。页面仍只从打包的本地静态资源加载，题库文件由用户在文件选择框中自行选择。
- Tauri CLI、`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json` 与前端版本必须同步；`src/data/desktopConfig.test.ts` 会检查版本、构建配置和工作流的关键点。

## 后续迭代与自动发布

日常修改仍然只改 React 前端；浏览器测试、Docker 和桌面版使用同一份 `src/`。建议流程：

1. 修改功能并更新 `src/data/releases.ts`、`package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 中的版本（在 Windows 上运行一次 `npm run desktop:build` 时一并更新 `src-tauri/Cargo.lock`）。
2. 运行 `npm run check`，需要时再运行 `npm run test:e2e` 和 `npm run desktop:build`。
3. 提交并推送 `main`，然后推送版本 tag，例如 `git tag v0.1.9; git push origin v0.1.9`；也可以在 GitHub Actions 页面手动运行 “Build Windows desktop installer”。
4. `.github/workflows/desktop-release.yml` 会在 `windows-latest` 上安装 Node 20、Rust stable，执行 `npm ci` 后用 `tauri-apps/tauri-action@v0` 构建 NSIS 安装包，并以 `v__VERSION__` 创建 / 更新 GitHub Release、附加 Assets 和安装说明。
5. 在 GitHub 的 Actions 与 Releases 页面确认安装包已经上传，再重新下载安装确认启动。当前没有自动更新器或签名证书；如果以后要提供自动更新，需要另外设计签名密钥和更新流程。

本地构建和 CI 的版本标签必须一致：Tauri 的 `version` 与 `package.json` 相同，tag 用 `v` 前缀。发版前不要修改 `private/` 的内容或把真实资料加入公开 Release。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| Release 页面 404 或无法下载 | 仓库当前是私有，对方没有权限；把仓库改为 Public 或加协作者。 |
| 安装 / 启动时 SmartScreen 拦截 | 安装包未签名；确认来自本仓库 Release 后选择“更多信息 → 仍要运行”。 |
| 打开后空白或提示缺少 WebView2 | 安装 Microsoft Edge WebView2 Runtime；Windows 11 通常已有。 |
| 浏览器版里的题库和进度不见了 | 桌面版与浏览器数据目录不同，需要重新导入题库 JSON；进度不会自动迁移。 |
| 安装后想升级 | 下载新的 Release 安装包再次安装，不要删除应用数据目录。尚无自动更新功能。 |
| 本地 `desktop:build` 找不到链接器 | 确认已安装 Visual Studio 的 Desktop development with C++ / MSVC 和 Windows SDK；重新打开终端后 `cargo --version` 应能看到 Rust。 |

更基础的网页 / Docker 使用见 [README](../README.md)，数据格式见 [DATA_SCHEMA.md](DATA_SCHEMA.md)，决策记录见 [DECISIONS.md](DECISIONS.md)。
