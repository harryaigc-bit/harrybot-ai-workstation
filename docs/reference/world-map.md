# 世界观地图

地图编辑从项目进入。地图归当前项目，Main 打开同一项目下的地图数据库与资源。历史样板和可移植导出有单独的服务入口。

| 需求                     | 工作方式                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| 找入口或看项目权限       | 先看 Main 主机运行时和 IPC，再沿 Preload 与 Renderer 定位。项目只读时以只读模式打开已有地图。 |
| 检查 2D、3D、地形与编辑  | 看地图内核与编辑器实现，两种视图共用逻辑会话并更新显示。                                      |
| 检查保存、历史或恢复     | 把地图数据库与对应资源作为同一套资料，沿持久化和恢复路径核对。                                |
| 验证模板、导出和项目切换 | 使用隔离测试工程执行相关回归。原生地图包与静态模型导出分别验证。                              |

[地图 Main 主机](../../apps/desktop/src/main/world-map-v2-host/) · [地图编辑器](../../apps/desktop/src/renderer/world-map-v2/) · [地图核心](../../packages/world-map-core/src/v2/) · [存储与版本](../../packages/database/src/world-map-v2/)

工程资料按使用场景查阅。历史性能记录、回归数字及异常退出实验对应当时的候选版本。当前代码的权限与集成入口以主机实现为准。[架构与持久化](../world-map-v2/UNIFIED_WORLD_ARCHITECTURE_AND_PERSISTENCE.md) · [地图接口](../world-map-v2/UNIFIED_WORLD_INTERFACE_ATLAS.md) · [工程与验收汇总](../world-map-v2/ENGINEERING_VERIFICATION.md)
