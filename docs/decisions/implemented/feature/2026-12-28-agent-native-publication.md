---
id: 2026-12-28-agent-native-publication
title: 一并发布原生技能时保留最新的定向授权
kind: feature
status: implemented
date: 2026-12-28
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1338
---

# 一并发布原生技能时保留最新的定向授权

## Problem

智能体发布被拒后，作者可以一并发布自己的原生技能。旧流程先读取技能，再把公开读授权加到整份授权列表后提交。管理员在两次请求之间撤销的组授权会被恢复，刚授予个人的权限也可能丢失。

## Decision

创建、编辑和卡片共用的对话框只允许选择本人尚未公开的技能。员工须有技能管理和两项分享权限，管理员仍须是所有者。等待期间失去资格会取消原选择，恢复权限后须重新选择。登录变化或关闭对话框会阻止后续步骤和重试。

复用[技能卡片](2026-12-26-skill-card-publication.md)的发布方法，只提交 `{published: true}`。服务端在[授权事务](../architecture/2026-12-25-native-skill-publication.md)中保留最新定向授权。只有回执中的技能 ID 匹配且授权含 `user:*:read` 时才能继续。知识库仍沿用原有读取和更新流程。

## Alternatives considered

- 临提交前再读技能，仍无法排除管理员在读取后修改授权。
- 只检查成功状态码，无法识别未存下公开读授权或回错技能的应答。

## Consequences

失败时对话框指出无法公开的依赖，不展示服务端错误原文。已成功的步骤不回滚。全部所选依赖都确认公开后，才重试一次原智能体请求。
