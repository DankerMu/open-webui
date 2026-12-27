---
id: 2026-12-27-slash-skill-selection
title: 斜杠菜单按个人可用性列出两类技能
kind: feature
status: implemented
date: 2026-12-27
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1327
---

# 斜杠菜单按个人可用性列出两类技能

## Problem

可读的说明型技能可能尚未添加。脚本包还可以单独关闭。两类条目可能英文键和显示名都相同，按键或名称合并会选错对象。若只记录键盘位置，稍后插入的结果也可能改变选择。

## Decision

说明型技能与[美元符号提及](2026-12-26-native-dollar-mentions.md)共用可用清单查询和标记字段。收到所有分页后才显示。脚本包沿用[个人清单](2026-12-26-skill-personal-switch.md)，只显示可用项。完整可读清单仍用于[历史工具行](2026-12-26-skill-center-display-name.md)。工作区关闭时不请求包，提示词和说明型技能照常读取。

命令、提示词、说明型技能和脚本包按界面顺序组成键盘候选。用户明确选中某行后，其他分组的响应到达时按原条目恢复位置。改词时清空旧搜索结果。会话失效或个人选择正在写入时不允许使用旧候选。

## Alternatives considered

- 只过滤原生列表中的停用项会留下尚未添加且没有默认资格的技能。
- 用个人可用项填充工具行名称缓存会让已关闭包的历史标签回退到英文名。

## Consequences

工作区开启时，菜单在打开和个人状态更新后读取脚本包，改词只做本地匹配。说明型技能按搜索词查询，提示词独立加载。包的提及继续使用 `ocu--` 前缀，两类选择都保持原有消息格式。
