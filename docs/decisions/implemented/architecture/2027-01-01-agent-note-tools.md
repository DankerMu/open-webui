---
id: 2027-01-01-agent-note-tools
title: 自配智能体查看和编辑笔记前复核本轮读权
kind: architecture
status: implemented
date: 2027-01-01
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D3, DankerMu/open-webui#1457
---

# 自配智能体查看和编辑笔记前复核本轮读权

知识组和独立笔记组都能提供 `view_note`，笔记聊天还会自动提供编辑工具。即使编辑失败，区间错误和预期文本不匹配也能暴露原文信息。

## Decision

按[自配读取边界](2026-12-30-agent-knowledge-read-scope.md)开放已接入检查的笔记工具。两组工具绑定同一份[本轮资料](2026-12-31-agent-retrieval-inputs.md)。本轮没有有效笔记时，不提供搜索、查看和替换。笔记聊天的当前笔记不会自动加入范围。

每次调用都在同一数据库快照中复核笔记功能资格、读取授权并加载获准的原文。搜索在计数和分页前限定笔记 ID。查看和替换先核对类型与 ID，越界和不存在返回相同结果。替换沿用原写权检查，通过后才校验区间与预期文本。拒绝时不写入、不发更新通知。

## Alternatives considered

只限制知识组的查看工具，独立笔记组仍可再次注册同名工具。仅在装配时核权，调用时已经撤销的授权仍可能生效。先搜索再过滤会让未选笔记挤掉当页有效命中。

## Consequences

自配每次调用增加授权查询。随附智能体、普通大模型和新建笔记保留原行为。回退会再次关闭自配笔记读取和替换，不改变已保存的个人选择。
