## Why

(#1397) D2 在首个请求被记录后只等一秒就计数。异步创建比这更慢时，即使最终只创建一条聊天也会误报。

## What Changes

- 保留首个应答发出前的编辑，按创建完成信号检查数量和身份。
- 用短延迟、长延迟和错误对照验证判据。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-stop-before-answer` — 创建、提交与应答的顺序需要可区分，否则可能掩盖重复发送或误报缺少聊天。

## Impact

- Issue type: test
- Fixture level: compact
- Upstream suggested level: absent
- Blast radius: 创建、提交与应答的顺序需要可区分，否则可能掩盖重复发送或误报缺少聊天。
- Selected risk packs: Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [tasks.md](tasks.md)
- 只调整局部浏览器验证，沿用现有设计，不新增 design.md。
