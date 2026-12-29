## Context

- Change surface: 笔记聊天浏览器测试共用的 historyMenu、openDraft、withNote 和清理时序。
- Governing invariant: 点击按浏览器真实可操作条件执行。用例失败不剥夺本轮资源的清理机会，清理失败不能覆盖原错误。

## Goals / Non-Goals

- Must preserve: N1–N10 所有原断言、先关页再删聊天、错误检查、无关资源和全局时限。
- Must add/change: 通知消失计时能继续，测试本体超时后还有收尾机会，多个错误可分别定位。
- Non-goals: 不改业务、共享权限、通知系统、全局超时或其他测试的行为；不承诺后端持续不可用时能删除数据。

## Decisions

- 只在笔记用例内管理交互和清理。依赖本轮笔记 ID 和它的关联聊天范围，禁止按标题或全局列表删除。
- Sibling surfaces: N1–N10 共用笔记与历史菜单，N1–N3、N5–N8 用 openDraft，N5–N8 共用创建中离开，N4、N9、N10 直接打开历史。
- Seams under test: 真实通知、按钮点击、重开后的模式与发送请求、隔离栈中真实创建和删除的笔记及聊天。
- Required evidence: 对照原有悬停停表及超时、通知消失后正常交互、超时后按 ID 回查、清理报错与无关资源对照，见 tasks.md。

## Risks / Trade-offs

- 历史通知来源没有保留。其他聊天完成事件可重复触发此问题，不能据此认定唯一来源。
- Review focus: 超时预算、收尾顺序、资源归属、错误保留、共享调用方兼容。
