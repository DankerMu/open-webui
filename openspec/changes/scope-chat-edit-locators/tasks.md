## 1. 当前聊天的消息与编辑控件

- [x] 1.1 在 E3 构造正文和预览同时包含相同消息 ID 的时序，验证旧定位报双匹配，修复后只编辑 Y，不能依赖 DOM 顺序、关闭预览、重试或放宽时限。
- [x] 1.2 核对 `saveY`、`checkY`、`editUserMessage` 及相关编辑控件。Y 路由、标题、消息、保存请求和存储不含 X。核对用户消息为 `edited Y`，回复仍来自 Y，清理及控制台和页面错误检查不减。

## 2. 验证

- [x] 2.1 重复 E3，执行 `make verify-ui SHARD=2/3` 覆盖 E1–E8 及停止用例，若分片改变补跑所在分片。保留按 ID 和按类的调用对照，记录失败与成功结果。
- [x] 2.2 执行格式检查、`make lint-scoped`、`make anti-drift`、`make doc-gate` 和 `make decisions-verify`，同步直接相关说明。

Shared state 和 Error handling 核对同 ID 重叠、旧会话完成与失败及清理。Legacy compatibility 保留共享编辑助手的调用方。Documentation 对照原有验证记录和新场景。不涉及 API、配置、文件、权限、格式、资源上限、部署或生产逻辑，不改 S4 诊断和 D2 创建计数。
