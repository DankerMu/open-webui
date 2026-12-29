## 1. 隔离栈中的资源生命周期

- [x] 1.1 Concurrency / shared state / ordering 与 Error handling / rollback / partial outputs。员工创建成功后分别让配置读取失败、更新已提交但丢失回执。先在旧代码上证明账号残留，再证明原错误可见、同 ID 从存在变为不存在、删除仅一次。栈销毁前读回。
- [x] 1.2 Config / project setup 与 Auth / permissions / secrets。只清理本用例创建的资源。读取失败不写配置，回执丢失只由共享夹具恢复。用内存比较证明恢复，无配置、凭据、邮箱输出。
- [x] 1.3 测试清理报错时仍尝试恢复，恢复失败时员工仍已清理。成功后同样按 ID 确认无残留，不重复删除。
- [x] 1.4 Legacy compatibility / examples。运行 `make verify-ui-ocu-repeat SPEC=ocu-skill-preference.e2e.ts REPEAT=2`，同栈保留原有手选、草稿、模型接收、绑定和页面错误检查。
- [x] 1.5 Documentation / migration notes。核对验证矩阵中的覆盖范围和故障注入的证明边界，运行格式、范围检查、anti-drift、doc-gate、decisions-verify、OCU 对应分片和 OpenSpec 严格校验。

## 2. 不涉及

Public API / CLI / script entry、Schema、File IO、Resource limits、Release 均不选。既有测试使用已有接口，不改入口、存储格式、文件、容量限制或依赖。
