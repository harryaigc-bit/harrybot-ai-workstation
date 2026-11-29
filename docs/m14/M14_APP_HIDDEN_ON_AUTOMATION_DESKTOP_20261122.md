# 安装版窗口位于自动化隔离桌面：启动排查记录

日期：2026-11-22（Asia/Taipei）

## 现象与证据

用户反馈 Antigravity 修改后，点击桌面快捷方式无法打开软件。

- 快捷方式 `C:\Users\MECHREVO\Desktop\哈睿波特 AI 工作站.lnk` 指向 `E:\dsh\Hairuibo\Hairuibo.exe`，路径有效。
- 安装版版本为 0.1.55，主进程 PID 11488，启动时间为 2026-11-22 00:20:39。最新安装目录代码与源码构建文件时间为 00:20:06。
- CDP 能连接该安装版，角色库正常渲染，包含新加入的“特征行为”页面。数据库原生模块启动检查通过。
- Windows `EnumDesktopsW` / `EnumDesktopWindows` 核对：安装版窗口位于 `exebox-X5AN3IHLVYWONXTUELGFMZ2KUW` 桌面，窗口状态为可见；用户常用桌面是 `Default`。因此窗口在隔离桌面可见，却不在用户桌面可见。
- 在 Default 再次启动时，`app.requestSingleInstanceLock()` 与 `second-instance` 会唤起已运行实例。`show()` / `focus()` 不会把原生窗口迁移到另一个 Windows desktop，因此重复点击仍看不到窗口。
- 另有旧源码评审进程 PID 37540，使用私有 profile，位于 Default 且隐藏；并非上述安装版实例。未关闭该进程或 MCP stdio 进程。

结论：本次已定位的“打不开”条件为安装版实例驻留在自动化隔离桌面，未发现该现象由角色页代码异常或数据库打开失败造成。隔离桌面名称和启动时间符合自动化运行特征；未读取 Antigravity 原始会话，因此不判断它具体使用了哪条启动命令。

## 处理

1. 使用 SQLite 在线备份接口备份 profile 内 5 个数据库到 `C:\Users\MECHREVO\AppData\Local\Hairuibo-Recovery\20261122-desktop-reopen`。
2. 检查提示词生成状态：未在生成。
3. 通过既有 `window.hairuiboWindow.close()` 正常关闭隔离桌面的安装版窗口，确认主进程退出。
4. 从 Default 重新启动原安装路径，新的安装版主进程 PID 为 51424。

业务代码、安装文件和用户内容均未改写；本次仅新增此排查文档。未创建 commit，未推送。

## 核验数字

| 检查 | 处理前 | 处理后 |
| --- | --- | --- |
| 用户 Default 桌面可枚举的安装版主窗口 | 0 | 1 |
| 安装版角色页 | 隔离桌面内可渲染 | Default 可见、响应正常 |
| 桌面快捷方式重复启动 | 唤起隔离桌面的实例 | 连续 2 次均保留同一可见主进程 PID 51424 |
| 新“特征行为”页面 | 已在运行实例内存在 | 重开后仍存在 |
| 业务数据前后对照 | 备份基线 | 84 张表内容相同，差异 0 张 |

表内容比较排除 `t_project` 的自动打开时间更新及 SQLite 内部表。没有执行创作任务或模型调用。截图存于仓库本地临时目录 `.tmp/m14/startup-current-20261122.png` 与 `.tmp/m14/startup-reopened-20261122.png`。

未修改应用实现，因此没有重新运行 Renderer 单元测试、typecheck 或打包；也没有声称验证 Antigravity 整批新增功能。

## 后续操作约定与用户目视检查

自动化桌面中测试应用应使用单独的 `HAIRUIBO_AGENT_USER_DATA`，不要用正式 profile 长期驻留。交付打开正式程序时，先正常退出使用正式 profile 的隔离实例，再从用户 Default 桌面启动。仅调用窗口 focus 或点击快捷方式无法迁移桌面。

用户检查：当前应能看到角色库窗口；确认“特征行为”页签存在；最小化后点击桌面快捷方式，应重新显示同一窗口。若再次发生，先枚举各 desktop 的实例位置，避免直接删除数据库或锁文件。
