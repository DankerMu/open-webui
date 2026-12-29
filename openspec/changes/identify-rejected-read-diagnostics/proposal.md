## Why

S4 只按路径挂起读取。真实浏览器在点击前悬停 650 毫秒时，三次都是侧栏预览先取到唯一的 404，正文返回 200，组件诊断缺失。相同的计数超时文案掩盖了具体类别（#1349）。历史 CI 没有保留请求来源。

## What Changes

- 确保 X 的正文加载接收指定的延迟响应，保留向 Y 切换的真实导航以及各阶段的检查。
- 拒绝读取的诊断按 HTTP、聊天 API、组件分别报告，保留精确匹配和未消费错误检查。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-load-identity` — 影响 S4 所在的跨聊天加载用例、共享 rejectRead 的失败信息和对应验证说明，不改生产侧栏或聊天行为。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 影响 S4 所在的跨聊天加载用例、共享 rejectRead 的失败信息和对应验证说明，不改生产侧栏或聊天行为。
- Selected risk packs: Concurrency / shared state / ordering、Error handling / rollback / partial outputs、Auth / permissions / secrets、Legacy compatibility / examples、Documentation / migration notes。见 tasks.md。
- Evidence floor: [tasks.md](tasks.md)
