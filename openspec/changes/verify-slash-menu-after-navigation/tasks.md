## 1. 两轮个人选择

- [x] 1.1 记录两次导航、草稿、监听和清单往返的脱敏时序。用已保存斜杠复现原超时，未保存时作对照。
- [x] 1.2 在真实员工重新登录后分别核对两种草稿时序。每轮确认只用一个斜杠、识别当次 GET，验证返回状态和包条目的隐藏或显示、同一文档、所有者选择不变、错误计数与清理。

## 2. 验证

- [x] 2.1 执行 `make verify-ui-ocu-repeat SPEC=ocu-skill-preference.e2e.ts GREP='a reader sets' REPEAT=5` 及 `OCU_UI_SHARD=3/3 make verify-ui-ocu`，若目标移至其他分片一并补验。保留同文件手选和绑定用例。
- [x] 2.2 运行改动格式检查、`make lint-scoped`、`make anti-drift`、`make doc-gate`、`make decisions-verify`，同步验证矩阵。

Shared state 和 Error handling 覆盖两种导航顺序、迟到响应和失败清理。Legacy compatibility 保留读者和所有者隔离、重新登录及菜单的原有对照。Documentation 记录已验证的边界。不改 API、配置、权限、文件、资源限制、依赖或部署。
