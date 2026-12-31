<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="" width="80"><br>
  Whimbrel
</h1>

<p align="center">
  <strong>开源的 SVN 管理工具 · SVN 客户端 · Git 桌面客户端</strong><br>
  TortoiseSVN、Cornerstone、Versions、SmartSVN、Sourcetree 的开源替代<br>
  macOS · Windows · Linux
</p>

<p align="center">
  <a href="#下载安装"><strong>下载安装</strong></a> ·
  <a href="#快速开始">从源码运行</a> ·
  <a href="https://github.com/cshunke/Whimbrel/releases">版本发布</a> ·
  <a href="https://github.com/cshunke/Whimbrel/issues">反馈问题</a> ·
  <a href="README.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/cshunke/Whimbrel/releases/latest"><img src="https://img.shields.io/github/v/release/cshunke/Whimbrel?style=flat-square" alt="最新版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/cshunke/Whimbrel?style=flat-square" alt="MIT 许可证"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-blue?style=flat-square" alt="支持平台：macOS、Windows、Linux">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/ui-preview/working-copy-dark.png">
    <img src=".github/ui-preview/working-copy-light.png" alt="Whimbrel 工作副本视图：变更文件列表与并排差异对比" width="900">
  </picture>
</p>

Whimbrel 是一款免费开源的 SVN 客户端（SVN 管理工具 / SVN 图形客户端，Subversion GUI）与 Git 桌面客户端，支持 macOS、Windows 和 Linux，可作为 TortoiseSVN（小乌龟）、Cornerstone、Versions、SmartSVN、Sourcetree 等图形客户端的开源替代，也是在 Mac 和 Linux 上使用 SVN 的图形化方案。打开 SVN 工作副本或 Git 仓库后，可以并排查看改动、提交、查看版本日志与逐行追溯（blame）、管理分支与合并、解决冲突，全程不需要终端，也没有订阅费用。

在同一个窗口里切换 Git 仓库和 SVN 工作副本。选中文件就能并排查看改动，在编辑器里保存后，当前工作区会自动刷新。

## 查看改动与历史

| Git | Subversion |
| --- | --- |
| ![Git 变更列表和代码差异](.github/ui-preview/git-changes.png) | ![SVN 版本日志和单文件差异](.github/ui-preview/svn-log.png) |
| **按代码块暂存。** 把同一个文件里的不同修改拆成多次提交，其余改动留在工作区。 | **按版本追溯。** 搜索日志，选中某个版本，再点开文件查看当时改了哪些行。 |
| ![Git 分支图和提交详情](.github/ui-preview/git-history.png) | ![命令面板中的工作区和操作](.github/ui-preview/command-palette.png) |
| **查看其他分支。** 在提交图中查看分支历史和单次提交的文件差异，无需切换当前分支。 | **查找常用操作。** 打开命令面板，搜索工作副本、执行更新或开始合并。 |

- **合并与冲突处理**　SVN 合并前可以预演。处理 Git 冲突时，左右对照双方版本，在中间编辑合并结果。
- **图片对比**　查看 SVN 中的图片改动时，可以并排比较两个版本，也可以拖动滑块叠加查看。
- **差异导航**　在差异工具栏中切换自动换行、上下跳转改动，或复制相对路径。
- **SVN 冲突 AI 合并**　面对文本冲突，AI 会综合本地版本、基线、仓库版本和带冲突标记的工作文件生成整文件合并结果，先预览 diff，再在确认后一次完成写回与标记冲突已解决。
- **应用内指南（Guide）**　点击指南按钮进入拾取模式，再点击任意视图、控件、对话框、错误、空状态或命令记录，就能让 AI 在原地解释它是什么。回答只来自 Whimbrel 的精选功能索引，若索引未覆盖会明说；建议的操作按钮（直接用操作名标注，如「更新工作副本」）会在既有确认规则下执行对应操作或助手工具。
- **AI 助手（可选）**　连接自己的 OpenAI 兼容服务，流式回答并调用工作区工具，审查选中的改动、起草提交信息、总结版本记录、拆分 Git 提交或建议冲突合并方案。API 密钥保存在系统凭据存储中。

