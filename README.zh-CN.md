<p align="center"><img src="src-tauri/icons/128x128.png" alt="" width="88"></p>

# Kestrel

**一个桌面客户端，管理 Git 和 Subversion（SVN）项目。**

用 Git 写代码，用 SVN 管理美术资源？在 Kestrel 里切换工作区，就能逐块暂存代码、拖动滑块对比图片，或追溯某一行的修改记录。已有的仓库和工作副本可以直接打开。

免费开源 · macOS、Windows、Linux · 中文和英文界面

[**从源码运行**](#开发) · [关注版本发布](https://github.com/cshunke/kestrel/releases) · [反馈问题](https://github.com/cshunke/kestrel/issues) · [English](README.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/ui-preview/working-copy-dark.png">
    <img src=".github/ui-preview/working-copy-light.png" alt="Kestrel 工作副本视图：变更文件列表与并排差异对比" width="900">
  </picture>
</p>

## 用 Kestrel 处理日常改动

- **把一次修改拆成几次 Git 提交。** 同一个文件里既修了 bug，又改了格式？只暂存修复相关的代码块，其余改动留在工作区。
- **看清 SVN 里的图片改动。** 并排查看两个版本，或拖动叠加滑块，检查图标边缘、间距和配色的变化。
- **合并前后都能核对改动。** SVN 支持先预演合并。遇到 Git 冲突时，可以对照双方版本，在中间一栏编辑合并结果。
- **按需使用 AI 助手。** 连接自己的 OpenAI 兼容服务，审查选中的改动、起草提交信息或总结版本记录。

## 截图

| | |
| --- | --- |
| ![命令面板](.github/ui-preview/command-palette.png)<br>**命令面板** — 用 ⌘K 切换工作区、标签页并执行常用操作 | ![SVN 版本日志](.github/ui-preview/svn-log.png)<br>**SVN 日志** — 浏览版本记录并预览单文件差异 |
| ![Git 提交历史](.github/ui-preview/git-history.png)<br>**Git 历史** — 分支图谱与任意提交详情 | ![Git 变更视图](.github/ui-preview/git-changes.png)<br>**Git 变更** — 暂存/取消暂存文件与代码块 |

## 打开项目

先安装项目所需的命令行工具（`git` 或 `svn`），再按[开发说明](#开发)启动 Kestrel。

| 项目位置 | 操作 |
| --- | --- |
| 本地已有项目 | 选择 **工作区 → + → 本地目录**。选中 Git 子目录也会打开仓库根目录。 |
| Git 仓库 | 选择 **Git 克隆**，输入仓库 URL 或本地路径，目标目录应为空或尚未创建。 |
| SVN 仓库 | 在远程仓库浏览器中选中要检出的目录，选择 **检出**。 |

Git 沿用系统 Git 的凭据助手或 SSH 代理。SVN 书签和凭据单独管理。缺少版本控制类型的旧工作区按 SVN 处理。

## 功能参考

<details>
<summary>工作区、设置与 AI 助手</summary>

- **命令面板**（⌘K）：切换工作区、仓库或标签页，并执行更新、提交、分支/合并、暂存区（Shelves）、健康检查、在文件管理器中显示、在终端中打开，或查看工作副本图等常用操作。
- **设置**（⌘,）：浅色 / 深色 / 跟随系统主题、强调色、应用图标、语言（English、简体中文、跟随系统）、字体大小、默认视图与差异模式、全局忽略规则、外部 diff / 合并 / 编辑器 / 终端工具、SVN 可执行文件路径、HTTP 代理，以及 AI 端点、模型和提示词模板。
- **应用更新**：**设置 → 关于** 显示当前版本，并从 GitHub Releases 检查新版本。发现更新后会在应用内自动下载安装，随后提示重启。Linux 上的应用内更新仅支持 AppImage。
- **实时文件监听**：当文件在 Kestrel 外部发生变化时自动刷新当前工作区。
- **AI 助手**（可选）：连接 OpenAI 兼容端点，API Key 保存在操作系统凭据存储中（macOS 钥匙串、Windows 凭据管理器、Linux Secret Service）。它支持生成提交信息、审查所选改动、总结版本记录、建议冲突解决方案，并通过工具访问工作区（状态、diff、日志、blame、属性、健康检查、暂存区、远程列表）来回答问题。

</details>

<details>
<summary>Git 分支、历史与冲突处理</summary>

- 分别查看已暂存和未暂存的文本与图片改动。暂存/取消暂存整个文件或单个 hunk，且不影响工作区。丢弃（Discard）会从索引恢复被跟踪文件并保留已暂存的编辑。
- 在提交信息输入框中按 **⌘ Enter** 提交索引内容。Amend 会替换最后一次提交；若输入框为空则保留原提交信息。
- 创建和切换本地分支，合并（快进或 `--no-ff`），将当前分支 rebase 到本地或远程分支，fetch，仅快进 pull，以及 push。首次推送没有 upstream 的分支时会在 `origin` 上设置 upstream。
- 打开 **Branches & Stash（分支与暂存）** 可搜索分支和标签、重命名本地分支、安全删除已合并分支，或创建跟踪远程分支的本地分支。选择分支名可直接查看其历史而无需切换分支。
- 暂存（Stash）已跟踪的修改，并可选择包含未跟踪文件。选择某个 stash 可按文件审查改动。Apply 保留 stash，Pop 在成功应用后删除，Drop 不应用直接删除。
- **History（历史）** 显示当前分支最多 100 个提交，或所有分支和标签，或指定引用。可按主题、作者或哈希搜索已加载的提交。拖动分隔条可调整提交图、更改文件和 diff 区域大小。
- 右键点击提交或打开其 **…** 菜单可复制完整哈希、检出分离 HEAD（detached HEAD）、cherry-pick、revert 或 reset。更改历史前请先提交或 stash 已跟踪的修改。Soft reset 保留索引，mixed reset 将索引恢复到所选提交，两者都保留工作区文件。
- 在三栏冲突编辑器（Ours / Result / Theirs + Base 检视、逐冲突与整文件选择、二进制和删除冲突处理）中解决 merge、rebase、cherry-pick 或 revert 冲突，然后选择 **Continue** 或 **Abort**。不支持 cherry-pick 和 revert 合并提交。

</details>

<details>
<summary>SVN 工作副本、图片对比与合并</summary>

- **三栏工作区**：工作副本 + 仓库双侧边栏、macOS 悬浮标题栏、浅色/深色主题切换。
- **工作副本**：平铺 / 目录树模式、状态筛选（`Changed`、`Conflicted`、`Unversioned`、`Locked`、`All`）、实时搜索、**Changelist（变更列表）** 分组、**锁定/解锁**、**清理（Cleanup）**，以及行内冲突解决（`Mine` / `Theirs` / `Resolved`）。
- **暂存区（Shelves）**：将所选文件或所有已修改的受版本控制文件保存为本地补丁，之后可恢复或删除。
- **体检（Health）**：工作副本摘要，包含版本号、混合版本与最后修改详情，以及已修改、新增、删除、冲突、缺失、未版本化、已锁定条目的计数。
- **提交检查**：提交对话框会在提交前提示建议性检查——大文件、冲突标记、行尾空白、混合换行符、缺少末尾换行、疑似密钥字符串和调试输出。警告不会阻止提交。
- **差异查看器**：并排与统一文本 diff，以及 PNG/JPG/WebP/GIF/SVG 资源的 **图片并排与叠加滑块** 对比。
- **提交 / 日志 / 追溯 / 仓库浏览**：带最近提交信息历史的勾选文件提交对话框、可搜索的版本日志（含单文件 diff）、逐行追溯，以及支持检出的远程仓库浏览器。
- **分支 / 切换 / 合并**：切换 URL、合并（支持 Dry Run 预览），以及创建分支/标签（`svn copy`）。
- **原生集成**：凭据保存在操作系统凭据存储中，在文件管理器中显示、在终端中打开，以及实时 **SVN 命令记录** 控制台。

</details>

## 开发

需要 Rust >= 1.85 与 Bun / Node.js >= 22。Git 项目需安装 `git`，Subversion 项目需安装 `svn`。集成测试套件会使用 Git、SVN 和 `svnadmin`。

- **macOS 12+**：无需额外系统包。
- **Windows 10/11**：MSVC Build Tools 与 WebView2 运行时（Windows 11 已预装）。
- **Linux**：Tauri 前置依赖（webkit2gtk-4.1、GTK3、librsvg、appindicator、`patchelf`），以及用于 Secret Service 凭据存储的 `libdbus-1-dev`。

```bash
bun install
make dev        # 启动 Kestrel 桌面应用（Tauri 2 + Vite）
make check      # 运行 TypeScript 类型检查 + Rust workspace 检查
make test       # 运行 Vitest + Rust Git/SVN 集成测试
make build      # 为当前操作系统构建原生安装包
```

`make build`（或 `bun run tauri build`）会为当前平台打包：macOS 生成 `.app` / `.dmg`，Windows 生成 MSI / NSIS，Linux 生成 `.deb` / `.rpm` / AppImage。Windows 上可直接使用 `bun run` 脚本，或在 Git Bash / WSL 中使用 `make`。

### 架构

```text
kestrel/
├── crates/kestrel-core/   # Rust Git 与 SVN CLI 引擎、工作区检测、凭据存储、配置
├── src-tauri/             # Tauri 2 外壳（macOS 悬浮标题栏、文件监听、系统集成）
└── apps/desktop/          # Vue 3 + TypeScript + Pinia + Tailwind v4 的 UI
```

### 发布

1. 修改根目录 `Cargo.toml` 的 `version`（`[workspace.package]`）——它是版本号的唯一来源。
2. 提交后推送对应的 tag：`git tag v0.2.0 && git push origin v0.2.0`。
3. `Release` workflow 会校验 tag 与 `Cargo.toml` 一致并运行发布门禁，不通过则中止。通过后构建 macOS（arm64 + x86_64）、Windows x64、Linux x64 AppImage 安装包，发布 GitHub Release，并上传供应用更新使用的 `latest.json`。带连字符的 tag（例如 `v0.2.0-rc.1`）会作为预发布版本发布。

更新包使用 `TAURI_SIGNING_PRIVATE_KEY` 与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 两个 Actions secret 签名，供已安装应用校验自动更新。请备份私钥及其密码：丢失后无法再给已安装的用户发布更新。当前 workflow 未对桌面安装包本身做 Apple/Windows 代码签名或公证；除非补充平台签名密钥，否则首次打开时 macOS Gatekeeper 与 Windows SmartScreen 可能提示警告。

## 许可证

本项目基于 [MIT 许可证](LICENSE) 开源。
