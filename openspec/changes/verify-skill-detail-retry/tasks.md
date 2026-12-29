## 1. 第四轮保留组写权的重试

- [x] 1.1 Concurrency / shared state / ordering。用 400 毫秒按压复现按下与松开目标不同、点击返回却无读取。修复后同条件仍正常触发本次详情 GET，禁用强制点击、盲重试或延长时限。
- [x] 1.2 Error handling / rollback / partial outputs。区分未触发请求、失败或无效回执、有效回执三条路径。模拟再次失败后仍能手动重试，未确认权限时不显示保存与发布。保留脱敏记录。
- [x] 1.3 Auth / permissions / secrets。仅当目标技能读回有效写权后验证输入框可编辑、原草稿保留、发布关闭、保存可用。每次重试恰好一次本轮详情读取，不重复提交，不输出身份、凭据或正文。
- [x] 1.4 Legacy compatibility / examples。保留初次错误提示、四轮授权、存储和后续真实写入、无读取权限及原错误检查和清理。重复目标用例，运行 `make verify-ui SHARD=2/3`。
- [x] 1.5 Documentation / migration notes。更新验证矩阵和测试决策，执行格式、lint-scoped、anti-drift、doc-gate、decisions-verify 和 OpenSpec 严格校验。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Resource limits、Release 均不选。只改测试交互和验证，不改生产接口、配置、文件、数据、超时或依赖。
