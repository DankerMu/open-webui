## 1. 保存和复核

- [x] 1.1 Concurrency / shared state / ordering。保留具名只读轮旧版重读停滞与稳定处理器对照，核对两轮本次保存、详情请求和提示，不能用其他轮次或旧请求冒充。
- [x] 1.2 Error handling / rollback / partial outputs。两轮空回执均须看到错误、不能误报成功或重复保存。用停滞、迟到、缺失或错误提示等反例验证可辨别失败轮次与阶段，不延长时限、不自动重试。
- [x] 1.3 Auth / permissions / secrets 与 Legacy compatibility / examples。仅替换目标真实更新的回执，保留正常两轮、具名只读真实详情、组写权首个详情无效、四轮授权与存储、草稿、两次手动重试、后续真实写入、无权读取和错误检查。证据不含正文、凭据或身份。核查同文件其他提示用例的差异。
- [x] 1.4 重复运行四轮用例，运行 `make verify-ui SHARD=2/3`，无意外页面与控制台错误。
- [x] 1.5 Documentation / migration notes。更新验证矩阵与测试决策，运行格式、lint-scoped、anti-drift、doc-gate、decisions-verify 和 OpenSpec 严格校验。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Resource limits、Release 均不选。仅核对测试时序，不改外部契约、配置、文件、数据结构、超时或依赖。
