---
id: 2026-12-28-note-history-cleanup
title: 笔记聊天历史菜单避开通知，超时后独立清理
kind: testing
status: implemented
date: 2026-12-28
supersedes: none
references: e2e-chat-cleanup, DankerMu/open-webui#1371
---

# 笔记聊天历史菜单避开通知，超时后独立清理

## Problem

打开笔记聊天后，指针停在右上角。另一条聊天的完成通知可能正好出现在指针下。悬停会暂停通知的倒计时，历史按钮也被挡住。[N8](../bug-fix/2026-12-22-draft-restore-writes.md) 的受控复现中，点击耗尽了测试时间，紧接着列举聊天的请求也超时。最终报告只指向清理请求，笔记和聊天都留了下来。原始失败记录无法确定通知来自哪个事件。

## Decision

[笔记聊天测试](../../../agents/verification-matrix.md#web-page--ui--note-chat-history-and-cleanup)打开历史菜单前先把指针移出通知区域。仍用普通点击，让浏览器确认按钮能接收操作。

测试本体直接报告交互错误。Playwright 给 `afterEach` 单独计时，收尾时先关闭页面，核对页面和控制台错误，再列举本轮笔记的聊天，逐一删除聊天，最后删除笔记。笔记创建后立即登记其 ID。保留创建回执和此前查到的关联聊天 ID，即使最后一次列举失败也能清理已知聊天。每个失败步骤独立报告。

## Alternatives considered

- 延长点击期限无法让悬停的通知恢复倒计时。强制点击会绕过实际遮挡。
- 在测试本体的 `finally` 中清理仍然共用已经耗尽的时间。单删笔记也会留下聊天。

## Consequences

通知消失需要时间。收尾请求有各自的期限，防止单个请求占满收尾时间。如果创建回执和后续列表都不可用，就没有可靠的 ID 可以删除该聊天。清理会报告失败，不按标题查找或删除其他数据。
