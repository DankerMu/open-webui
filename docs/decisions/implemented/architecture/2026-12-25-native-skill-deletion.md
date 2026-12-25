---
id: 2026-12-25-native-skill-deletion
title: 原生技能、授权和个人添加在同一事务中删除
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1288
---

# 原生技能、授权和个人添加在同一事务中删除

## Problem

原生技能删除前，撤销授权会提前提交。随后删除失败会留下失去授权的技能。原生 ID 可以重用，若遗漏[个人添加记录](2026-12-24-skill-install-and-name-owner.md)，新建的技能会继承原读者的选择。

## Decision

删除请求沿用[内容保存](2026-12-25-native-skill-save.md)的写锁，取得写权后再检查技能是否存在和调用者是否仍有管理资格。用同一数据库连接撤销对应的 `skill` 授权，清除所有用户对 `(native, id)` 的添加记录，再删除技能。即使关闭会话共享，这三步也必须一起提交。

## Alternatives considered

- 授权和添加分别提交会使中途失败无法完整回滚。
- 只按文本键清理会误删同名脚本包的个人添加记录。

## Consequences

成功提交后才返回 `true` 并发送删除事件。数据库写入失败时，事务回滚，接口返回 HTTP 400，让调用方能够提示失败。原生 ID 不保留名称占用。智能体已有的绑定不随删除重写。
