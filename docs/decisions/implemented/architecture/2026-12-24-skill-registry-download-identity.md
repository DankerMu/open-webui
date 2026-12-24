---
id: 2026-12-24-skill-registry-download-identity
title: 内部下载核对清单中的脚本包创建标识和内容摘要
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: webui-skill-center, DankerMu/open-webui#1299
---

# 内部下载核对清单中的脚本包创建标识和内容摘要

## Problem

[原有内部下载](2026-11-07-ocu-uploaded-skills.md)仅凭名称定位 ZIP。在读取清单与下载之间，同名包可能已被替换，或已删除后重建为私有包。重建时即使字节完全相同，旧清单也应失效。

## Decision

内部清单在同一数据库快照核对账号、组、授权和[个人可用性](2026-12-24-uploaded-skill-eligibility.md)，并取出名称、描述、创建标识及摘要，不读取 ZIP。SQLite 显式开启读事务，PostgreSQL 使用可重复读。若旧服务在迁移期间写入未登记的包，按存活行的创建者补齐标识，保留并发写入的占用，再重新读取整份清单。

下载先验证内部密钥。每次请求须各带一个清单中的 `generation` 和 `zip_sha256`，分别是 32 和 64 位小写十六进制。一次查询仅在两者都匹配时返回对应 ZIP。无效密钥返回空 401，包不存在返回 404，存活包缺参、重复、格式错误或标识过期返回空 409。不可退回仅按名称下载。

## Alternatives considered

- 单独比较创建标识会放过原地替换后的旧摘要。
- 单独比较摘要无法区分内容相同的两次创建。
- 分次检查权限、查标识和取字节可能把旧授权与新包拼在一起。

## Consequences

须配套升级 OCU，旧客户端只传名称时不再获得 ZIP。内部认证与浏览器权限相互独立。代理拒绝和 WebUI 冒烟验证不能证明真实客户端的缓存隔离，后者由 OCU 任务验收。
