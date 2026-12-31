---
id: 2026-12-30-agent-file-access
title: 文件授权反查忽略自配智能体的残留绑定
kind: bug-fix
status: implemented
date: 2026-12-30
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-knowledge, DankerMu/open-webui#1442
---

# 文件授权反查忽略自配智能体的残留绑定

## Problem

[模型输出和聊天](../architecture/2026-12-30-agent-knowledge-read-scope.md)已忽略自配智能体的旧绑定。文件授权直接反查数据库中的模型定义，仍会把这些引用算作分享依据。

## Decision

`get_model_owners_attaching_file` 用存储行的 `base_model_id` 和 `meta` 调用 `uses_personal_knowledge`，在核对智能体所有者和分享授权之前排除自配智能体。个人选择不参与反查。随附智能体仍只匹配直接绑定的文件，写权仍要求智能体所有者拥有文件。

## Alternatives considered

- 只在文件读取接口过滤会漏掉文件更新和其他共用同一授权判断的入口。
- 只要有自配引用就拒绝整份文件会误伤同一文件的独立授权。

## Consequences

现有查询多取一列，无须改写文件、模型或授权。回退会让尚未清理的自配引用重新授予文件权限。回退前须确认已无此类引用，或保留这项过滤。
