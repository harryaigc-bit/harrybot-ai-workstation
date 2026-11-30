# 存储、素材与参考库

## 数据放在哪里

应用先采用 `HAIRUIBO_AGENT_USER_DATA` 指定的目录。打包版通常使用程序旁的 `user-data` 或程序目录中 `storage-location.json` 指定的位置。对应目录不可写时回到系统用户配置目录。有效路径可在总设置的存储页面核对。

| 路径                                         | 所属内容                                                               |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `userData/registry/app-registry.db`          | 已登记项目和打开定位。                                                 |
| `userData/data/database.db`                  | 应用全局业务数据。                                                     |
| `userData/workspaces/<项目 UUID>/project.db` | 内部项目的真实创作记录。外部项目使用自己的项目根目录。                 |
| `<项目根目录>/assets/`                       | 项目媒体、资产版本文件及生成结果。                                     |
| `userData/general-library/project.db`        | 通用角色库的独立数据库，复用角色时在当前作品确认对应关系。             |
| `userData/reference-library/`                | 默认参考资料包目录，含独立 `database.db`、`manifest.json` 和图片目录。 |
| `<项目根目录>/world-map-v2/`                 | 地图的 SQLite 和资源，备份与迁移时应同地图一起保留。                   |

迁移项目时通过软件已有的备份、导出与恢复逻辑取得一致的数据库快照。确认数据库和媒体目录属于同一个项目 ID，再连接项目。

[数据目录解析](../../apps/desktop/src/main/storage-location.ts) · [Main 数据库作用域](../../apps/desktop/src/main/ipc/project-session-access.ts) · [项目目录定义](../../packages/project-core/src/project-path-resolver.ts) · [项目备份](../../packages/project-core/src/project-backup-service.ts)

## 参考资料库、FACS 与缓存

参考库路径依次取环境变量 `HAIRUIBO_REFERENCE_LIBRARY_DIR`、已保存的目录和默认位置。升级资料包时先校验 SQLite 与清单，保留旧版备份和原有相对图片路径。本机已接入 v6 场景母版。自动检索会判断时代和题材，命中条目连同防穿帮规则作为提示词参考。v6 接线以本机开发源码为准，私有仓库提供完整数据库和校验清单。

[资料库目录与打开方式](../../apps/desktop/src/main/reference-library/host.ts) · [参考库实现目录](../../apps/desktop/src/main/reference-library/) · [v6 数据库和校验清单](https://github.com/harryaigc-bit/hairuibo-ai-workstation/blob/fe21408404a4210b0906c4b474b88cfd266e3ef3/data/reference-library/v6.0.0/reference-library-v6.0.0-database.zip)

角色的 FACS 运行资源由桌面包单独查找和校验。角色素材、原图和精修结果仍归相应作品及资产版本。代码中的 FACS 对照图和验证输入可从[历史记录与固定输入](repository-inputs.md)定位。[FACS 运行资源定位](../../apps/desktop/src/main/facs-knowledge/pack-location.ts) · [随安装版发放的运行包](../../apps/desktop/resources/facs-knowledge/runtime-bundle/)

总设置可查看 Chromium、助手图片和导演核心临时文件。导演核心会在临时目录展开知识包。清理这类包前先保存并退出工作站，下一次使用会从安装资源重建。[存储与缓存实现](../../apps/desktop/src/main/storage-maintenance.ts)
