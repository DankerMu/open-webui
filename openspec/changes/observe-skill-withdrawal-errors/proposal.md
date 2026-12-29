## Why

撤回公开写权限后，测试将真实保存的回执替换为空对象。具名只读轮中，一次性保存拦截器撤销时浏览器发出的详情 GET 可能未到达 Vite，页面仍在等待，错误提示尚未出现。保留处理器的对照 80 次均完成（#1399）。

## What Changes

- 保持模拟保存的路由稳定，仅替换本轮目标保存回执，真实后续写入照常执行。
- 从点击前观察本轮写入、详情复核和通知，分别核对具名只读和组写权两轮，保留正常回执和重试检查。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `webui-skill-center` — 仅影响 `e2e/skill-editor.e2e.ts` 撤回公开写权限后检查保存结果的浏览器场景和验证说明。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 仅影响 `e2e/skill-editor.e2e.ts` 撤回公开写权限后检查保存结果的浏览器场景和验证说明。
- Selected risk packs: Concurrency / shared state / ordering、Error handling / rollback / partial outputs、Auth / permissions / secrets、Legacy compatibility / examples、Documentation / migration notes。见 tasks.md。
- Evidence floor: [tasks.md](tasks.md)
