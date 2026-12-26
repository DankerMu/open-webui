---
id: 2026-12-26-native-skill-download
title: 说明型技能下载使用当前详情并保留原文
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1317
---

# 说明型技能下载使用当前详情并保留原文

## Problem

[技能卡片](2026-12-26-merged-skill-cards.md)只列元数据。展示后作者可能修改正文或撤销读权。给已有文件头的原文直接加上新头会重复元数据，逐行拆解又会丢失嵌套字段和类型。

## Decision

可读的说明型卡片按原生标识读取当前详情，沿用原生详情接口的权限。下载不要求添加、全局启用或批量导出权限。提交下载前再次核对[卡片所属会话](2026-12-26-skill-card-choices.md)。读取失败、标识不符、会话失效或离开页面后均不生成下载。

浏览器用现有 YAML 库解析开头独占一行的三条短横线之间的映射。保留语法树中的其他字段，用存储名称和描述替换同名项。描述为空时写入空字符串。被替换字段定义的锚点若仍有引用，将原值移至首个保留的引用。别名校验使用库的默认上限。没有完整映射头、语法错误或引用无效时，把全部输入保留在新头后的正文中。文件名固定为 `SKILL.md`，正文按原换行方式编码为 UTF-8。

## Alternatives considered

- 复用批量导出会额外要求导出权限，产生整表 JSON。
- 复用编辑器的字段预填解析会损失复杂的 YAML 值。转成普通 JavaScript 对象再输出也可能改变时间戳和二进制值的类型。

## Consequences

每次下载重新读取详情。有效文件头的排版可能变化，正文和额外字段保留。脚本包仍使用独立的[原件下载契约](../architecture/2026-12-25-session-skill-download.md)。
