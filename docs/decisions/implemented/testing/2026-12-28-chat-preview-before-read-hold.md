---
id: 2026-12-28-chat-preview-before-read-hold
title: 先等侧栏预览完成，再挂起聊天正文读取
kind: testing
status: implemented
date: 2026-12-28
supersedes: none
references: chat-load-identity, DankerMu/open-webui#1349
---

# 先等侧栏预览完成，再挂起聊天正文读取

## Problem

侧栏预览和[聊天正文](../bug-fix/2026-12-24-chat-load-identity.md)都读取同一条聊天记录。点击 X 前在链接上悬停 650 毫秒，三次本地复现中都是预览先收到唯一一次 404，正文收到 200。聊天 API 记录了失败，正文组件没有失败可报。原断言只显示计数为零。历史 CI 没有保留请求来源，无法确认当时也发生了这次争抢。

## Decision

[S2 和 S4](../../../agents/verification-matrix.md#web-page--ui--late-chat-reads)先悬停在 X 上，等预览中的消息可见后才挂起正文读取。点击 X 并等到读取发出，再点击 Y。Y 的首次检查通过后才释放 X。S4 对正文返回 404，按 HTTP、聊天 API、组件分别报告诊断计数，继续检查来源、内容和其余错误。

## Alternatives considered

- 只设置关闭预览的个人偏好，三次本地对照中仍有一次预览先发起读取。
- 按路径等待第一条请求无法区分两个调用方。延长轮询也等不到一次成功读取的失败日志。

## Consequences

这两项检查依赖桌面侧栏预览可用。预览打不开时，检查停在预览消息上。E3 仍单独验证预览与正文存在相同消息 ID 时编辑的是正文。
