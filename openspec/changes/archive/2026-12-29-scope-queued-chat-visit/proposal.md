## Why

手选技能队列用例切换聊天后用全页消息 ID 核对回复，正文内外有同一 ID 时严格模式报错，阻断后续队列隔离检查（#1426）。

## What Changes

- 在聊天切换和自然完成两处只检查当前正文，复用现有 `inChat`。
- 核对正文内外同 ID 的正反例及所有调用方。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `chat-load-identity` — 仅限 `e2e/manual-skills.e2e.ts` 的两处正文断言及相关验证说明。

## Impact

- Issue type: test
- Fixture level: compact
- Upstream suggested level: absent
- Blast radius: 仅限 `e2e/manual-skills.e2e.ts` 的两处正文断言及相关验证说明。
- Selected risk packs: Concurrency / shared state / ordering、Error handling / rollback / partial outputs、Legacy compatibility / examples、Documentation / migration notes。
- Evidence floor: [tasks.md](tasks.md)
- 只调整局部浏览器验证，沿用现有设计，不新增 design.md。
