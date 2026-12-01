# macOS 构建说明

本仓库加入了 macOS `.app`、DMG 与 ZIP 打包流程。应用包含 Electron 原生 SQLite 模块，因此必须在与目标架构一致的 Mac 上构建：Apple Silicon 使用 `arm64`，Intel Mac 使用 `x64`。不要在 Linux 或 Windows 上交叉打包后将产物当成已验证的 Mac 版本。

## 构建

在目标 Mac 上安装 Node.js 24、项目指定的 pnpm 和 Xcode Command Line Tools，然后在仓库根目录运行：

```sh
pnpm install
pnpm --filter @hairuibo/desktop package:mac
```

脚本先组装应用资源并生成标准 `.app` bundle，再生成 DMG 与 ZIP。产物位于 `apps/desktop/release/mac-artifacts-arm64/` 或 `apps/desktop/release/mac-artifacts-x64/`。打包完成后会检查 DMG 完整性，以及 ZIP 中的应用入口、ICNS 图标、SQLite 原生模块和知识资源；构建命令强制 `--publish never`，不会发布到 GitHub。

默认使用当前 Mac 的原生架构。另一种架构需要在对应芯片的 Mac 上单独构建；脚本会拒绝与本机架构不一致的目标，以免 Electron 或 SQLite 原生模块架构不匹配。

## 签名与更新

当前 DMG 未使用 Apple Developer ID 签名与公证，首次启动可能出现 macOS 安全提示。

应用内「检查更新」会选择与当前架构一致的 DMG。下载后退出应用，再将新版拖至「应用程序」替换。工作站数据保存在用户的系统应用数据目录。GitHub Actions 在 `main` 上构建和发布两个架构的 DMG。
