# 开发与发布

## 启动和验证

仓库根目录的 `package.json` 定义 pnpm/Turbo 命令。依赖版本由 `pnpm-lock.yaml` 固定。以维护中的 Node 环境与实际 Electron 版本进行开发。

```powershell
pnpm install --frozen-lockfile
pnpm --filter @hairuibo/desktop dev
pnpm --filter @hairuibo/desktop typecheck
pnpm exec vitest run <测试文件路径>
```

- 修改页面时，从对应 Renderer 入口和相邻测试开始。涉及请求字段时，同时核对 Preload、IPC 合同和 Main 校验。
- 修改项目数据时，核对当前项目、修订、素材版本及事务失败路径。数据库迁移走现有数据库迁移机制，验证旧项目打开与读取。
- 报告测试时记录命令、通过项和所用环境。隔离数据目录用 `HAIRUIBO_AGENT_USER_DATA` 指定。使用本机正式项目或云服务的验证需要与验证任务分别确认。[根命令](../package.json) · [桌面包命令](../apps/desktop/package.json)

## 原生模块和安装包

`better-sqlite3` 的本机二进制与运行时 ABI 对应。普通 Node 测试和 Electron 运行使用各自匹配的 ABI。遇到模块版本不匹配时，用仓库已有的切换脚本处理当前开发环境。

```powershell
node scripts/native/ensure-native-abi.cjs node
node scripts/native/ensure-native-abi.cjs electron
```

桌面打包脚本先构建 Main、Preload 和 Renderer，再组装解包后的 Electron 应用，检查原生模块、FACS 运行包、封存的 Director Core 和随安装版发放的创作 Skill。Windows 安装器使用 NSIS，目标、出包名及用户数据保留脚本由对应配置指定。

```powershell
node apps/desktop/scripts/package-desktop.cjs --out <独立的解包输出目录>
```

创建安装器时，从当前构建环境调用 electron-builder，使用 `apps/desktop/electron-builder.json` 与已验证的解包输出。把安装器产物与应用构建目录分开。覆盖安装前保存退出工作站，安装后核对包版本、资源布局和实际有效数据路径，再使用隔离资料验证模块入口。[原生 ABI 脚本](../scripts/native/ensure-native-abi.cjs) · [桌面打包](../apps/desktop/scripts/package-desktop.cjs) · [安装器配置](../apps/desktop/electron-builder.json) · [用户数据保留脚本](../apps/desktop/scripts/nsis-preserve-userdata.nsh)

### Linux x64

在 Ubuntu x64 环境运行 `pnpm --filter @hairuibo/desktop package:linux`，脚本会构建并验证解包应用，再生成 AppImage 和 Debian `.deb`。产物位于 `apps/desktop/release/linux-artifacts/`，仅本地生成，不会自动发布。打包流程会将 `better-sqlite3` 切换到 Electron ABI，并在结束时恢复 Node ABI。Linux x64 安装版只检查标签为 `v<版本>-linux` 的 Linux 预发布，并确认有同版本 x64 AppImage 或 `.deb`；它不会把 Windows/macOS Release 当作 Linux 更新。应用内自动替换安装包尚未实现，发现更新后需从对应 Linux Release 页面手动安装。Linux 语音生成需要 Kokoro 引擎。

## 发布到 GitHub

Windows 从干净提交打包，把 `apps/desktop/package.json` 的桌面版号、Git 标签 `v<版本>` 和安装包内部版本对齐。安装包命名为 `Harrybot-AI-Workstation-Setup-<版本>.exe`。用隔离数据完成安装验收后上传到该版本的 GitHub Release，核对资产 SHA-256，再发布为 Latest；Windows 应用只检查高于当前安装版本的稳定版。Linux 使用相同的桌面版号，但发布标签必须使用 `v<版本>-linux` 且作为预发布；Linux 检查仅选择该通道的 x64 AppImage 或 `.deb`。macOS 应用内更新通道尚未配置，且不会回退检查 Windows 稳定版或 Linux 预发布。

公开发布需要支持国内镜像时，将同名安装包放到 HTTPS 镜像目录，并在 Release 正文单独加入下面一行，填入实际地址。

```html
<!-- hairuibo-update-mirror: https://你的镜像域名/下载目录/ -->
```

## 维护文档

改动跨模块行为时，更新对应主题页的操作和数据归属，引用真实入口与回归路径。开发基线与历史证据见维护索引。[历史记录与固定输入](reference/repository-inputs.md)