## 下载安装

从 [GitHub Releases](https://github.com/cshunke/Whimbrel/releases/latest) 下载最新安装包：

| 平台 | 安装包 |
| --- | --- |
| macOS（Apple 芯片） | `Whimbrel-<version>_aarch64.dmg` |
| macOS（Intel） | `Whimbrel-<version>_x64.dmg` |
| Windows x64 | `Whimbrel-<version>_x64-setup.exe` 或 `.msi` |
| Linux x64 | `.deb`、`.rpm` 或 `.AppImage` |

Whimbrel 基于 MIT 许可证免费开源。仓库配置 Apple 与 Windows 签名密钥后，发布安装包会进行代码签名与公证；未配置 Apple 证书时，macOS 安装包会做 ad-hoc 签名但不公证，首次打开仍可能触发 macOS Gatekeeper 或 Windows SmartScreen 提示。Linux 上的应用内更新仅支持 AppImage。

## 快速开始

从源码运行需要 [Rust](https://rustup.rs/) 1.88 或更高版本、[Bun](https://bun.sh/)、[Tauri 系统依赖](https://v2.tauri.app/zh-cn/start/prerequisites/)，以及项目所需的命令行工具（`git` 或 `svn`）。Linux 还需要安装 `libdbus-1-dev`。

```bash
git clone https://github.com/cshunke/Whimbrel.git
cd whimbrel
bun install
bun run dev:tauri
```

### 打开项目

| 项目位置 | 操作 |
| --- | --- |
| 本地已有项目 | 选择 **工作区 → + → 本地目录**。选中 Git 子目录也会打开仓库根目录。 |
| Git 仓库 | 选择 **Git 克隆**，输入仓库 URL 或本地路径，目标目录应为空或尚未创建。 |
| SVN 仓库 | 在远程仓库浏览器中选中要检出的目录，选择 **检出**。 |

Git 沿用系统 Git 的凭据助手或 SSH 代理。SVN 书签和凭据单独管理。

## 功能参考

<details>
<summary>工作区、设置与 AI 助手</summary>

- **命令面板**（⌘K）：切换工作区、仓库或标签页，并执行更新、提交、分支/合并、暂存区（Shelves）、健康检查、在文件管理器中显示、在终端中打开，或查看工作副本图等常用操作。
- **设置**（⌘,）：浅色 / 深色 / 跟随系统主题、强调色、应用图标、语言（English、简体中文、跟随系统）、字体大小、默认视图与差异模式、全局忽略规则、外部 diff / 合并 / 编辑器 / 终端工具、SVN 可执行文件路径、HTTP 代理，以及 AI 端点、模型和提示词模板。
- **应用更新**：**设置 → 关于** 显示当前版本，并从 GitHub Releases 检查新版本。发现更新后会在应用内自动下载安装，随后提示重启。Linux 上的应用内更新仅支持 AppImage。
- **实时文件监听**：当文件在 Whimbrel 外部发生变化时自动刷新当前工作区。
- **提交草稿（Commit Draft）**：每个工作区都会保留尚未提交的信息（SVN 还包括勾选的未版本化文件），关闭对话框、切换工作区或重启 Whimbrel 后仍然保留；提交成功后自动清除。
- **键盘导航**：变更文件列表支持 ↑/↓ 移动（SVN 用空格键切换勾选状态），右键菜单也可通过 Menu 键或 Shift+F10 打开。
- **AI 助手**（可选）：连接 OpenAI 兼容端点，API Key 保存在操作系统凭据存储中（macOS 钥匙串、Windows 凭据管理器、Linux Secret Service）。回答会流式输出，支持**停止**和**跳到最新**；它支持生成提交信息（并可把 Git 改动拆成原子分组）、审查所选改动（文件路径可点击跳转到对应文件）、总结版本记录、建议冲突合并方案，并通过工具访问工作区（状态、diff、读取与搜索仓库文件、分支与标签、日志、blame、属性、健康检查、暂存区、远程列表）来回答问题。回答结论先行、保持精简，较长细节折叠在可展开区域中。写操作只会在你确认后执行。
- **指南（Guide）**：只有一个**指南**按钮。点击后进入拾取模式，再点击任意带标注的视图、控件、对话框、错误、空状态或命令记录，就会原地给出基于 Whimbrel 精选功能索引的解释；索引没有覆盖时明确说明不知道。按 Esc 或再次点击按钮退出拾取模式。建议的操作按钮直接显示操作名（例如「更新工作副本」），只在白名单内执行既有操作或助手工具，并沿用现有确认规则（破坏性操作仍走危险确认）。覆盖 Git 与 SVN 视图，还能把记录下来的命令映射到对应操作并解释。

</details>

<details>
<summary>Git 分支、历史与冲突处理</summary>

- 分别查看已暂存和未暂存的文本与图片改动。暂存/取消暂存整个文件或单个 hunk，且不影响工作区。丢弃（Discard）会从索引恢复被跟踪文件并保留已暂存的编辑。用 ↑/↓ 在变更文件间移动，差异工具栏可跳转改动、开关自动换行、复制相对路径。
- 在提交信息输入框中按 **⌘ Enter** 提交索引内容。Amend 会替换最后一次提交；若输入框为空则保留原提交信息。配置 AI 后，可使用 **AI 拆提交** 将变更文件按主题分组，点击某一组即可连同提交信息一起暂存。
- 创建和切换本地分支，合并（快进或 `--no-ff`），将当前分支 rebase 到本地或远程分支，fetch，仅快进 pull，以及 push。首次推送没有 upstream 的分支时会在 `origin` 上设置 upstream。
- **HTTPS 认证**：fetch、pull、push 或 clone 需要凭据时，Whimbrel 会在应用内弹窗并把凭据按 host 保存到系统凭据存储；已有的 Git 凭据助手和 SSH 代理仍优先。配置 OAuth client id 后 GitHub 和 GitLab 支持浏览器登录，Gitee、GitHub、GitLab 同时提供私人令牌创建链接。
- 打开 **Branches & Stash（分支与暂存）** 可搜索分支和标签、重命名本地分支、安全删除已合并分支，或创建跟踪远程分支的本地分支。选择分支名可直接查看其历史而无需切换分支。
- 暂存（Stash）已跟踪的修改，并可选择包含未跟踪文件。选择某个 stash 可按文件审查改动。Apply 保留 stash，Pop 在成功应用后删除，Drop 不应用直接删除。
- **History（历史）** 可分页浏览当前分支、所有分支和标签或指定引用的提交记录。可按主题、作者或哈希搜索已加载的提交。拖动分隔条可调整提交图、更改文件和 diff 区域大小。
- 右键点击提交或打开其 **…** 菜单可复制完整哈希、检出分离 HEAD（detached HEAD）、cherry-pick、revert 或 reset。更改历史前请先提交或 stash 已跟踪的修改。Soft reset 保留索引，mixed reset 将索引恢复到所选提交，两者都保留工作区文件。
- 在三栏冲突编辑器（Ours / Result / Theirs + Base 检视、逐冲突与整文件选择、二进制和删除冲突处理，以及 **AI 合并** 建议整文件合并结果）中解决 merge、rebase、cherry-pick 或 revert 冲突，然后选择 **Continue** 或 **Abort**。不支持 cherry-pick 和 revert 合并提交。

</details>

<details>
<summary>SVN 工作副本、图片对比与合并</summary>

- **三栏工作区**：工作副本 + 仓库双侧边栏、macOS 悬浮标题栏、浅色/深色主题切换。
- **工作副本**：平铺 / 目录树模式、状态筛选（`Changed`、`Conflicted`、`Unversioned`、`Locked`、`All`）、实时搜索、**Changelist（变更列表）** 分组、**锁定/解锁**、**清理（Cleanup）**，以及行内冲突解决（`Mine` / `Theirs` / `Resolved`）。文本冲突还提供 **AI 合并**：先预览基于冲突产物与带标记工作文件生成的整文件合并结果，确认后一次写回并执行 `svn resolve --accept working`。用 ↑/↓ 在条目间移动，空格键切换勾选状态。
- **暂存区（Shelves）**：将所选文件或所有已修改的受版本控制文件保存为本地补丁，之后可恢复或删除。
- **体检（Health）**：工作副本摘要，包含版本号、混合版本与最后修改详情，以及已修改、新增、删除、冲突、缺失、未版本化、已锁定条目的计数。
- **提交检查**：提交对话框会在提交前提示建议性检查——大文件、冲突标记、行尾空白、混合换行符、缺少末尾换行、疑似密钥字符串和调试输出。警告不会阻止提交。
- **差异查看器**：并排与统一文本 diff（支持自动换行、**上一个/下一个改动** 跳转、复制相对路径），以及 PNG/JPG/WebP/GIF/SVG 资源的 **图片并排与叠加滑块** 对比。
- **提交 / 日志 / 追溯 / 仓库浏览**：带最近提交信息历史的勾选文件提交对话框（草稿信息与勾选的未版本化文件按工作区保留）、可搜索的版本日志（含单文件 diff）、逐行追溯，以及支持检出的远程仓库浏览器。
- **分支 / 切换 / 合并**：切换 URL、合并（支持 Dry Run 预览），以及创建分支/标签（`svn copy`）。
- **原生集成**：凭据保存在操作系统凭据存储中，在文件管理器中显示、在终端中打开，以及实时 **SVN 命令记录** 控制台。

</details>

## 常见问题

**有免费开源的 SVN 管理工具吗？**
有。Whimbrel 基于 MIT 许可证免费开源，不需要账号、许可证或订阅，所有操作都在本地完成，也没有遥测。

**macOS 上能用吗？可以替代 TortoiseSVN 吗？**
可以。日常的 SVN 操作都已覆盖：工作副本状态、更新、提交、日志、逐行追溯（blame）、文本与图片差异、带 Dry Run 预演的分支/标签/合并、切换 URL、清理、锁定/解锁、Shelves 本地暂存与冲突解决，并且在 macOS、Windows、Linux 上界面一致。与 TortoiseSVN 不同，Whimbrel 是独立应用，不提供 Windows 资源管理器图标叠加集成。

**支持 Git 吗？**
支持。它同时是 SVN 客户端和 Git 客户端：按 hunk 暂存、提交/Amend、分支管理、fetch/pull/push、stash、提交图、rebase、cherry-pick、revert、reset，以及三栏冲突编辑器；Git 与 SVN 工作区可以在同一个窗口里打开。

**会把代码或数据上传到服务器吗？**
不会。所有版本控制操作都通过本机已安装的 `svn` 与 `git` 命令行工具在本地完成。可选的 AI 助手只连接你自己配置的 OpenAI 兼容端点，API Key 保存在系统凭据存储中。

**Mac 上有什么免费好用的 SVN 客户端？**
Whimbrel 是 macOS（Apple 芯片与 Intel）、Windows、Linux 上免费开源的 SVN 客户端，覆盖常用的 Subversion 图形界面操作：工作副本状态、更新、提交、日志、blame、文本与图片对比、带 Dry Run 预演的分支/标签/合并、切换 URL、清理、锁定/解锁、Shelves 暂存以及冲突解决。

**TortoiseSVN（小乌龟）有 Mac / Linux 替代品吗？**
有。TortoiseSVN 只支持 Windows 并集成到资源管理器；Whimbrel 是独立的跨平台 SVN 客户端，在 macOS、Windows、Linux 上界面一致。

**不会 SVN 命令行也能用吗？**
可以。Whimbrel 用图形界面封装本机已安装的 `svn` 命令：查看工作副本改动、文本与图片差异、提交、更新、分支、合并、切换、解决冲突、浏览远程仓库，都能在一个窗口里完成。

**有 Cornerstone、Versions 或 SmartSVN 的开源替代吗？**
有。Whimbrel 基于 MIT 许可证免费开源，并在同一个窗口里提供 Git 客户端。

**支持哪些平台？**
macOS（Apple 芯片与 Intel）、Windows x64、Linux x64（`.deb`、`.rpm`、AppImage）。

## 开发

按[快速开始](#快速开始)配置开发环境。运行完整测试还需要 Git、SVN 和 `svnadmin`。

```bash
bun install
make dev        # 启动 Whimbrel 桌面应用（Tauri 2 + Vite）
make check      # 运行 TypeScript 类型检查 + Rust workspace 检查
make test       # 运行 Vitest + Rust Git/SVN 集成测试
make build      # 为当前操作系统构建原生安装包
```

`make build`（或 `bun run tauri build`）会为当前平台打包：macOS 生成 `.app` / `.dmg`，Windows 生成 MSI / NSIS，Linux 生成 `.deb` / `.rpm` / AppImage。Windows 上可直接使用 `bun run` 脚本，或在 Git Bash / WSL 中使用 `make`。

如果 1420 端口已被占用（例如另一个 Tauri 应用正在运行），可以用 `WHIMBREL_DEV_PORT=1421 make dev` 换个端口启动开发环境；Vite 服务、Tauri 的 `devUrl` 和开发 CSP 都会跟随 `WHIMBREL_DEV_PORT`。

指南（Guide）的回答以 `apps/desktop/src/lib/guideIndex.ts` 中的精选功能索引为准（CLI 命令映射在 `apps/desktop/src/lib/guideCommands.ts`）。修改任何用户可见的视图、控件、操作、错误、空状态或记录的命令时，都请同步更新索引，并给元素加上 `data-guide-view`、`data-guide-control`、`data-guide-dialog`、`data-guide-surface`、`data-guide-command` 或 `data-guide-error` 标注，以便 Guide 拾取模式能识别它，避免回答过期。

<details>
<summary>项目架构与发布流程</summary>

### 架构

```text
whimbrel/
├── crates/whimbrel-core/   # Rust Git 与 SVN CLI 引擎、工作区检测、凭据存储、配置
├── src-tauri/             # Tauri 2 外壳（macOS 悬浮标题栏、文件监听、系统集成）
└── apps/desktop/          # Vue 3 + TypeScript + Pinia + Tailwind v4 的 UI
```

### 发布

1. 修改根目录 `Cargo.toml` 的 `version`（`[workspace.package]`）——它是版本号的唯一来源。
2. 提交后推送对应的 tag：`git tag v0.2.0 && git push origin v0.2.0`。
3. `Release` workflow 会校验 tag 与 `Cargo.toml` 一致并运行发布门禁，不通过则中止。通过后构建 macOS（arm64 + x86_64）、Windows x64、Linux x64 AppImage 安装包，发布 GitHub Release，并上传供应用更新使用的 `latest.json`。带连字符的 tag（例如 `v0.2.0-rc.1`）会作为预发布版本发布。

更新包使用 `TAURI_SIGNING_PRIVATE_KEY` 与 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 两个 Actions secret 签名，供已安装应用校验自动更新。请备份私钥及其密码：丢失后无法再给已安装的用户发布更新。发布前还会校验 `latest.json` 覆盖所有支持平台，且所有下载地址都只指向本次 release 已上传的资产。

桌面安装包代码签名通过添加平台 secrets 启用：

- **macOS 签名 + 公证：** `APPLE_CERTIFICATE`（base64 `.p12` 格式 Developer ID Application 证书）、`APPLE_CERTIFICATE_PASSWORD`、可选 `APPLE_SIGNING_IDENTITY`，以及 `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` 或 App Store Connect API 密钥 `APPLE_API_KEY` / `APPLE_API_ISSUER` / `APPLE_API_KEY_CONTENT`。
- **Windows Authenticode 签名：** `WINDOWS_CERTIFICATE`（base64 `.pfx`）与 `WINDOWS_CERTIFICATE_PASSWORD`。workflow 会导入证书，使用 SHA-256 和可信时间戳签名。

签名配置不完整时发布会直接失败；配置完整时发布校验会检查 macOS 代码签名、公证票据和 Windows 安装包签名。未配置 secrets 时 macOS 构建 ad-hoc 签名包、Windows 构建未签名包，方便 fork 和本地运行。发布步骤还会基于 GitHub release asset digest 生成并上传 `SHA256SUMS`。

</details>

## 许可证

本项目基于 [MIT 许可证](LICENSE) 开源。
