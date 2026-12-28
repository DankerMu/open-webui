---
id: 2026-12-26-skill-card-publication
title: 技能卡片只提交发布或撤回的选择
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1319
---

# 技能卡片只提交发布或撤回的选择

## Problem

同一英文键可以同时指向说明型技能和脚本包。员工点击发布时，管理员可能刚刚撤销或增加某个组的访问权。服务端保存后，回执也可能丢失。

## Decision

卡片按类别和键调用[说明型技能授权接口](../architecture/2026-12-25-native-skill-publication.md)或[脚本包发布接口](../architecture/2026-12-24-uploaded-skill-publication.md)，只提交布尔值 `published`。说明型核对返回标识和授权中的公开读状态，脚本包核对英文名与公开状态。保存期间禁止重复操作。失败或回执不符时提示用户，随后与成功时一样重读列表。重读失败时只提供读取重试。

管理员和有管理资格的员工可以撤回公开。员工新发布还要同时有技能分享和公开分享权限。说明型沿用写协作，脚本包只允许所有者或管理员管理。开关沿用[卡片操作的会话检查](2026-12-26-skill-card-choices.md)。

## Alternatives considered

- 把已知的授权整表回送会覆盖管理员的并发修改，也要求员工读取本来无需知道的授权。
- 一律把失败的开关拨回旧位置，会在实际已提交时显示错误状态。

## Consequences

撤回后若失去写权限，下一次列表读取会收起管理操作。技能的全局启用、个人添加与关闭状态仍独立保存。智能体发布对话框的[原生技能发布步骤](2026-12-28-agent-native-publication.md)也已复用公开状态写入和回执校验。
