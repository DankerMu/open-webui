---
id: 2026-12-26-native-dollar-mentions
title: 美元符号提及只列个人可用的说明型技能
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1326
---

# 美元符号提及只列个人可用的说明型技能

## Problem

输入 `$` 时，原列表会把可读但尚未添加或已停用的技能列为候选。用户改词后，在等待新结果时按回车也可能插入上一次的选项。

## Decision

复用[功能菜单的个人可用查询](2026-12-26-native-skill-menu.md)。按当前会话查询所有符合条件的说明型技能，收齐各页后将英文键映射到提及所需的 `id`，保留原有名称和说明。键盘和鼠标选择都要核对会话与当前结果。改词、关闭或开始写入时立即清空候选，旧响应不能重新填入。写入结束后，仍打开的候选列表按当前查询重新读取。

## Alternatives considered

- 过滤可读列表中的停用项仍会留下用户尚未添加且没有默认资格的技能。
- 保留旧候选直到新结果到达会让按键和点击误选，后续页失败时也无法确认结果完整。

## Consequences

读取失败会提示错误，用户可以修改搜索词或重新输入 `$` 再查。已有消息继续显示[标记内保存的标签](../architecture/2026-11-11-ocu-skill-display-name.md)，用户移除技能后也不改写历史。斜杠菜单和发送编码保持原样。
