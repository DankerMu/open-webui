---
id: 2026-12-26-skill-consumer-navigation
title: 已验证员工可进入技能中心，管理操作另查权限
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1314
---

# 已验证员工可进入技能中心，管理操作另查权限

## Problem

工作空间入口、页签和页面分别检查权限。没有工作空间管理权限的员工即使可读某项技能，也进不了[技能中心](2026-12-26-merged-skill-cards.md)。布局只在挂载时检查一次，站内跳转还会复用原来的布局。

## Decision

侧栏和用户菜单按已验证的员工或管理员身份显示工作空间入口。所有这类用户都能浏览技能，其他页签继续沿用各自权限和插件条件。工作空间按可见页签的顺序落点，智能体优先，其次是技能。关闭 OCU 仍能查看说明型技能。

技能管理仍要求管理员身份或员工的 `workspace.skills` 权限。创建按钮和编辑器路由共用这一判断，具体条目的写权限继续单独检查。布局根据 SvelteKit 匹配的当前路由和导航目标决定能否渲染子页，拒绝时返回首页，避免在跳转期间读取编辑详情。

## Alternatives considered

- 给所有员工开启 `workspace.skills` 会连同创建和管理能力一起授予。
- 只隐藏创建和编辑按钮，仍能通过已有地址打开编辑器。

## Consequences

工作空间权限全部关闭的已验证员工只能看到技能页签。身份验证、待审核处理、服务端授权和用户的侧栏固定选项保持原样。
