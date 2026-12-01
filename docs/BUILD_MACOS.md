# macOS 构建说明

本仓库加入了 macOS `.app`、DMG 与 ZIP 打包流程。应用包含 Electron 原生 SQLite 模块，因此必须在与目标架构一致的 Mac 上构建：Apple Silicon 使用 `arm64`，Intel Mac 使用 `x64`。不要在 Linux 或 Windows 上交叉打包后将产物当成已验证的 Mac 版本。

## 构建

在目标 Mac 上安装项目要求的 Node.js（20+）、pnpm（9+）和 Xcode Command Line Tools，然后在仓库根目录运行：

```sh
pnpm install
pnpm --filter @hairuibo/desktop package:mac
```

脚本先组装应用资源并生成标准 `.app` bundle，再生成 DMG 与 ZIP。产物位于 `apps/desktop/release/mac-artifacts-arm64/` 或 `apps/desktop/release/mac-artifacts-x64/`。打包完成后会检查 DMG 完整性，以及 ZIP 中的应用入口、ICNS 图标、SQLite 原生模块和知识资源；构建命令强制 `--publish never`，不会发布到 GitHub。

默认使用当前 Mac 的原生架构。另一种架构需要在对应芯片的 Mac 上单独构建；脚本会拒绝与本机架构不一致的目标，以免 Electron 或 SQLite 原生模块架构不匹配。

## 签名与更新

当前 review 构建生成未签名的 DMG/ZIP。macOS Gatekeeper 可能在首次打开时显示安全提示；公开分发前还需要配置 Apple Developer ID 签名和公证流程，本分支目前不会代为签名或公证。

应用内自动更新目前仅实现 Windows 安装器流程。Mac 用户需要从正式发布页手动下载安装更新；本构建流程不会创建 GitHub Release 或上传文件。
