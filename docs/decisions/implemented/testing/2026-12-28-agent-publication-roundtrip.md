---
id: 2026-12-28-agent-publication-roundtrip
title: 验证智能体一并发布后的实际授权
kind: testing
status: implemented
date: 2026-12-28
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1340
---

# 验证智能体一并发布后的实际授权

## Problem

创建、编辑和卡片各自发出不同的智能体请求。仅凭[一并发布](../feature/2026-12-28-agent-package-publication.md)对话框关闭，无法判断重试是否保留绑定和定向授权。

## Decision

每个入口使用独立的员工账号、智能体、分组和脚本包。先核对拒绝回执及原记录，再检查员工浏览器中的写入顺序和两次智能体请求体。管理员另读脚本包授权，员工另读智能体，核对原组和公开读权限。原生技能卡片对照在拒绝后换组，验证旧组不会恢复。

## Alternatives considered

只检查发布回执会漏掉具名授权丢失。共用一个包则可能在首个入口公开后跳过后续入口的拒绝。

## Consequences

本地服务实际写入和清理测试数据。浏览器补入可选的大模型名称，关闭工作区的对照只改变浏览器配置。没有调用生产模型或修改部署配置。
