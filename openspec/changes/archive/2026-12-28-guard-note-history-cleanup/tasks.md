## 1. 真实通知与清理

- [x] 1.1 Concurrency / shared state / ordering。用其他聊天完成事件触发真实通知，先复现 N8 被遮挡。修复后普通点击创建草稿，重开面板仍为完整访问，发出的模式为 full，个人设置无写入。不强制点击、不禁用通知、不放宽全局时限。
- [x] 1.2 Resource limits / large input / discovery。受控遮挡使点击超时并验证原错误可见，测试本体用尽时间后仍有独立清理机会。先关闭页面，再清理关联聊天和笔记。
- [x] 1.3 Error handling / rollback / partial outputs、Auth / permissions / secrets。单独和同时模拟交互与清理失败，每项故障可辨，独立清理不互相阻断。按本次 ID 读回无残留，未关联的对照资源不受影响。保留意外页面与控制台错误，证据脱敏。
- [x] 1.4 Legacy compatibility / examples。重复运行 N1–N10，核对草稿、请求、权限、通知和清理。按默认并行方式运行完整 `make verify-ui`，记录结果和证明边界。
- [x] 1.5 Documentation / migration notes。更新验证矩阵和测试决策，运行格式、lint-scoped、anti-drift、doc-gate、decisions-verify 与 OpenSpec 严格校验。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Release 均不选。只调整测试内交互和清理，不改外部入口、配置、文件、存储或交付方式。
