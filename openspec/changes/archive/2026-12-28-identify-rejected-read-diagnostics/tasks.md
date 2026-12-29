## 1. 覆盖导航与诊断

- [x] 1.1 Concurrency / shared state / ordering。对比短等待与长于预览延迟的操作。旧代码复现预览 404、正文 200；修复后反复证明正文才收到 404，切换前后 X、Y 读取不会串用。不依赖增加超时、强制点击或重试。
- [x] 1.2 Error handling / rollback / partial outputs、Auth / permissions / secrets。HTTP、聊天 API、组件日志分别缺失或重复均须失败，报出类别和计数。保留来源和内容匹配、其他错误不被消费。以脱敏顺序、状态、计数验证，不新增原始日志或输出身份信息。
- [x] 1.3 Legacy compatibility / examples。保留 Y 两次校验、已读、任务、错误和页面检查。核查 R3、S1–S3，及共享调用 S5、E6–E8、N9。运行 `make verify-ui SHARD=2/3` 和 `make verify-ui SHARD=1/3`，记录截图、次数和失败反例。
- [x] 1.4 Documentation / migration notes。更新验证说明和非显然时序决策，记录复现边界。运行格式、lint-scoped、anti-drift、doc-gate、decisions-verify 和 OpenSpec 严格校验。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Resource limits、Release 均不选。只调整浏览器用例和诊断，不改入口、项目配置、文件行为、数据契约、资源上限或依赖。
