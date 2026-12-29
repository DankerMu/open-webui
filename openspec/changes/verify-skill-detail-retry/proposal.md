## Why

撤回公开写权限的第四轮检查中，按下重试按钮后错误通知可能移到指针下，松开时点击落在别处。操作正常返回却没有详情读取，随后等待输入框超时（#1391）。

## What Changes

- 验证错误提示后，等遮挡消失再正常点击重试，区分未发起、失败或有效的详情读取。
- 覆盖读回再次失败后仍可重试，以及恢复组写权编辑时不重复保存。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `webui-skill-center` — 仅限 `e2e/skill-editor.e2e.ts` 的第四轮详情重试及对应测试说明。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 仅限 `e2e/skill-editor.e2e.ts` 的第四轮详情重试及对应测试说明。
- Selected risk packs: Concurrency / shared state / ordering、Error handling / rollback / partial outputs、Auth / permissions / secrets、Legacy compatibility / examples、Documentation / migration notes。见 tasks.md。
- Evidence floor: [tasks.md](tasks.md)
