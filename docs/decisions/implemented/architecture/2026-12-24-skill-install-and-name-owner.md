---
id: 2026-12-24-skill-install-and-name-owner
title: 分开记录个人添加与脚本包名称归属
kind: architecture
status: implemented
date: 2026-12-24
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-skill-center, DankerMu/open-webui#1283
---

# 分开记录个人添加与脚本包名称归属

## Problem

已有[脚本包](2026-11-07-ocu-uploaded-skills.md)的读授权和个人关闭状态无法说明员工是否主动添加过。脚本包删除后，同名重建还需要区分两次创建，即使 ZIP 字节完全相同。

## Decision

[Plan 3](../../../plans/2026-12-08-agent-platform.md) 的迁移 `38ca76f0726d_add_skill_user_install` 接在 `2a539b1fba23` 后，一次创建两张表。

- `skill_user_install` 初始为空。用户、类别和资源键共同标识一次添加，允许同一用户分别添加同键的原生技能和脚本包。
- `ocu_skill_name_owner` 按英文名保留所有者和创建标识，无指向包或账号的级联外键。迁移只读现存包的 `name` 和 `created_by`，为每个包独立生成小写十六进制 UUIDv4。迁移前已删的名称没有可追溯的归属。
- SQLite 默认驱动在执行建表和删表语句前可能尚未开始事务。迁移在这种情况下显式开始事务，保证回填或降级失败后表和版本号仍然一致。

## Alternatives considered

- 按授权填充添加记录会把发布或分享误记为员工的主动选择。
- 在包行上存放创建标识会随包删除而丢失归属。用 ZIP 摘要则无法区分用相同内容重建的包。

## Consequences

本次只建立存储，后续管理操作须为迁移后旧服务写入的包按实际创建者补齐记录。启用新写入前须完成两仓协议验证。

回滚前暂停写入，保存授权及两张新表的数据。降级只删除这两张表，既有内容、授权和个人关闭状态保留。重新升级会给存量包生成新标识，无法找回已删除包的名称占用和个人添加。恢复保存的归属、标识和个人记录并核对后才能恢复写入和同名重建。旧服务的上传入口保持关闭。
