---
id: 2026-12-31-personal-knowledge-read
title: 每次读取个人配置都按使用者权限重算可用资料
kind: feature
status: implemented
date: 2026-12-31
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D2/D6, DankerMu/open-webui#1447
---

# 每次读取个人配置都按使用者权限重算可用资料

## Problem

分享、笔记功能和文件处理状态随时可能变化。使用者暂时失去读权后，原引用仍要保留，失效资料的名称和标识则不能出现在响应中。

## Decision

`GET /api/v1/agents/{id}/knowledge` 用一条查询核对智能体的启用状态、读取授权、模式和当前会话用户的配置。智能体沿用中心列表的管理员开关。ETag 取自[智能体代际](../architecture/2026-12-30-agent-generation.md)的摘要，只标识目标身份。成功、拒绝和读取故障的响应均禁止缓存。发送响应时，全局缓存设置保留接口明确设置的 `no-store`，以免切换账号或撤权后复用旧响应。

知识库和笔记按类型批量查询，文件只取处理成功的记录。三者沿用原件详情的读权，笔记另查功能资格。文件共用现有反查，在本入口向上传递知识库查询错误。按原顺序返回有效资料的当前名称、类型和 ID，其他引用只计数。

## Alternatives considered

缓存上次的可读结果会泄露已撤权资料。把授权查询失败当成无权，会让用户误以为原选择已失效。读取时清理失效项会丢失恢复授权后仍有效的选择。

## Consequences

没有记录时返回空选择，不补写数据。每次读取都有授权查询开销，查询故障时整次读取失败，可重试。回退时停用读取入口，保留配置和原件。已有文件接口保持原有错误处理方式。
