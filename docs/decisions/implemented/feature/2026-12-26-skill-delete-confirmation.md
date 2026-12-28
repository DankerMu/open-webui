---
id: 2026-12-26-skill-delete-confirmation
title: 技能删除确认绑定类别、键和当前登录会话
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1323
---

# 技能删除确认绑定类别、键和当前登录会话

## Problem

同名的说明型技能和脚本包可以同时出现。删除脚本包还会[保留名称归属](../architecture/2026-12-24-skill-delete-reservation.md)，运行中的沙箱可能仍能读取旧文件。只显示一个名称无法说明将要删除的对象和影响。

## Decision

卡片、[管理员管理清单](2026-12-26-skill-center-access.md)和管理员设置共用删除控件。确认时展示类别、名称与键。脚本包额外说明名称保留、重建资格和旧挂载时效。确认只对打开时的条目和登录会话有效，发送前再次核对管理资格。按住 Shift 也必须确认。

[说明型技能](../architecture/2026-12-25-native-skill-deletion.md)沿用原生删除接口，脚本包按英文名删除。只有布尔值 `true` 代表成功。每次确认最多发出一次删除，回执缺失或不符时提示失败并重读。管理清单与个人可读列表分别刷新。脚本包的[工具行名称](2026-12-26-skill-center-display-name.md)只从当前用户的可读清单刷新。

## Alternatives considered

- 按显示名查找目标可能误删另一类别的条目，显示名本身也能被更改。
- 直接将总数减一会误计只对管理员可见的包。服务器提交后若回执丢失，盲目重发还可能删除同名重建的包。

## Consequences

确认后关闭弹窗不会中止请求。管理入口重新打开时等待未完成的删除和改名。若已确认成功但管理清单读取失败，先移除已删除的行并提示读取错误。删除接口仍按类别和键寻址，无法检测其他会话在确认前删除后又重建同名条目的情形。

2026-12-28 起，[旧管理员设置页签已撤除](../simplification/2026-12-28-retire-admin-skill-tab.md)。技能中心沿用本决定的操作规则。
