---
id: 2026-12-31-request-knowledge
title: 每次对话按实际智能体和调用人解析个人资料
kind: architecture
status: implemented
date: 2026-12-31
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D3, DankerMu/open-webui#1452
---

# 每次对话按实际智能体和调用人解析个人资料

## Problem

多人共用同一个智能体，模型列表和缓存也在请求之间共享。旧聊天里可能保留已撤权的附件，arena 选中的智能体还可能与入口模型不同。

## Decision

聊天中间件在选定实际模型后、调用过滤器前查询服务端模式。只有自配智能体读取个人配置。模式、智能体资格、调用人的选择和原件读权在同一数据库快照内核对，复用[个人配置读取](../feature/2026-12-31-personal-knowledge-read.md)的判定。

有效条目只写入本次请求的模型副本。没有有效条目时依然标记为受限，允许继续对话。查询故障则在过滤器和检索前终止，不回显私有详情，不更改已存选择。重新生成时重新核对。

## Alternatives considered

把个人选择放进模型缓存会混淆并行请求。在聊天里直接沿用上轮解析结果会错过改选或撤权。拿到非空选择便套用随附路径，会把累计附件重新带入检索。

## Consequences

自配请求增加本人配置和授权查询。继续遵守[自配读取边界](2026-12-30-agent-knowledge-read-scope.md)，附件、文件夹、检索与内置资料工具各自在接入范围校验并通过实际调用验证后才开放。回退时保留原有受限状态和个人配置。
