---
id: 2026-12-27-skill-prompt-fixtures
title: 按聊天和测试用户选择本轮技能清单
kind: testing
status: implemented
date: 2026-12-27
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1328
---

# 按聊天和测试用户选择本轮技能清单

## Problem

验证智能体绑定时，同一聊天中的两名使用者可能有不同的可用脚本包。以聊天标识单独选择测试清单会混用两人的结果。让浏览器在请求中直接传入清单又会绕过生产过滤器的取件路径。

## Decision

沿用隔离测试栈的 `OCU_STUB_FIXTURES` 和[原子更新方式](../../../agents/verification-matrix.md#video-switch-and-skill-prompts--isolated-ocu-input)。场景键是 `JSON.stringify(['system-prompt', chatId, userEmail])`。只有本轮凭据有效、`chat_id` 和 `user_email` 各出现一次且非空时才精确匹配。未命中时保留原有功能提示。普通工作区场景仍以聊天标识为键。

| 场景值                          | 清单                               |
| ------------------------------- | ---------------------------------- |
| `marked:invoice-builder,report` | 带转义标记的用户包，按给定顺序列出 |
| `unmarked:invoice-builder`      | 同样的用户路径，省略转义标记       |
| `wrong-path:invoice-builder`    | 保留标记，改用公共路径             |
| `empty`                         | 带标记的空清单                     |
| `none`                          | 不附加清单                         |

包名仅接受互不重复的测试英文键，遵守上传的 1 到 64 字符约束。说明和路径结构固定，不能配置任意提示文本。配置损坏或场景非法返回固定的 500 错误。未知功能仍优先返回 400。私有请求记录保留视频用例需要的查询目标，不能作为公开证据发布。

## Alternatives considered

- 进程内保存“当前用户”或“下一次响应”会受请求先后顺序影响，也无法跨测试栈重启稳定复用。
- 新增 HTTP 配置接口会让受测页面有机会更改测试输入。

## Consequences

测试桩每次按请求读取本轮配置。生产过滤器会缓存已取到的提示，所以切换场景用新的聊天。测试只控制清单输入，真实个人可用性和挂载隔离仍由各自的后端与 OCU 验证负责。
