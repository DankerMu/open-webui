## Context

- Change surface: `e2e/unnamed-chat-send.e2e.ts` 跨会话加载与 `e2e/chat-send-fixtures.ts` 的 rejectRead。
- Governing invariant: 一次性拒绝归属于 X 的正文导航。预览不能替代该读取，也不能替代任一诊断。

## Goals / Non-Goals

- Must preserve: 真实页面内导航、挂起与释放顺序、Y 状态与读标记、请求次数、精确诊断及额外错误检查。
- Must add/change: 隔离目标读取，按诊断类别给出可定位的失败证据。
- Non-goals: 不改生产行为、其他业务、共享权限、全局时限或重试。保留专门验证预览的用例。

## Decisions

- 在跨会话测试触发导航的边界消除同路径争抢。只设置预览偏好在本地对照中仍有一次失败，需用真实浏览器证据确认实际生效。
- Sibling surfaces: 同循环 R3、S1–S3，共享拒绝处理的 S5、元数据 E6–E8 及笔记 N9，验证预览的 E3。检查 hold 与 afterRead 的路径归属，避免影响其他调用方。
- Seams under test: 侧栏真实操作、X 正文与预览请求、Y 任务和已读、浏览器控制台与页面错误。
- Required evidence: 旧版长悬停三次复现，修后短长操作重复通过；六类缺失或重复反例可辨认；分片见 tasks.md。

## Risks / Trade-offs

- 长悬停是本地可重复条件，历史 CI 证据不足以证明唯一原因。失败诊断只用类别、计数和脱敏信号。
- Review focus: 导航是否实际发生、目标响应是否正确、断言消费是否过宽、相邻调用方兼容。
