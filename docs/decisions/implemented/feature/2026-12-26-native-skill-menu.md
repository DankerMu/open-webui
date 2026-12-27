---
id: 2026-12-26-native-skill-menu
title: 聊天功能菜单按个人可用范围读取说明型技能
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1325
---

# 聊天功能菜单按个人可用范围读取说明型技能

## Problem

员工能读到的说明型技能可能尚未添加，智能体也可以绑定这类技能。功能菜单原先只看全局启用状态，会把这些条目列为手选项。

## Decision

打开功能菜单和搜索时，按当前会话向技能中心查询 `kind=native&usable=true`。复用[个人开关](2026-12-26-skill-personal-switch.md)的分页读取，核对类别、总数、条数、重复键和可用状态。所有页都返回后才展示结果。

菜单保留当前查询的结果。改词、关闭、切换会话或开始写入时让旧查询失效。只有不带搜索条件的完整结果才能剔除失效手选。搜索和失败重试不会移除其他有效选择。原有可读缓存继续供其他入口使用，[智能体绑定的注入](../architecture/2026-12-25-native-skill-injection.md)仍由后端独立处理。

## Alternatives considered

- 只过滤可读缓存缺少当前用户的添加记录和默认资格。
- 只取第一页会漏掉后续技能，也可能把后续页上的手选当成失效选择。

## Consequences

每次打开菜单都会重新读取可用清单。列表较长时需要多次请求。读取失败时收起旧选项并提供重试，已有手选等待下次完整读取再核对。
