---
id: 2026-12-24-ocu-skill-owner-read
title: 脚本包所有者保留个人读权限
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1284
---

# 脚本包所有者保留个人读权限

## Problem

按[原有规则](2026-11-07-ocu-uploaded-skills.md)，管理员将包改为私有后，如果没有把自己列入授权，关闭管理员读取绕过就会让自己上传的包从个人列表消失。

## Decision

按 [Plan 3 第 3 节](../../../plans/2026-12-08-agent-platform.md)，`OcuSkills.readable_skills` 用当前包的 `created_by` 与用户 ID 判断归属。所有者、持有读授权的用户、开启读取绕过的管理员均可读取。个人列表、按名开关和 OCU 内部清单沿用同一查询，均不读取 ZIP。

## Alternatives considered

- 给所有者写一条授权会让管理员替换授权列表时误删这项权限。
- 只在个人列表追加本人的包会让员工看得到条目，却无法开关，也无法在新沙箱中使用。

## Consequences

同名替换不转移归属。关闭个人开关后，包仍在本人的列表里，但从内部清单移除。读权限不改变管理资格、发布状态、会话校验或内部密钥要求。
