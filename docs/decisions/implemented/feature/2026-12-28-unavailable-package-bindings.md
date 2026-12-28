---
id: 2026-12-28-unavailable-package-bindings
title: 智能体编辑器保留不可用的脚本包绑定
kind: feature
status: implemented
date: 2026-12-28
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1337
---

# 智能体编辑器保留不可用的脚本包绑定

## Problem

脚本包从可读清单消失后，智能体中仍可能保存它的英文名。作者也能读到尚未添加或自己关闭的包。

## Decision

沿用[英文名绑定](2026-12-28-agent-package-bindings.md)。清单读取期间先隐藏旧详情，读取失败时保留原键并提示重试。只有收齐全部页后，才把找不到的键标为「不可用」。可读项显示「可用」「未添加」或「个人已关闭」，移除后仍关闭的包同时显示后两项。

## Alternatives considered

按可用清单重建绑定会丢失尚未添加或已关闭的包。按英文名补查私有详情会暴露不应显示的内容。

## Consequences

作者可逐项解除绑定。保留缺失或非公开依赖时仍由服务端拒绝发布。拒绝弹窗只对知识库使用智能体内保存的知识库名称，防止同键脚本包被误标。
