---
id: 2026-12-28-retire-personal-skill-tab
title: 个人脚本包开关只保留在技能中心
kind: simplification
status: implemented
date: 2026-12-28
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1334
---

# 个人脚本包开关只保留在技能中心

## Problem

[管理员页签](2026-12-28-retire-admin-skill-tab.md)撤除后，个人设置里还有相同名称的页签。它会单独读取全部可读脚本包，旧书签仍能绕过侧栏直接选中它。移除最后一个页签还会触发原有的设置文件行数例外退出条件。

## Decision

移除个人页签的注册、搜索词、按钮、内容和专用清单读取。旧个人和管理员书签通过各自的注册表校验，找不到入口就打开「通用」。普通员工仍不能打开管理员设置。

[个人开关](../feature/2026-12-26-skill-personal-switch.md)只在技能中心卡片上显示，保留个人选择与实际可用状态的区别。原有记录不变。聊天仍按个人可用性读取斜杠菜单，历史工具标签保留可读名称。

依照 [Plan 3 Ledger 27](../../../plans/2026-12-08-agent-platform.md)，本次同步改写 `constraints.yaml` 中 `SettingsModal.svelte` 的例外理由和退出条件。上限仍为 1365 行，WP10 的对外服务页签完成后收紧到实际行数。文件缩至 800 行以内时删除例外。

## Alternatives considered

- 只隐藏按钮仍可能留下旧书签触发的数据请求。
- 立即把上限降到本次行数会提前占用已批准留给 WP10 的余量。

## Consequences

设置搜索不再提供工作区 Skills 页签，旧书签不会请求脚本包偏好或管理清单。原生技能的全量分页仍检查类别、完整性与重复项。浏览器核对两个旧链接、开关两态、员工可见范围和中心保存后重读。
