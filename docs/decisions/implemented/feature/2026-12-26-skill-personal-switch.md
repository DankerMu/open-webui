---
id: 2026-12-26-skill-personal-switch
title: 脚本包个人开关单独显示用户的关闭偏好
kind: feature
status: implemented
date: 2026-12-26
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1324
---

# 脚本包个人开关单独显示用户的关闭偏好

## Problem

员工打开尚未添加的包时，服务器已取消个人关闭，但[实际可用状态](../architecture/2026-12-24-uploaded-skill-eligibility.md)仍为假。直接用这个状态回显开关，会让用户误以为保存失败。

## Decision

技能中心和旧个人设置共用个人开关。所有可读脚本包都能单独开关。控件根据中心条目的 `disabled` 显示个人选择，缺少默认资格且未添加时标明「未添加」。可用性沿用 `enabled`。说明型技能继续使用原有的全局启用控件。

开关只向脚本包的 `toggle` 接口发送用户的选择。写入期间拦住重复点击和键盘操作，失败时回退并提示。写入结束后两处都重新读取中心数据，即使丢失回执也能看到实际结果。旧设置按页读取全部可读脚本包，页数或内容不一致时不展示残缺清单。

## Alternatives considered

- 打开开关时顺便[添加](2026-12-26-skill-card-choices.md)会改变「我的」清单，也会丢失用户独立控制两项选择的能力。
- 为旧设置沿用轻量清单会缺少个人关闭字段。服务端仍保留原有清单供斜杠菜单和历史工具行读取。

## Consequences

重新登录和移除后再添加都沿用本人选择。下次打开斜杠菜单时读取最新可用状态。[历史工具行](2026-12-26-skill-center-display-name.md)仍可显示已关闭包的可读名称。旧设置保留期间，超过一页的清单需要多次请求。

2026-12-28 [撤除个人页签](../simplification/2026-12-28-retire-personal-skill-tab.md) 后，个人开关只保留在技能中心。
