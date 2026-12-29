## 1. 正文归属

- [x] 1.1 Concurrency / shared state / ordering。正文内外同 ID 时，旧版严格模式失败；修复后两处断言只读正文，外部文本不匹配也可通过，不依赖节点顺序或隐藏预览。
- [x] 1.2 Error handling / rollback / partial outputs。只有外部文本符合预期必须失败，正文内部重复仍须报错。保留页面及控制台错误检查。
- [x] 1.3 Legacy compatibility / examples。复核 visit 全部九处调用及自然完成断言。停止成功与失败两条路径重复通过，保留地址和回复、B 无队列入口、返回 A 后队列可见、失败提示与重试、只向 A 发出一次排队消息。运行 `make verify-ui SHARD=1/3`。
- [x] 1.4 Documentation / migration notes。更新验证矩阵中相关证明边界，运行格式、lint-scoped、anti-drift、doc-gate、decisions-verify 和严格规格检查。

## 2. 不涉及

Public API / CLI / script entry、Config、File IO、Schema、Auth、Resource limits、Release 均不选。只改本文件中的消息断言，不动共享夹具、产品、配置、文件读写、数据契约、授权、时限或依赖。
