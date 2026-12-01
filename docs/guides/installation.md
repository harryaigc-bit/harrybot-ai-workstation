# 安装与更新

[返回项目首页](../../README.md) · [打开最新 Release](https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/latest)

## 选择安装包

打开 GitHub 最新发布（`https://github.com/harryaigc-bit/harrybot-ai-workstation/releases/latest`），按系统和处理器从 Assets 下载安装包。

| 系统 | 安装包 | 安装方式 |
| --- | --- | --- |
| Windows x64 | `Harrybot-AI-Workstation-Setup-<版本>.exe` | 运行安装程序。升级时先退出工作站，再选择原安装目录。 |
| Linux x64 | `Harrybot-AI-Workstation-<版本>-x86_64.AppImage` 或 `-amd64.deb` | 给 AppImage 添加执行权限后运行。Debian / Ubuntu 可用 `sudo apt install ./文件名.deb`。 |
| macOS Apple Silicon / Intel | `Harrybot-AI-Workstation-<版本>-arm64.dmg` 或 `-x64.dmg` | 打开 DMG，将应用拖入「应用程序」。当前 DMG 未经 Apple 公证。 |

## 在应用内更新

在「总设置 → 版本与本地升级」点「检查更新」，应用只查本机系统和处理器架构能安装的最新版。Windows 点「立即更新」下载、校验并覆盖安装，可按需勾选国内镜像。Linux 和 macOS 点对应的下载入口，关闭工作站后安装新版。

Windows 保留安装目录旁的 `user-data`；macOS 使用系统应用数据目录。Linux 的实际数据位置可在「总设置」查看。

## 按需配置服务

| 想使用的功能 | 在哪里配置 |
| --- | --- |
| AI 辅助写剧本 | 连接本机已登录的 Codex 或 Antigravity CLI，在「AI 写作」选用对应助手。 |
| 生成导演提示词 | 在提示词页选择规划来源和目标模型。使用 API 服务时，先在总设置添加该服务。 |
| 云端视频生成 | 在「工作流」或「ComfyUI」准备 Colab，或连接已有的 ComfyUI。提交前检查所选套餐、所需模型和节点。[视频生成与恢复](video-generation.md) |

## 接入 v9 参考资料库

工作站 v0.1.118 起可在「数据库」一键下载 v9.1 公开净版，或在「资料库设置」检查更新。也可选择本地包含 `database.db` 和 `manifest.json` 的目录。[v9.1 下载、来源和校验清单](../../data/reference-library/v9.1.0/)

在「总设置」核对实际数据位置。备份或搬移时按 [存储、素材与参考库](../reference/storage.md) 核对项目根目录、素材和资料库。
