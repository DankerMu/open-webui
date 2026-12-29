## Why

N8 打开笔记聊天后，其他聊天的通知可能出现在指针下，暂停消失倒计时并遮挡历史按钮。真实通知对照两次耗尽测试时限，清理读取超时掩盖点击错误，留下笔记和聊天（#1371）。

## What Changes

- 让笔记聊天历史入口在有通知时仍能正常操作，不绕过浏览器点击检查。
- 本轮资源的清理有独立执行机会，初始失败与清理错误各自可见。保留所有业务、页面与控制台断言。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `e2e-chat-cleanup` — 只涉及 `e2e/note-chat-draft.e2e.ts` 的历史菜单、笔记聊天清理和相关测试说明。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 只涉及 `e2e/note-chat-draft.e2e.ts` 的历史菜单、笔记聊天清理和相关测试说明。
- Selected risk packs: Concurrency / shared state / ordering、Resource limits / large input / discovery、Error handling / rollback / partial outputs、Auth / permissions / secrets、Legacy compatibility / examples、Documentation / migration notes。见 tasks.md。
- Evidence floor: [tasks.md](tasks.md)
