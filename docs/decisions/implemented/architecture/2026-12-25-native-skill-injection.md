---
id: 2026-12-25-native-skill-injection
title: 聊天按当前调用者的技能中心读权限加载原生技能
kind: architecture
status: implemented
date: 2026-12-25
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1298
---

# 聊天按当前调用者的技能中心读权限加载原生技能

## Problem

管理员开启 `BYPASS_ADMIN_ACCESS_CONTROL` 后可以在技能中心添加员工的私有原生技能。聊天仍按管理员的用户 ID 过滤，导致模型收不到正文或清单条目。

## Decision

聊天中间件合并手选、提及和智能体绑定的 ID 后，复用技能中心的 `admin_bypass` 判断。仅当本次调用者是管理员且开关开启，批量读取才省去用户授权过滤。查询始终限定在请求的 ID 内，再按原顺序取全局启用项。提及优先使用正文，不支持内置工具时也使用正文，其他条目进入清单。

## Alternatives considered

用智能体作者的权限读取会让使用者看到自己无权读取的内容。沿用原生详情或 `view_skill` 的管理员特例会忽略开关。按个人添加记录筛选则会让仍可读的智能体绑定失效。

## Consequences

聊天不会改变授权或个人添加记录。下次请求重新判断当前读权和全局状态。原生详情、`view_skill` 的直接读取和脚本包挂载保持原有规则。
