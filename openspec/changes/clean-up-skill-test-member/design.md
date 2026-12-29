## Context

- Change surface: 手选与绑定用例的员工创建、供应商启用和清理，及其验证说明。
- Governing invariant: 员工一经创建便始终有且只有一个清理方；供应商配置恢复责任只在启用成功返回时转交给调用方。

## Goals / Non-Goals

- Must preserve: 原有两次发送、模型接收、草稿、历史标签、员工与管理员错误检查以及先关会话再删聊天的顺序。
- Must add/change: 启用失败也清理员工，调用方仅恢复已取得的配置，清理动作互不阻断。
- Non-goals: 不改生产代码、权限、共享供应商及员工夹具契约或其他测试。

## Decisions

- 在现有用例内建立资源清理范围，避免把测试账号管理下沉到不持有该账号的供应商夹具。
- Sibling surfaces: 复核 `ocu-agent-editor-bindings.e2e.ts`、其余 `enableStubProvider` 调用、`ocu-skill-fixtures.ts` 的失败恢复和 `agent-fixtures.ts` 的批量清理。相邻个人开关测试无需启用供应商。
- Seams under test: 隔离栈管理员请求、配置读写、按创建 ID 读回员工、真实员工发送和模型接收。
- Required evidence: 配置读失败时零写入，写入丢回执时仅一次恢复，两者都报告原错误且不留员工。正常同栈重复执行与清理故障对照见 tasks.md。

## Risks / Trade-offs

- 清理或恢复报错可能中断下一步。独立尝试并保留错误信号，禁止吞错。
- Review focus: 配置交接时点、清理次数和归属、秘密保护、原断言与回归证据。
