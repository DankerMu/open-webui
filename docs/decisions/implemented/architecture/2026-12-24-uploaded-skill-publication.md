---
id: 2026-12-24-uploaded-skill-publication
title: 脚本包发布与撤回只改变公开授权
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1296
---

# 脚本包发布与撤回只改变公开授权

## Problem

原有管理员接口按整张授权列表保存。员工所有者不应看到定向授权，用旧列表发布还可能覆盖管理员刚刚新增或撤销的授权。

## Decision

[Plan 3 第 3 节](../../../plans/2026-12-08-agent-platform.md)的发布接口只接收布尔值。先取得[名称锁](2026-12-24-skill-grant-toggle-ordering.md)，核对创建标识、当前所有者与管理资格。员工发布还须具备技能分享和公开分享权限。撤回只要求管理资格。

发布补上缺少的 `user:*:read`，撤回移除该包的用户通配授权。事务内读回实际公开状态，提交成功才返回结果。同名重建使等待中的旧请求失效。

## Alternatives considered

- 让客户端回传完整授权会暴露定向授权并覆盖其他人的改动。
- 发布与撤回都要求分享权限，会让失去分享权限的所有者无法停止公开。

## Consequences

用户和分组的定向授权、个人选择及包内容不变。员工公开的包仍遵循[个人可用性规则](2026-12-24-uploaded-skill-eligibility.md)，不会自动加入其他人的沙箱。
