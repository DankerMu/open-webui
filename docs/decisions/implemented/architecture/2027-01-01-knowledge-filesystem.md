---
id: 2027-01-01-knowledge-filesystem
title: 知识文件系统只打开本轮可用的文件
kind: architecture
status: implemented
date: 2027-01-01
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge D3, DankerMu/open-webui#1455
---

# 知识文件系统只打开本轮可用的文件

## Decision

沿用[原生知识工具](2027-01-01-native-knowledge.md)绑定的请求范围。启用知识文件系统后，自配请求只有在本轮包含文件或知识库、且原有工具开关允许时才能调用 `kb_exec`。空选择和仅有笔记都不会触发可读库搜索。普通模型和随附模式保留原有命令行为。

目录树和路径解析只遍历本轮允许且调用人可读的库，包含通过会话文件夹获得授权的库。单独选中的文件可按名称或 ID 打开，不暴露所在目录。同一个文件在多个已选库中各有路径，按目录筛选后再按 ID 去重，避免误报同名冲突或重复计数。

每段管道都沿用服务端的范围。直接指定 ID 时，先检查候选集再读文件。读取正文时再次核对单文件选择或当前库成员关系。读取异常不向模型返回内部错误，也不尝试扩大范围。

## Alternatives considered

只过滤目录列表会留下按 ID 打开文件的入口。提前合并同一文件的所有路径又会让其他已选库的子目录查不到它。

## Consequences

逐个打开文件时需要核对成员关系。回退这项接入会再次关闭自配请求的文件系统命令，保留个人选择和原件。
