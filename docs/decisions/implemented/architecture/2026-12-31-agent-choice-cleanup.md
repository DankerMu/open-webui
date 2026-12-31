---
id: 2026-12-31-agent-choice-cleanup
title: 在模型事务中清除旧智能体的个人选择
kind: architecture
status: implemented
date: 2026-12-31
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D2, DankerMu/open-webui#1445
---

# 在模型事务中清除旧智能体的个人选择

## Problem

[个人配置表](2026-12-30-agent-knowledge-config.md)按用户和智能体 ID 存储选择。同一个 ID 可以被重新使用。如果删除智能体、更换所有者或转成大模型时留下这些记录，新智能体就可能继承使用者过去选的资料。

## Decision

模型写入时沿用[代际判定](2026-12-30-agent-generation.md)。更新和导入覆盖都对照锁定的原行，管理员同步按实际写入的所有者及每个 ID 的最后一条定义判定。同主更换基础大模型、随附与自配往返、启停或改授权都保留选择。

身份结束时，按智能体 ID 清除所有人的选择，保留资料原件。单删、全删和同步移除共用删除路径，撤销模型授权时由模型事务统一提交。任一步失败，模型、授权和选择一起回滚。导入仍逐行提交，同步仍整批提交。

## Alternatives considered

外键级联无法识别换主和转大模型，SQLite 还可能关闭外键检查。提交模型后再清理会留下继承旧选择的时间窗口，一旦清理失败也无法回滚模型。

## Consequences

无需改表。清除选择后再恢复旧定义不会恢复选择。回退到缺少清理逻辑的版本前须停用个人配置读写，恢复服务前先核对智能体身份，防止复用旧记录。
