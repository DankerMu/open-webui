---
id: 2026-12-25-native-skill-publication
title: 在原生技能授权事务中单独处理公开状态
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1286
---

# 在原生技能授权事务中单独处理公开状态

## Problem

员工打开技能卡片后，管理员可能已经增加或撤销某个组的权限。发布时回传整份旧授权会覆盖管理员的改动。重新过滤已有的授权还会删掉当前操作者无权自行分配的条目。

## Decision

原生技能的 `POST /api/v1/skills/id/{id}/access/update` 接受严格布尔字段 `published` 或旧的 `access_grants` 数组。只能提供一个字段。发布只补齐 `user:*:read`，撤回清除用户通配授权。显式替换仍沿用既有授权过滤。两种请求都必须符合[原生技能管理规则](2026-12-24-native-skill-management.md)。员工写入公开读或写授权需要两项技能分享权限，失去其中任一项仍能撤回。

两种请求先取得同一技能的写锁，再检查权限、修改授权并读取结果。PostgreSQL 锁定技能行。SQLite 的行锁语句不生效，先对该行执行不改变时间戳的更新以取得写锁。单项授权和整表替换均由调用方提交，关闭会话共享时也必须使用持锁连接写入和读回授权。成功提交后才发送技能更新事件。

## Alternatives considered

- 先在客户端重新拉取授权，仍然无法排除读取与写入之间的并发修改。
- 单独提交通配授权会提前释放技能锁，后续步骤失败时无法回滚这次修改。

## Consequences

新客户端可单独发布或撤回。旧客户端仍可整表替换，提交的公开授权未获许可时整次拒绝。[创建与编辑](2026-12-25-native-skill-save.md)也复用这套公开状态校验和授权写入规则。
