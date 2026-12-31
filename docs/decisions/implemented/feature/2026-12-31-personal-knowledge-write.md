---
id: 2026-12-31-personal-knowledge-write
title: 按智能体身份整组替换本人的资料选择
kind: feature
status: implemented
date: 2026-12-31
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D2/D6, DankerMu/open-webui#1448
---

# 按智能体身份整组替换本人的资料选择

## Problem

从打开配置到保存期间，资料可能失权，智能体也可能被删后重建。只凭路径上的 ID 写入，旧页面就可能把资料带到另一个智能体。

## Decision

使用者先[读取本人的配置](2026-12-31-personal-knowledge-read.md)，再把响应的 ETag 原样放进 `If-Match`，向同一路径 PUT 完整选择。每项只提交类型和 ID。重复引用按首次出现顺序保留一项。提交空数组清空这一份选择，原件和授权不变。

保存与[智能体清理](../architecture/2026-12-31-agent-choice-cleanup.md)共用模型写锁。SQLite 先取得写事务，PostgreSQL 锁定模型行。事务内还锁定并复核账号，以配合[注销清理](../architecture/2026-12-31-account-choice-cleanup.md)。沿用读取入口的智能体资格、模式和资料读权判定。目标符合条件后，缺少版本返回 428，版本不匹配返回 412，须重新读取。任一资料不可用统一返回 403。全部通过才替换本人对该智能体的选择，写入失败时整组回滚。

GET 与 PUT 在各自的事务内联查仍存在的组和成员关系。PostgreSQL 对成员行加共享锁，防止把已撤销的成员资格与稍后新增的组授权拼在一起。文件与知识库、频道、共享聊天或随附智能体的关联和授权共用同一可串行化事务。笔记的默认功能权限、组权限和原件读权也取自同一快照，即使关闭会话共享也不能拆开读取。SQLite 的 GET 显式开启读事务。PostgreSQL 遇到序列化冲突或并发首次插入冲突时，PUT 回滚后用新快照从头复核，最多尝试三次。

## Alternatives considered

逐项保存会在中途失败时丢失上次完整选择。仅在加锁前比较版本无法防止检查后换主。把配置更新时间当作身份版本会阻止同一智能体上的正常重复保存。

## Consequences

同一智能体的保存需要等待前一笔事务完成。同一身份以最后一次成功提交为准，重存时省略的引用即使恢复权限也不会重新出现。回退时停用 PUT，保留已提交的选择和资料原件，GET 仍按当前权限读取。
