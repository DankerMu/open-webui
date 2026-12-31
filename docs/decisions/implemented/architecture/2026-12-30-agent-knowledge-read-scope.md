---
id: 2026-12-30-agent-knowledge-read-scope
title: 自配智能体隐藏作者绑定时同步限制资料读取
kind: architecture
status: implemented
date: 2026-12-30
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge, DankerMu/open-webui#1443
---

# 自配智能体隐藏作者绑定时同步限制资料读取

## Problem

旧自配智能体可能留有作者绑定。直接把绑定清空会让知识库工具列出调用者能读的所有库。笔记聊天还能自动读取当前笔记，聊天历史会把旧附件重新加到提示中。

## Decision

模型对外输出 JSON 和生成聊天注册表时去掉自配智能体的 `meta.knowledge`。[发布校验](../feature/2026-12-10-agent-publish-rules.md)和内部写操作仍使用原定义。实际模型选定后重新查询服务端的身份和模式，查询失败即终止。只有具备基础大模型且模式精确为 `user` 的智能体进入受限状态。

每个模型分支保留自己的请求元数据，防止供应商调用合并回其他分支的附件。自配请求保留历史文字，跳过附件、文件夹资料和笔记自动读取，同时从可调用工具中移除知识库、聊天文件和笔记读取入口，包括会读取原文的笔记编辑。其他工具遵守原有开关。

## Alternatives considered

只改提示词无法阻止按 ID 调用工具。直接改数据库或在内部模型对象上删除绑定会影响现行的发布检查和资料清理。

## Consequences

每个请求按最终模型 ID 增加一次查询。个人配置和明确附件接入前，自配智能体可以继续聊天，但不能通过这些入口取资料。各入口在有范围校验和实际调用证据后分别开放。
