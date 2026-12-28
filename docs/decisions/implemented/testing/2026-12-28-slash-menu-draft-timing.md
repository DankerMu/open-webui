---
id: 2026-12-28-slash-menu-draft-timing
title: 按草稿状态验证重返新对话后的斜杠菜单
kind: testing
status: implemented
date: 2026-12-28
supersedes: none
references: ocu-uploaded-skill-ui, DankerMu/open-webui#1395
---

# 按草稿状态验证重返新对话后的斜杠菜单

## Problem

读者按 Escape 后输入框仍有一个斜杠。重返新对话时，已保存的草稿会自动打开菜单。等到点击输入框才监听清单，可能已错过响应。再输入一次会得到 `//`，菜单随之消失。

## Decision

[个人开关用例](../../../agents/verification-matrix.md#workspace-tabs--personal-package-switches)在读者重新登录后走两条路径。一条等到首个斜杠写入草稿，另一条只暂缓该文档中新对话草稿的写入，在清理时恢复并写回暂缓的值。两条路径都先核对存储和输入框，只在输入框为空时键入斜杠。

每次导航前开始记录新发出的清单 GET，按请求对象匹配响应。每轮检查一个斜杠、一次读取、响应中的开关值和实际菜单，回到工作空间后确认上轮菜单已卸载。

## Alternatives considered

- 只提前监听响应，仍可能接收上轮的迟到响应，也无法避免输入第二个斜杠。
- 每轮清空草稿会失去自动恢复并提前读取的路径。固定等待也无法保证进入两种状态。

## Consequences

两条路径使用独立的读者和真实清单。两次导航必须留在同一文档。暂缓写入仅控制读取草稿时的状态，不验证浏览器实际保存草稿需要多久。
