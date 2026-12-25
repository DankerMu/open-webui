---
id: 2026-12-25-native-skill-save
title: 原生技能保存时区分内容编辑和授权变更
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1287
---

# 原生技能保存时区分内容编辑和授权变更

## Problem

原生编辑器打开后，管理员可能已经停用技能或改变授权。保存时用表单默认值替换存量字段会重新启用技能、清空标签，或把旧授权写回。

## Decision

创建和更新沿用[授权接口](2026-12-25-native-skill-publication.md)的管理与分享权限检查。`published` 必须是布尔值，不能与显式 `access_grants` 同时提交。新建时两项都省略则默认私有。更新时两项都省略则保留当前授权，即使作者已失去分享资格。显式授权仍按原规则过滤。

更新先取得技能写锁，再核对当前写权。只合并请求中实际提供的元数据字段，保留原主。旧编辑器固定提交 `is_active: true`，所以内容更新忽略该字段，已有技能的全局启停使用专属开关。内容与授权使用同一事务，在提交前读回实际结果，成功后才发出事件。

## Alternatives considered

- 分两次调用保存和授权接口，第二次调用失败时会留下部分结果。
- 让客户端重新获取授权再保存，仍会覆盖读取之后的修改。

## Consequences

旧客户端可以继续请求整表替换。只想发布或撤回的客户端应提交 `published`，避免携带过期的具名授权。编辑器的提交方式由后续界面任务调整。
