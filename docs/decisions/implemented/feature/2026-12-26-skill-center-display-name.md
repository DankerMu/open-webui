---
id: 2026-12-26-skill-center-display-name
title: 在技能中心修改脚本包显示名并更新历史工具行
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1322
---

# 在技能中心修改脚本包显示名并更新历史工具行

## Problem

管理员和有管理资格的所有者可以[修改显示名](../architecture/2026-12-25-owner-skill-labels.md)。员工收到的回执没有管理员的授权清单。历史工具行已读过名称后，单独刷新卡片仍会留下旧标签。

## Decision

中心卡片、管理员的[脚本包管理清单](2026-12-26-skill-center-access.md)和旧设置使用同一编辑控件。打开时显示存储值，按英文键提交原始输入。核对回执中的英文键和服务器去掉首尾空白后的值。清空后卡片只显示一次英文名。被拒时保留输入和服务端原因，允许修正重试。

沿用[工具行名称来源](../architecture/2026-11-11-ocu-skill-display-name.md)。完成写入后重新读取当前用户的可读清单，包含未添加和已关闭的包。斜杠菜单与工具行共用读取顺序。变更前发出的请求不能覆盖新结果，切换账号后丢弃旧名称。失去响应时也刷新，因为写入可能已经提交。

## Alternatives considered

- 用管理清单或保存回执直接更新工具行，可能把仅管理员可见的标签带入聊天。
- 只读个人已启用清单，会让已关闭的包在历史聊天里失去可读的显示名。

## Consequences

每次保存额外读取一次个人清单。读取失败时工具行回退到英文名，下次打开斜杠菜单可以重新获取。消息中已有的提及文本、脚本内容、挂载名和个人选择不变。
