# 安装与更新

[返回项目首页](../../README.md) · [打开最新 Release](https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases/latest)

## 安装 Windows 桌面版

1. 登录有仓库访问权限的 GitHub 账号，打开 [最新 Release](https://github.com/harryaigc-bit/hairuibo-ai-workstation/releases/latest)。
2. 在 Assets 下载 `Hairuibo-AI-Workstation-Setup-<版本>.exe`。安装包适用于 Windows x64。
3. 运行安装包。覆盖升级前保存并退出工作站，安装时选择原安装目录。
4. 打开应用，通过「总设置 → 版本与本地升级」核对版本。

需要核对下载文件时，使用 PowerShell 计算安装包 SHA-256，与 Release 公布的值比较。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\Hairuibo-AI-Workstation-Setup-<版本>.exe'
```

## 在应用内更新

在「总设置 → 版本与本地升级」点「检查更新」。发现新版后点「立即更新」，下载并校验安装包。确认退出应用后，安装器覆盖原目录，保留程序旁的 `user-data`。

当前私有仓库首次检查更新会提示授权。创建 [GitHub 细粒度令牌](https://github.com/settings/personal-access-tokens/new)，只选择 `harryaigc-bit/hairuibo-ai-workstation`，在 Repository permissions 将 Contents 设为只读，然后填写到应用授权弹窗。应用在 Windows 安全存储中加密保存令牌。

公开发布配置了国内镜像时，可以勾选「使用国内镜像」。版本和校验信息仍从 GitHub 获取，镜像连接或校验失败时回退到 GitHub。

## 按需配置服务

| 想使用的功能 | 在哪里配置 |
| --- | --- |
| AI 辅助写剧本 | 连接本机已登录的 Codex 或 Antigravity CLI，在「AI 写作」选用对应助手。 |
| 生成导演提示词 | 在提示词页选择规划来源和目标模型。使用 API 服务时，先在总设置添加该服务。 |
| 云端视频生成 | 在「工作流」或「ComfyUI」准备 Colab，或连接已有的 ComfyUI。提交前检查所选套餐、所需模型和节点。[视频生成与恢复](video-generation.md) |

## 接入 v9 参考资料库

在 [v9 数据包](../../data/reference-library/v9.0.0/) 下载数据库 ZIP、清单和 SHA-256 校验文件。把 ZIP 解压到独立目录，保证 `database.db` 和 `manifest.json` 同级。在应用「数据库」的资料库入口选择该目录。数据库和图片资产使用独立目录，已有图片的相对路径应随参考库保留。

在「总设置」核对实际数据位置。备份或搬移时按 [存储、素材与参考库](../reference/storage.md) 核对项目根目录、素材和资料库。
