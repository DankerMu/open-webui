---
id: 2026-12-31-account-choice-cleanup
title: 注销账号时在用户删除事务中清理个人选择
kind: architecture
status: implemented
date: 2026-12-31
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D2, DankerMu/open-webui#1446
---

# 注销账号时在用户删除事务中清理个人选择

## Problem

[个人配置表](2026-12-30-agent-knowledge-config.md)按使用者和智能体保存资料引用。注销账号后若留下选择，复用同一用户 ID 的新账号可能继承这些引用。注销的账号也可能是智能体作者，清理时必须保留其他人的选择。

## Decision

管理员和 SCIM 删除账号都经过 `Users.delete_user_by_id`。聊天删除成功后，同一数据库会话先删除用户行，再按 `user_id` 删除该账号在所有智能体上的选择，最后统一提交。写入失败时回滚这两项并向调用方报告异常，允许重试。组成员移除、聊天删除和沙箱清理沿用原来的顺序和提交边界。管理员入口仍在此后处理登录凭据。

## Alternatives considered

只在管理员入口清理会漏掉 SCIM。账号提交后再清理无法在失败时恢复用户行。沿用[智能体删除](2026-12-31-agent-choice-cleanup.md)的 `agent_id` 条件会误删其他使用者的选择。依赖外键级联需要改表，并且 SQLite 可能关闭外键检查。

## Consequences

无配置的账号仍可正常删除。选择清理不改动智能体、资料原件或授权。重建账号不会恢复选择。回退到旧版本后，账号注销会重新留下引用，恢复个人配置读写前须核对回退期间删除或复用的用户 ID。
