## 1. 首个请求的创建结果

- [x] 1.1 用受控延迟超过原一秒观察窗口，在旧 D2 上复现零条。保留应答前编辑操作；修复后短、长延迟都只创建一条，编辑内容保留，无提前二次请求，释放后 URL 采用唯一 ID。
- [x] 1.2 验证缺失、重复创建或提前提交仍能检出，保留超时上限和原错误检查。核对同文件其他三处计数的触发顺序。

## 2. 验证

- [x] 2.1 运行 `make verify-ui SHARD=2/3`，确认 D2 实际所在分片通过。执行格式、`make lint-scoped`、`make anti-drift`、`make doc-gate` 和 `make decisions-verify`。

Shared state 核对请求和该请求的创建及应答顺序，Error handling 核对三种负对照，Legacy compatibility 保留相邻断言和清理，Documentation 同步验证说明。不改生产代码、接口、权限、文件、配置、依赖或资源上限。
