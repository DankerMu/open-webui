---
id: 2026-12-24-native-skill-management
title: 原生技能写入同时检查工作空间权限与资源写权
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1285
---

# 原生技能写入同时检查工作空间权限与资源写权

## Problem

原生技能的创建接口曾允许只有导入权限的员工创建技能。管理员撤回员工的工作空间技能权限后，员工仍能凭所有权或旧写授权修改已有技能。

## Decision

[Plan 3](../../../plans/2026-12-08-agent-platform.md) 的原生技能写入口在 `routers/skills.py` 统一检查资格。管理员可以管理全部原生技能。员工创建时需要有效的 `workspace.skills` 权限，更新内容、修改授权、全局启停和删除还要求本人拥有该技能或持有写授权。已有技能先查是否存在，保留原有的 404 响应。

## Alternatives considered

- 只隐藏界面操作无法拦住旧页面或直接发出的请求。
- 撤销员工的资源授权会丢失原来的协作关系，也无法限制员工修改自己拥有的技能。

## Consequences

平台的[默认权限](../feature/2026-12-09-agent-platform-default-permissions.md)和组权限仍按原规则生效。恢复管理权限后，员工可以继续使用仍然有效的写授权。详情读取、授权内容过滤及脚本包管理规则保持不变。
