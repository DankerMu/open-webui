## Why

手选技能和智能体绑定测试先创建员工，再启用供应商。读取配置失败或写入后丢失回执时，清理尚未接管员工，导致同栈的后续测试看见遗留账号（#1410）。

## What Changes

- 将供应商启用纳入临时员工的清理范围，取得原配置后才由调用方恢复。
- 分别验证配置读取失败、写入后丢失回执和正常执行，保留原有手选、草稿、模型与绑定断言。

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `webui-skill-center` — 仅影响 `e2e/ocu-skill-preference.e2e.ts` 手选技能测试的临时资源管理与验证说明。

## Impact

- Issue type: test
- Fixture level: expanded
- Upstream suggested level: absent
- Blast radius: 仅影响 `e2e/ocu-skill-preference.e2e.ts` 手选技能测试的临时资源管理与验证说明。
- Selected risk packs: Concurrency / shared state / ordering, Error handling / rollback / partial outputs, Config / project setup, Auth / permissions / secrets, Legacy compatibility / examples, Documentation / migration notes。见任务中的理由。
- Evidence floor: [tasks.md](tasks.md)
