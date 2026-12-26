---
id: 2026-12-25-native-skill-editor-intent
title: 原生技能编辑器区分内容、发布与管理员授权
kind: feature
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1312
---

# 原生技能编辑器区分内容、发布与管理员授权

## Problem

协作者打开编辑器后，管理员可能增撤具名授权或停用技能。回传打开页面时的授权列表和固定启用值会覆盖其他人的修改。

## Decision

编辑器沿用[原生技能保存契约](../architecture/2026-12-25-native-skill-save.md)。员工只见有资格使用的发布开关，管理员另有访问对话框。两者共用草稿，均在保存时生效。普通内容更新省略授权、发布、元数据和启停字段。只改变公开状态时，仅在内容旁附加布尔值 `published`。失去分享权限的管理者仍可撤回。

管理员明确调整定向授权或公开写权时才提交 `access_grants`。新建时没有历史授权，初始选择可随内容一次提交。编辑时先对照当前授权，若已变更则暂停提交，让管理员刷新授权后重新选择，保留未保存的内容。保存成功须核对返回的技能标识、授权列表和此次意图，再以服务端结果更新开关。

## Alternatives considered

- 把每次开关操作单独发送到授权接口，随后保存内容。后一次请求失败会让发布状态和正文分开生效。
- 每次保存都重发最新读到的授权。读取和提交期间发生的调整仍可能被覆盖。

## Consequences

普通内容编辑和发布由服务端在同一写锁内保留其他授权。管理员显式整表替换沿用现有协议，提交前检查可以识别已经发生的冲突，无法排除检查后到写入前的并发替换。[智能体编辑器](2026-12-11-agent-editor-keeps-access-dialog.md)的访问入口继续独立。
