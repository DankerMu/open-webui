---
id: 2026-12-28-retire-admin-skill-tab
title: 管理员在技能中心管理脚本包
kind: simplification
status: implemented
date: 2026-12-28
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1333
---

# 管理员在技能中心管理脚本包

## Problem

[管理员操作已在技能中心验收](../testing/2026-12-27-skill-center-admin-checks.md)。原设置页签会在挂载时读取整个管理清单。只从侧栏隐藏按钮，旧书签仍能选中专属组件并触发读取。

## Decision

移除管理员页签的注册、搜索、图标、内容和专属容器。设置收到已撤除的管理员页签标识时，按现有注册表找不到对应项，回到「通用」。普通用户不能打开管理员页签。个人设置仍按工作区开关显示「工作区 Skills」。

[上传](../feature/2026-12-26-skill-center-upload.md)保留中心弹窗。管理员通过卡片或「管理 · 脚本包」[授权](../feature/2026-12-26-skill-center-access.md)、[改名](../feature/2026-12-26-skill-center-display-name.md)和[确认删除](../feature/2026-12-26-skill-delete-confirmation.md)。管理清单仍按需读取，与个人可读范围分开。

## Alternatives considered

- 只删除渲染分支会留下空的搜索结果入口和失效的深链接。
- 将管理员书签重定向到个人页签会混淆管理权与个人可用性，工作区关闭时也没有这个页签。

## Consequences

旧管理员书签不会自动打开管理清单。组件测试改在中心清单核对授权回执、失败重读与删除结果。工作区开启和关闭都检查旧书签、关键词和其他管理员设置。个人页签及设置文件的行数约束留到任务 52.1 一起处理。

2026-12-28 [撤除个人页签](2026-12-28-retire-personal-skill-tab.md) 后，两个旧书签都回到「通用」。
