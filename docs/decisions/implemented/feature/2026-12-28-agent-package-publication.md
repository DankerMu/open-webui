---
id: 2026-12-28-agent-package-publication
title: 智能体发布被拒后可一并公开本人的脚本包
kind: feature
status: implemented
date: 2026-12-28
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1339
---

# 智能体发布被拒后可一并公开本人的脚本包

## Problem

脚本包与原生技能可能有相同的英文键和显示名。作者在发布智能体时需要明确选择要公开的资源。工作区开关或作者权限也可能在等待其他依赖发布期间变化。

## Decision

创建、编辑和卡片共用同一拒绝对话框。按类别和键记录选择。脚本包有显示名时同时列出英文名，复选框和失败提示带上类别。仅使用拒绝回执提供的信息，不另查私有详情。

工作区开启时，只有所有者能选中自己的未公开脚本包。员工还须具备技能管理、技能分享和公开分享权限。管理员也不能从此处公开他人的包。等待期间撤销资格会清除选择，恢复权限后需要重新勾选。

沿用[原生技能发布](2026-12-28-agent-native-publication.md)的执行顺序。复用[脚本包发布接口](../architecture/2026-12-24-uploaded-skill-publication.md)，仅提交 `{published: true}`。回执须包含所选英文名和布尔值 `published: true`。所有选中项都确认公开后，只重试一次原智能体请求。

## Alternatives considered

- 只按英文键选择会连带公开同键的另一类资源。
- 只检查 HTTP 成功状态会把错名回执或仍未公开的包当作成功。

## Consequences

失败时弹窗指出无法确认的依赖，不显示服务端原文。关闭弹窗时已发出的请求可能完成，后续步骤与重试停止。已公开的依赖不回滚。再次被拒后，作者从新的清单重新选择。
