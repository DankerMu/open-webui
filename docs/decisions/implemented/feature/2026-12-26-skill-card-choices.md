---
id: 2026-12-26-skill-card-choices
title: 技能卡片单独管理个人添加记录
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1316
---

# 技能卡片单独管理个人添加记录

## Problem

员工可读的技能不一定可用。显式添加过的技能也可能后来成为默认可用项。根据当前是否可用来选择按钮会误删添加记录，或让用户无法移除过去的选择。

## Decision

[两类卡片](2026-12-26-merged-skill-cards.md)都按 `added` 提供移除。没有显式记录且没有默认资格时才提供添加。可用状态取自 `enabled`，脚本包另标示个人关闭状态。管理资格只限制编辑、全局开关和删除。

[个人选择](../architecture/2026-12-25-personal-skill-installation.md)按类别和键提交，写入期间暂停其他卡片写入。回执必须对应请求的类别、键和选择。请求结束后读取当前视图，保留搜索和分页条件。即使回执丢失，也要以实际清单为准。

站内离开再返回时，旧页面可能还在写入。新页面等当前会话的写入结束后再读卡片，避免再次提交旧选择。切换账号或重新登录会清空计数，旧请求结束不会干扰新会话。

## Alternatives considered

- 按名称更新所有卡片会连带改变另一类别的同名项。
- 在浏览器中直接反转可用状态，会忽略全局停用和个人关闭，也无法判断撤权或末页移除后的补位。

## Consequences

写入后需要回读。读取失败时只能重试读取。恢复授权后仍可看到此前的个人选择。
