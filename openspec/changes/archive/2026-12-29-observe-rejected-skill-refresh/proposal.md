## Why

技能管理用例模拟切换被拒后立即重读列表。一次性拦截撤销与读取重叠时，浏览器记录 GET，但 Vite 在 20 秒内没有收到。保留处理器的两组对照共 700 次均完成重读并恢复开关（#1382）。

## What Changes

- 用例内稳定保留模拟失败的拦截处理，只拒绝第一次目标切换和第一次确认删除，其余请求照常执行。
- 区分拒绝、列表请求、响应和页面恢复步骤，保留取消、编辑、删除与错误检查。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `webui-skill-center` — 限于 `e2e/workspace-tabs.e2e.ts` 技能管理用例、必要的测试辅助及验证说明。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 限于 `e2e/workspace-tabs.e2e.ts` 技能管理用例、必要的测试辅助及验证说明。
- Selected risk packs: Concurrency / shared state / ordering、Error handling / rollback / partial outputs、Auth / permissions / secrets、Legacy compatibility / examples、Documentation / migration notes。见 tasks.md。
- Evidence floor: [tasks.md](tasks.md)
