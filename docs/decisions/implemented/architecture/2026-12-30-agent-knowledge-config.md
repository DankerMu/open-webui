---
id: 2026-12-30-agent-knowledge-config
title: 按用户和智能体保存个人资料选择
kind: architecture
status: implemented
date: 2026-12-30
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge, DankerMu/open-webui#1440
---

# 按用户和智能体保存个人资料选择

## Problem

同一个智能体可供多人使用，每个人选择的资料可能不同。同一人从不同聊天或团队使用这个智能体时，需要沿用自己的选择。现有授权只能说明用户可以读取哪些资料，无法推断用户选了什么。

## Decision

[Plan 3](../../../plans/2026-12-08-agent-platform.md) 指定的迁移 `01958c1598f3_add_agent_knowledge_config` 接在 `38ca76f0726d` 后，创建空表 `agent_knowledge_config`，不回填存量数据。

- 复合主键 `(user_id, agent_id)` 让每个组合最多保存一行。`agent_id` 上的非唯一索引方便按智能体查找所有相关用户的配置。
- `knowledge` 按顺序保存 JSON 引用数组，可为空数组。没有记录也表示未选择资料。`updated_at` 存储服务端写入的 Unix 秒数。四列均不允许 SQL 空值。
- SQLite 在线升降级复用[上一版迁移](2026-12-24-skill-install-and-name-owner.md)的事务保护。驱动尚未开启事务时，在首条建表或删索引语句前开启写事务，让结构和版本号一起提交或回滚。

## Alternatives considered

- 将选择放入智能体的 `meta` 会把个人资料与多人共享的定义混在一起。按聊天存储又会使同一人在不同聊天中重复配置。
- 仅用复合主键时，按智能体清理无法利用主键的首列定位。额外维护一个索引可以避免扫描整张表。

## Consequences

本次只建立存储，不改变已有用户、智能体和授权。后续写入路径负责校验引用和权限，并在账号删除或智能体身份变更时同步清理个人配置，不依赖外键级联。

降级前须暂停写入，保留可恢复的数据库备份。降级删除索引和整张配置表，重新升级只会建空表。要找回原选择，须从备份恢复配置，并核对账号、智能体身份和资料读取权后再开放写入。若 SQLite 迁移中断，先核对版本号和结构仍与操作前一致，排除故障后重试。
