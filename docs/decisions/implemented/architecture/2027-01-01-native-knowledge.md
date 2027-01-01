---
id: 2027-01-01-native-knowledge
title: 原生知识提示与工具共用本轮资料范围
kind: architecture
status: implemented
date: 2027-01-01
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D3, DankerMu/open-webui#1454
---

# 原生知识提示与工具共用本轮资料范围

## Problem

随附模式没有绑定时可以发现可读库。自配选择为空时若复用这条分支，会把未选资料提供给智能体。按文件 ID 直接搜索也可能读到其他库的正文。

## Decision

沿用[本轮检索范围](2026-12-31-agent-retrieval-inputs.md)。知识标签列出有效条目，文件标签只标记正在回答的消息明确附加且仍可读的文件。只有非空范围才装配对应知识工具。工具参数不能替换服务端绑定。

列表和搜索先限定目标再分页。按 ID 匹配正文只读取已选文件或所选库的现有成员。语义查询复用传统检索的逐项授权与命中校验。失效项占满结果时，仍在原集合内扩大查询，直到补足或取完。各库有效片段合并后按相关性去重排序，再取请求数量。引用用类型和 ID 编号，在原件名称后也显示该标识，以区分同名资料。

## Alternatives considered

只过滤最终文字仍会泄露计数、工具结果和来源。只在装配时过滤也挡不住工具直接按 ID 读取。

## Consequences

每次查询可能按所选库分别访问索引。开启知识文件系统时，本组只提供语义查询。其他读取组按[自配读取边界](2026-12-30-agent-knowledge-read-scope.md)继续关闭。回退本组会重新关闭自配的原生知识入口，个人选择不变。
