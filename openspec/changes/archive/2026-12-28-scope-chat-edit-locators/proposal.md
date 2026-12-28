## Why

(#1363) 侧栏悬停预览与当前聊天可同时包含相同消息 ID。整页定位导致严格匹配失败，无法核对保存归属。

## What Changes

- 限定当前聊天正文的断言、编辑和保存操作。
- 增加正文与预览同时呈现同一 ID 的对照，保留共享助手调用。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-load-identity` — 跨会话编辑验收必须只操作和验证当前聊天，预览不得影响选择。

## Impact

- Issue type: test
- Fixture level: compact
- Upstream suggested level: absent
- Blast radius: 跨会话编辑验收必须只操作和验证当前聊天，预览不得影响选择。
- Selected risk packs: Shared state, Error handling, Legacy compatibility, Documentation
- Evidence floor: [tasks.md](tasks.md)
- 只调整局部浏览器验证，沿用现有设计，不新增 design.md。
